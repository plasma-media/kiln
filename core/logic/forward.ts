/**
 * KILN-33: в JS функция может называть то, что объявлено ниже, а нативная цель так локальное имя прочитать не даёт.
 * Порядок кода не меняется: имя объявляется в начале блока, значение присваивается
 * на прежнем месте. Функции-объявления JS поднимает в начало блока — поднимаются и здесь.
 */
import type { Checker, Symbol as TsSymbol } from "tsrs/sync";
import * as ast from "tsrs/ast";
import type { LogicStmt } from "./ir.ts";

/** Объявление внутри блока и его оператор; верхний уровень модуля не считается. */
export function blockDeclaration(node: ast.Node):
    { block: ast.Block | ast.CaseClause | ast.DefaultClause; statement: ast.Statement; declaration: ast.Node } | undefined {
  let declaration = node;
  while (declaration && !ast.isVariableDeclaration(declaration) && !ast.isFunctionDeclaration(declaration)) {
    if (ast.isBlock(declaration) || ast.isSourceFile(declaration) || ast.isParameterDeclaration(declaration)) return;
    declaration = declaration.parent;
  }
  if (!declaration) return;
  const statement = ast.isFunctionDeclaration(declaration) ? declaration : declaration.parent.parent;
  const block = statement.parent;
  if (!ast.isVariableStatement(statement) && !ast.isFunctionDeclaration(statement)) return;
  if (!block || !(ast.isBlock(block) || ast.isCaseClause(block) || ast.isDefaultClause(block))) return;
  return { block, statement, declaration };
}

/** Называет ли поддерево этот символ (не в типе и не в самом объявлении имени). */
function names(checker: Checker, root: ast.Node, name: string, symbol: number): boolean {
  if (ast.isTypeNode(root)) return false;
  if (ast.isIdentifier(root)) {
    if (root.text !== name) return false;
    const parent = root.parent;
    if ((ast.isVariableDeclaration(parent) || ast.isBindingElement(parent) || ast.isFunctionDeclaration(parent)) &&
        parent.name === root) return false;
    const found = ast.isShorthandPropertyAssignment(parent) && parent.name === root
      ? checker.getShorthandAssignmentValueSymbol(parent) : checker.getSymbolAtLocation(root);
    return found?.id === symbol;
  }
  let found = false;
  root.forEachChild(child => { if (!found) found = names(checker, child, name, symbol); });
  return found;
}

export function forwardUse(checker: Checker, node: ast.Node, symbol: TsSymbol): { forward: boolean; hoisted: boolean } {
  const no = { forward: false, hoisted: false };
  const place = blockDeclaration(node);
  if (!place) return no;
  const hoisted = ast.isFunctionDeclaration(place.statement);
  const statements = place.block.statements;
  const own = statements.indexOf(place.statement);
  const forward = statements.some((statement, index) => {
    // Функции-объявления поднимаются: для остального они стоят раньше всего.
    const early = hoisted ? ast.isFunctionDeclaration(statement) && index <= own
      : ast.isFunctionDeclaration(statement) || index <= own;
    return early && names(checker, statement, symbol.name, symbol.id);
  });
  return { forward, hoisted };
}

/** Переставляет списки операторов IR: поднятые функции вперёд, ранние имена объявлены в начале. */
export function declareForward<T>(root: T, module: { forward?: number[]; hoisted?: number[] }): T {
  const forward = new Set(module.forward);
  const hoisted = new Set(module.hoisted);
  if (!forward.size && !hoisted.size) return root;
  const moved = (item: unknown): boolean => (item as LogicStmt | null)?.kind === "varDecl" &&
    (forward.has((item as { symbolId: number }).symbolId) || hoisted.has((item as { symbolId: number }).symbolId));
  // Деструктуризация — прозрачный блок: её объявления принадлежат блоку вокруг, туда и встаёт имя.
  const open = (item: unknown): unknown[] => {
    const block = item as (LogicStmt & { kind: "block" }) | null;
    return block?.kind === "block" && block.transparent && block.statements.some(moved) ? block.statements : [item];
  };
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      const items = value.flatMap(open).map(walk);
      const declared = items.filter((item): item is LogicStmt & { kind: "varDecl" } =>
        (item as LogicStmt | null)?.kind === "varDecl" &&
        (forward.has((item as { symbolId: number }).symbolId) || hoisted.has((item as { symbolId: number }).symbolId)));
      if (!declared.length) return items.length === value.length && items.every((item, i) => item === value[i]) ? value : items;
      const first = items.filter(item => declared.includes(item as never) && hoisted.has((item as { symbolId: number }).symbolId));
      const rest = items.filter(item => !first.includes(item));
      const holders: LogicStmt[] = declared.filter(item => forward.has(item.symbolId)).map(item => ({
        kind: "declare", name: item.name, symbolId: item.symbolId, type: item.type, span: item.span,
        ...(item.once ? { once: true as const } : {}),
      }));
      return [...holders, ...[...first, ...rest].map(item => declared.includes(item as never) &&
        forward.has((item as { symbolId: number }).symbolId) ? { ...(item as object), assign: true } : item)];
    }
    if (typeof value !== "object" || value === null) return value;
    let changed = false;
    const entries = Object.entries(value).map(([key, item]) => {
      // Типы деревом операторов не являются и бывают ссылками друг на друга.
      const next = key === "type" || key === "symbols" || key === "scopes" || key === "records" ? item : walk(item);
      changed ||= next !== item;
      return [key, next];
    });
    return changed ? Object.fromEntries(entries) : value;
  };
  return walk(root) as T;
}
