/**
 * KILN-33: вызов функции, которая читает `const` до его инициализации. TypeScript видит только
 * прямое чтение; через функцию это остаётся на выполнение, где JavaScript бросает
 * `ReferenceError`, а нативная сборка не должна молча повести себя иначе.
 */
import { SymbolFlags, type Checker } from "tsrs/sync";
import * as ast from "tsrs/ast";

export interface EarlyCall { node: ast.Node; message: string }

/** Выполняют переданную функцию сразу. Остальные вызовы API запоминают её на потом. */
const immediate = new Set(["map", "filter", "find", "findIndex", "findLast", "findLastIndex", "some", "every", "reduce",
  "reduceRight", "forEach", "flatMap", "sort", "toSorted", "createMemo", "createEffect", "untrack"]);
const deferred = new Set(["setTimeout", "setInterval", "onCleanup", "useBackHandler", "useKeyHandler", "createSignal", "then", "catch",
  "finally", "addEventListener"]);

export function findEarlyCalls(checker: Checker, source: ast.SourceFile): EarlyCall[] {
  const found: EarlyCall[] = [];
  const symbolOf = (node: ast.Node) => {
    let symbol = ast.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
      ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
    if (symbol && symbol.flags & SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    return symbol?.id;
  };

  const checkBlock = (statements: ast.NodeArray<ast.Statement>) => {
    interface Declared { name: string; index: number; body?: ast.ArrowFunction | ast.FunctionExpression | ast.FunctionDeclaration }
    const declared = new Map<number, Declared>();
    statements.forEach((statement, index) => {
      if (ast.isFunctionDeclaration(statement) && statement.name) {
        const id = checker.getSymbolAtLocation(statement.name)?.id;
        if (id !== undefined) declared.set(id, { name: statement.name.text, index: -1, body: statement });
      } else if (ast.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          const add = (name: ast.BindingName): void => {
            if (!ast.isIdentifier(name)) {
              name.forEachChild(element => { if (ast.isBindingElement(element) && element.name) add(element.name); });
              return;
            }
            const id = checker.getSymbolAtLocation(name)?.id;
            const init = declaration.initializer;
            if (id !== undefined) declared.set(id, { name: name.text, index,
              ...(init && (ast.isArrowFunction(init) || ast.isFunctionExpression(init)) ? { body: init } : {}) });
          };
          add(declaration.name);
        }
      }
    });
    if (![...declared.values()].some(item => item.index >= 0)) return;

    statements.forEach((statement, at) => {
      if (ast.isFunctionDeclaration(statement)) return;
      const running = new Set<ast.Node>();
      let reported = false;
      /** `call` — место в операторе, с которого началось выполнение функции. */
      const run = (node: ast.Node, call: ast.Node | undefined, state: { suspended: boolean }): void => {
        if (reported || state.suspended || ast.isTypeNode(node) || ast.isFunctionDeclaration(node) ||
            ast.isArrowFunction(node) || ast.isFunctionExpression(node)) return;
        if (ast.isIdentifier(node) && call) {
          const parent = node.parent;
          if ((ast.isPropertyAccessExpression(parent) || ast.isPropertyAssignment(parent)) && parent.name === node) return;
          const item = declared.get(symbolOf(node) ?? -1);
          if (item && item.index >= at) {
            reported = true;
            found.push({ node: call, message: `${text(call)} runs before ${item.name} is initialized: JavaScript throws ` +
              `ReferenceError here. Hint: move this line below the declaration of ${item.name}.` });
          }
          return;
        }
        if (ast.isAwaitExpression(node)) {
          run(node.expression, call, state);
          if (call) state.suspended = true;
          return;
        }
        if (ast.isCallExpression(node) || ast.isNewExpression(node)) {
          let callee: ast.Expression = node.expression;
          while (ast.isParenthesizedExpression(callee)) callee = callee.expression;
          const name = ast.isPropertyAccessExpression(callee) ? callee.name.text : ast.isIdentifier(callee) ? callee.text : "";
          if (ast.isArrowFunction(callee) || ast.isFunctionExpression(callee)) invoke(callee, call ?? node, state);
          else {
            run(callee, call, state);
            const item = ast.isIdentifier(callee) ? declared.get(symbolOf(callee) ?? -1) : undefined;
            if (item?.body) invoke(item.body, call ?? node, state);
          }
          for (const argument of node.arguments ?? []) {
            const value = argument as ast.Expression;
            run(value, call, state);
            const item = ast.isIdentifier(value) ? declared.get(symbolOf(value) ?? -1) : undefined;
            const passed = ast.isArrowFunction(value) || ast.isFunctionExpression(value) ? value : item?.body;
            if (passed && immediate.has(name) && !deferred.has(name)) invoke(passed, call ?? node, state);
          }
          return;
        }
        node.forEachChild(child => run(child, call, state));
      };
      const invoke = (fn: ast.ArrowFunction | ast.FunctionExpression | ast.FunctionDeclaration, call: ast.Node,
          outer: { suspended: boolean }) => {
        if (running.has(fn) || !fn.body || outer.suspended) return;
        running.add(fn);
        // `await` внутри вызванной функции не останавливает того, кто её вызвал.
        run(fn.body, call, { suspended: false });
        running.delete(fn);
      };
      run(statement, undefined, { suspended: false });
    });
  };
  const text = (node: ast.Node) => node.getText(source).replace(/\s+/g, " ").slice(0, 60);
  const walk = (node: ast.Node): void => {
    if (ast.isBlock(node) || ast.isCaseClause(node) || ast.isDefaultClause(node)) checkBlock(node.statements);
    node.forEachChild(walk);
  };
  walk(source);
  return found;
}
