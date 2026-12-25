/**
 * TypeScript narrows `a.b.c`, `xs[0]` and a variable to "not null"; a typed target follows only a part
 * of that. This says for one read what its code needs: nothing (`smart`, the target narrows too), an
 * assertion (`assert`, the value cannot have changed since the check), or no safe form at all
 * (`changed`: between the check and the read the value may have been replaced, and JavaScript would
 * go on with `null` where `!!` throws).
 */
import * as ast from "tsrs/ast";
import { TypeFlags, type Checker, type Symbol as TsSymbol, type Type as TsType } from "tsrs/sync";
import { hasLoneSurrogate } from "../parse/literal-text.ts";

export type Presence = "smart" | "assert" | "changed";

const MUTATORS = new Set(["splice", "pop", "shift", "sort", "reverse", "set", "delete", "clear", "fill", "copyWithin"]);
const EQUALS = [ast.SyntaxKind.EqualsEqualsEqualsToken, ast.SyntaxKind.EqualsEqualsToken];
const DIFFERS = [ast.SyntaxKind.ExclamationEqualsEqualsToken, ast.SyntaxKind.ExclamationEqualsToken];

export function createNarrowing(checker: Checker, source: ast.SourceFile) {
  const parts = (t: TsType): readonly TsType[] => t.isUnionType() ? t.getTypes() : [t];
  const mayBeAbsent = (t: TsType): boolean => parts(t).some(m => Boolean(m.flags & (TypeFlags.Null | TypeFlags.Undefined)));
  const strip = (node: ast.Node): ast.Node => {
    while (ast.isParenthesizedExpression(node) || ast.isNonNullExpression(node)) node = node.expression;
    return node;
  };
  const isAbsent = (node: ast.Node): boolean =>
    node.kind === ast.SyntaxKind.NullKeyword || ast.isIdentifier(node) && node.text === "undefined";
  const symbolOf = (node: ast.Node): TsSymbol | undefined =>
    ast.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
      ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
  const isFunctionLike = (node: ast.Node): boolean => ast.isFunctionDeclaration(node) || ast.isArrowFunction(node) ||
    ast.isFunctionExpression(node) || ast.isMethodDeclaration(node);
  const functionOf = (node: ast.Node): ast.Node => {
    let current = node.parent;
    while (current && !isFunctionLike(current) && !ast.isSourceFile(current)) current = current.parent;
    return current ?? source;
  };
  const isLoop = (node: ast.Node): boolean => ast.isForStatement(node) || ast.isForOfStatement(node) ||
    ast.isWhileStatement(node) || ast.isDoStatement(node);

  /** Every assignment to a plain name in the file, by the symbol of the name. */
  let writes: Map<number, ast.Node[]> | undefined;
  function writesOf(symbol: TsSymbol): readonly ast.Node[] {
    if (!writes) {
      writes = new Map();
      const add = (target: ast.Node): void => {
        if (ast.isIdentifier(target)) {
          const id = checker.getSymbolAtLocation(target)?.id;
          if (id !== undefined) writes!.set(id, [...writes!.get(id) ?? [], target]);
        } else target.forEachChild(add);
      };
      const visit = (node: ast.Node): void => {
        if (ast.isBinaryExpression(node) && node.operatorToken.kind >= ast.SyntaxKind.FirstAssignment &&
            node.operatorToken.kind <= ast.SyntaxKind.LastAssignment) {
          const left = strip(node.left);
          if (ast.isIdentifier(left) || ast.isArrayLiteralExpression(left) || ast.isObjectLiteralExpression(left)) add(left);
        } else if ((ast.isPrefixUnaryExpression(node) || ast.isPostfixUnaryExpression(node)) &&
            (node.operator === ast.SyntaxKind.PlusPlusToken || node.operator === ast.SyntaxKind.MinusMinusToken)) {
          add(node.operand);
        }
        node.forEachChild(visit);
      };
      visit(source);
    }
    return writes.get(symbol.id) ?? [];
  }

  /** The name of a path, the same for two spellings of one place. */
  function keyOf(node: ast.Node): string | undefined {
    node = strip(node);
    if (ast.isIdentifier(node)) return String(symbolOf(node)?.id ?? node.text);
    if (ast.isPropertyAccessExpression(node)) {
      const holder = keyOf(node.expression);
      return holder === undefined ? undefined : `${holder}.${node.name.text}`;
    }
    if (ast.isElementAccessExpression(node)) {
      const holder = keyOf(node.expression);
      const index = strip(node.argumentExpression);
      const key = ast.isStringLiteral(index) ? index.text : ast.isNumericLiteral(index) ? index.text : keyOf(index);
      return holder === undefined || key === undefined ? undefined
        : ast.isStringLiteral(index) ? `${holder}.${key}` : `${holder}[${key}]`;
    }
    return undefined;
  }

  /** The type of the place as it is declared, before any check. */
  function declaredType(node: ast.Node): TsType | undefined {
    if (ast.isIdentifier(node)) {
      const symbol = symbolOf(node);
      return symbol && checker.getTypeOfSymbol(symbol);
    }
    if (ast.isPropertyAccessExpression(node)) {
      const holder = checker.getNonNullableType(checker.getTypeAtLocation(node.expression));
      const property = checker.getPropertyOfType(holder, node.name.text);
      return property ? checker.getTypeOfSymbol(property) : checker.getIndexInfosOfType(holder)[0]?.valueType;
    }
    if (ast.isElementAccessExpression(node)) {
      const holder = checker.getNonNullableType(checker.getTypeAtLocation(node.expression));
      const index = strip(node.argumentExpression);
      // The checker cannot be asked for a name with a lone surrogate.
      const property = (ast.isStringLiteral(index) || ast.isNumericLiteral(index)) && !hasLoneSurrogate(index.text)
        ? checker.getPropertyOfType(holder, index.text) : undefined;
      return property ? checker.getTypeOfSymbol(property) : checker.getIndexInfosOfType(holder)[0]?.valueType;
    }
    return undefined;
  }

  /** Whether `condition` being `truth` says that the place `key` is present, in the words a target reads. */
  function proves(condition: ast.Node, truth: boolean, key: string): boolean {
    condition = strip(condition);
    if (ast.isPrefixUnaryExpression(condition) && condition.operator === ast.SyntaxKind.ExclamationToken) {
      return proves(condition.operand, !truth, key);
    }
    if (!ast.isBinaryExpression(condition)) return false;
    const op = condition.operatorToken.kind;
    if (op === ast.SyntaxKind.AmpersandAmpersandToken || op === ast.SyntaxKind.BarBarToken) {
      const both = (op === ast.SyntaxKind.AmpersandAmpersandToken) === truth;
      const left = proves(condition.left, truth, key), right = proves(condition.right, truth, key);
      return both ? left || right : left && right;
    }
    if (!(truth ? DIFFERS : EQUALS).includes(op)) return false;
    return isAbsent(strip(condition.right)) && keyOf(condition.left) === key ||
      isAbsent(strip(condition.left)) && keyOf(condition.right) === key;
  }

  /** A statement after which the next one is not reached. */
  function exits(node: ast.Statement): boolean {
    if (ast.isReturnStatement(node) || ast.isThrowStatement(node) || ast.isContinueStatement(node) ||
        ast.isBreakStatement(node)) return true;
    if (ast.isBlock(node)) return node.statements.some(exits);
    return ast.isIfStatement(node) && node.elseStatement !== undefined &&
      exits(node.thenStatement) && exits(node.elseStatement);
  }

  /** Conditions which hold at `node`, and assignments made before it, the nearest first. */
  function* dominators(node: ast.Node): Generator<{ condition: ast.Node; truth?: boolean }> {
    for (let child = node, parent = node.parent; parent; child = parent, parent = parent.parent) {
      if (ast.isConditionalExpression(parent)) {
        if (child !== parent.condition) yield { condition: parent.condition, truth: child === parent.whenTrue };
      } else if (ast.isIfStatement(parent)) {
        if (child !== parent.expression) yield { condition: parent.expression, truth: child === parent.thenStatement };
      } else if (ast.isWhileStatement(parent)) {
        if (child === parent.statement) yield { condition: parent.expression, truth: true };
      } else if (ast.isForStatement(parent)) {
        if (child === parent.statement && parent.condition) yield { condition: parent.condition, truth: true };
      } else if (ast.isBinaryExpression(parent) && parent.right === child) {
        const op = parent.operatorToken.kind;
        if (op === ast.SyntaxKind.AmpersandAmpersandToken) yield { condition: parent.left, truth: true };
        if (op === ast.SyntaxKind.BarBarToken) yield { condition: parent.left, truth: false };
      }
      const statements = ast.isBlock(parent) || ast.isSourceFile(parent) || ast.isCaseClause(parent) ||
        ast.isDefaultClause(parent) ? parent.statements : undefined;
      if (!statements) continue;
      for (let i = statements.indexOf(child as ast.Statement) - 1; i >= 0; i--) {
        const before = statements[i];
        if (ast.isIfStatement(before)) {
          const thenExits = exits(before.thenStatement);
          const elseExits = before.elseStatement !== undefined && exits(before.elseStatement);
          if (thenExits !== elseExits) yield { condition: before.expression, truth: elseExits };
          else yield { condition: before.expression };
        } else if (ast.isExpressionStatement(before) || ast.isVariableStatement(before)) {
          yield { condition: before };
        }
      }
    }
  }

  /** Whether `node` checks or sets the place itself: from its end on the value is what was seen there. */
  function settles(node: ast.Node, key: string): boolean {
    if (ast.isVariableStatement(node)) {
      return node.declarationList.declarations.some(d => d.initializer !== undefined && keyOf(d.name) === key);
    }
    if (ast.isExpressionStatement(node)) {
      const e = strip(node.expression);
      return ast.isBinaryExpression(e) && e.operatorToken.kind === ast.SyntaxKind.EqualsToken && keyOf(e.left) === key;
    }
    const mentions = (n: ast.Node): boolean => {
      const own = keyOf(n);
      return own === key || own !== undefined && own.startsWith(`${key}.`) || n.forEachChild(c => mentions(c) || undefined) === true;
    };
    return mentions(node);
  }

  /** Something that runs other code of the program, which may replace the value. */
  function mayReplace(node: ast.Node): boolean {
    if (ast.isAwaitExpression(node) || ast.isNewExpression(node) || ast.isDeleteExpression(node)) return true;
    if (ast.isBinaryExpression(node) && node.operatorToken.kind >= ast.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ast.SyntaxKind.LastAssignment) return ast.isElementAccessExpression(strip(node.left));
    if (!ast.isCallExpression(node)) return false;
    const callee = strip(node.expression);
    if (ast.isIdentifier(callee)) return !["String", "Number", "Boolean"].includes(callee.text);
    if (!ast.isPropertyAccessExpression(callee) || MUTATORS.has(callee.name.text)) return true;
    const declaration = checker.getSymbolAtLocation(callee.name)?.declarations[0]?.resolve();
    const builtin = declaration !== undefined && /(^|\/)lib\.[^/]*\.d\.ts$/.test(declaration.getSourceFile().fileName);
    return !builtin || node.arguments.some(a => checker.getTypeAtLocation(a).getCallSignatures().length > 0);
  }

  function replacedBetween(read: ast.Node, check: ast.Node): boolean {
    if (functionOf(read) !== functionOf(check)) return true;
    let from = check.getEnd(), to = read.getStart(source);
    // A loop entered after the check runs its whole body before the next read.
    for (let current = read.parent; current && current !== functionOf(read); current = current.parent) {
      if (isLoop(current) && current.getStart(source) >= from) to = Math.max(to, current.getEnd());
    }
    const search = (node: ast.Node): true | undefined => {
      if (node.getEnd() <= from || node.getStart(source) >= to) return undefined;
      if (node.getStart(source) >= from && node.getEnd() <= to && mayReplace(node)) return true;
      return isFunctionLike(node) ? undefined : node.forEachChild(search);
    };
    return functionOf(read).forEachChild(search) === true;
  }

  /** A parameter of a component: every read asks the caller again. */
  function isProps(declaration: ast.Node): boolean {
    if (!source.fileName.endsWith(".tsx") || !ast.isParameterDeclaration(declaration)) return false;
    const owner = declaration.parent;
    return ast.isFunctionDeclaration(owner) && /^[A-Z]/.test(owner.name?.text ?? "");
  }

  function presence(node: ast.Expression): Presence | undefined {
    const declared = declaredType(node);
    if (!declared || !mayBeAbsent(declared)) return undefined;
    const flow = checker.getTypeAtLocation(node);
    if (mayBeAbsent(flow) || flow.flags & (TypeFlags.Never | TypeFlags.Any | TypeFlags.Unknown)) return undefined;
    let top: ast.Node = node;
    while (ast.isParenthesizedExpression(top.parent)) top = top.parent;
    const parent = top.parent;
    // These places take an absent value and mean the same by it on both targets.
    if ((ast.isPropertyAccessExpression(parent) || ast.isElementAccessExpression(parent) || ast.isCallExpression(parent)) &&
        parent.expression === top && parent.questionDotToken) return undefined;
    if (ast.isBinaryExpression(parent)) {
      const op = parent.operatorToken.kind;
      if (parent.left === top && (op === ast.SyntaxKind.QuestionQuestionToken ||
          op >= ast.SyntaxKind.FirstAssignment && op <= ast.SyntaxKind.LastAssignment)) return undefined;
      if ([...EQUALS, ...DIFFERS].includes(op) && isAbsent(strip(parent.left === top ? parent.right : parent.left))) return undefined;
    }
    const key = keyOf(node);
    if (key === undefined) return "assert";

    // The path down to its variable.
    const path: ast.Expression[] = [node];
    let root: ast.Expression = node;
    let indexed = false;
    while (ast.isPropertyAccessExpression(root) || ast.isElementAccessExpression(root)) {
      const holder = checker.getNonNullableType(checker.getTypeAtLocation(root.expression));
      indexed ||= ast.isElementAccessExpression(root) || checker.getIndexInfosOfType(holder).length > 0;
      root = strip(root.expression) as ast.Expression;
      path.push(root);
    }
    if (!ast.isIdentifier(root)) return "assert";
    let symbol = symbolOf(root);
    const imported = symbol !== undefined && Boolean(symbol.flags & 2097152 /* SymbolFlags.Alias */);
    if (imported) symbol = checker.getAliasedSymbol(symbol!);
    const declaration = symbol?.declarations[0]?.resolve();
    if (!symbol || !declaration) return "assert";
    const list = ast.isVariableDeclaration(declaration) ? declaration.parent : undefined;
    const reassignable = ast.isParameterDeclaration(declaration) ||
      list !== undefined && ast.isVariableDeclarationList(list) && !(list.flags & ast.NodeFlags.Const);
    const moduleLevel = list !== undefined && ast.isSourceFile(list.parent.parent);
    const written = reassignable && !imported ? writesOf(symbol) : [];
    const home = reassignable && !imported ? functionOf(declaration) : source;
    // A function which reads a reassigned variable of another one may run after the next assignment.
    const volatile = imported && reassignable || isProps(declaration) || indexed ||
      written.length > 0 && functionOf(node) !== home || written.some(w => functionOf(w) !== home);

    if (volatile) {
      for (const { condition } of dominators(node)) {
        if (settles(condition, key)) return replacedBetween(node, condition) ? "changed" : "assert";
      }
      // The check is of a kind not followed here.
      return "changed";
    }
    // A target does not narrow a property of a module, nor a variable assigned in a loop.
    const looped = written.some(w => {
      for (let current = w.parent; current && current !== home; current = current.parent) if (isLoop(current)) return true;
      return false;
    });
    if (moduleLevel && reassignable || looped) return "assert";
    for (const step of path) {
      const type = declaredType(step);
      if (!type) return "assert";
      // A variant of a union is reached by a cast, and a target forgets what was checked through it.
      if (step !== node && checker.getNonNullableType(type).isUnionType()) return "assert";
      if (!mayBeAbsent(type) || mayBeAbsent(checker.getTypeAtLocation(step))) continue;
      const own = keyOf(step)!;
      let proven = false;
      for (const { condition, truth } of dominators(node)) {
        if (truth !== undefined && proves(condition, truth, own)) { proven = true; break; }
      }
      if (!proven) return "assert";
    }
    return "smart";
  }

  return presence;
}
