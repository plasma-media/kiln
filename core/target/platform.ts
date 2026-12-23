/**
 * Свёртка веток чужой платформы: `usePlatform()` — постоянная сборки. Проход подставляет
 * значение и убирает условия, которые от него зависят, в дереве экрана (его печатают и
 * проверяют цели) и в правках исходного текста (для целей, печатающих сам `.tsx`).
 * Сворачивается только то, что выведено из платформы и вычисляется без сигналов и
 * побочных эффектов; проект без `usePlatform` возвращается как есть.
 */
import type { TargetInput } from "./index.ts";
import type { UiEdit, UiModule, UiNode, UiValue } from "../parse/index.ts";
import type { LogicExpr, LogicStmt } from "../logic/index.ts";

/** Во что разбор понижает `usePlatform()`. */
const platformCall = "kilnUi_usePlatform";

type Value = string | number | boolean | null;
type Tag = Extract<UiNode, { kind: "tag" }>;
type Node = Record<string, any>;

function literal(expr: Node): { value: Value } | undefined {
  if (expr.kind === "nullLiteral") return { value: null };
  if (expr.kind === "stringLiteral" || expr.kind === "booleanLiteral" || expr.kind === "numberLiteral") return { value: expr.value };
}

const terminates = (stmt: Node): boolean =>
  stmt.kind === "return" || stmt.kind === "throw" || stmt.kind === "break" || stmt.kind === "continue" ||
  stmt.kind === "block" && stmt.statements.length > 0 && terminates(stmt.statements.at(-1));

class Folder {
  edits: UiEdit[];
  private readonly platform: string;
  private readonly source: string;
  /** Литералы, выведенные из платформы: только такие условия сворачиваются. */
  private readonly derived = new WeakSet<object>();
  private readonly constants = new Map<number, Value>();
  /** Начала выражений-операторов блока: там «(» без «;» склеилось бы с предыдущей строкой. */
  private readonly statementStarts = new Set<number>();
  /** Операторы, оставшиеся от свёрнутого условия. */
  private readonly folded = new WeakSet<object>();

  constructor(platform: string, view: UiModule) {
    this.platform = platform;
    this.source = view.source;
    this.edits = [...view.edits];
  }

  /** Заменяет диапазон исходника; правки внутри него пропадают вместе с текстом. */
  private replace(start: number, end: number, text: string) {
    this.edits = this.edits.filter(edit => !(edit.start >= start && edit.end <= end) ||
      edit.start === edit.end && (edit.start === start || edit.start === end));
    this.edits.push({ start, end, text });
  }

  private constant(value: Value, span: Node["span"]): Node {
    const out = value === null ? { kind: "nullLiteral", type: { kind: "null" }, span }
      : { kind: `${typeof value}Literal`, value, type: { kind: typeof value }, span };
    this.derived.add(out);
    this.replace(span.start, span.end, JSON.stringify(value));
    return out;
  }

  /** Выражение свелось к одной из своих частей: остальной текст убирается. */
  private keep(expr: Node, part: Node): Node {
    const value = literal(part);
    if (value) return this.constant(value.value, expr.span);
    this.replace(expr.span.start, part.span.start, this.statementStarts.has(expr.span.start) ? ";(" : "(");
    this.replace(part.span.end, expr.span.end, ")");
    return { ...part };
  }

  expr(expr: LogicExpr): LogicExpr {
    return this.visit(expr) as LogicExpr;
  }

  statements(list: readonly LogicStmt[]): LogicStmt[] {
    const out: LogicStmt[] = [];
    for (const stmt of list) {
      if (stmt.kind === "expr") this.statementStarts.add(stmt.expr.span.start);
      const result = this.visit(stmt) as LogicStmt;
      out.push(result);
      // После свёрнутого `if (…) return` остаток недостижим: он тоже чужая ветка.
      if (this.folded.has(result) && terminates(result)) break;
    }
    return out;
  }

  /** Узел обходится один раз: повторный обход заново добавил бы правки исходника. */
  private readonly visited = new WeakMap<object, unknown>();

  private visit(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(item => this.visit(item));
    if (!value || typeof value !== "object") return value;
    let out = this.visited.get(value);
    if (out === undefined) {
      out = this.rewrite(value as Node);
      this.visited.set(value, out);
      this.visited.set(out as object, out);
    }
    return out;
  }

  private rewrite(node: Node): unknown {
    switch (node.kind) {
      case "if": return this.ifStatement(node);
      case "switch": return this.switchStatement(node);
      case "block": return { ...node, statements: this.statements(node.statements) };
      case "ident": {
        const known = node.symbolId === undefined ? undefined : this.constants.get(node.symbolId);
        return known === undefined ? node : this.constant(known, node.span);
      }
      case "call":
        if (node.callee.kind === "ident" && node.callee.name === platformCall) return this.constant(this.platform, node.span);
        break;
    }
    const out: Node = {};
    for (const [key, item] of Object.entries(node)) {
      // Типы и позиции не содержат выражений.
      out[key] = key === "type" || key === "span" ? item
        : (key === "statements" || key === "tryBlock" || key === "finallyBlock") && Array.isArray(item)
          ? this.statements(item) : this.visit(item);
    }
    switch (node.kind) {
      case "varDecl": {
        const init = literal(out.init);
        if (!node.mutable && init && this.derived.has(out.init)) this.constants.set(node.symbolId, init.value);
        break;
      }
      case "objectLiteral":
        node.parts.forEach((part: Node, index: number) => {
          if (part.kind !== "field") return;
          // `{ isWeb }` после подстановки: `{ isWeb: true }`.
          const { span } = part.value;
          if (part.value.kind === "ident" && literal(out.parts[index].value) && part.value.name === part.name &&
              this.source.slice(span.start, span.end) === part.name && !this.source.slice(0, span.start).trimEnd().endsWith(":")) {
            this.replace(span.start, span.end, `${part.name}: ${JSON.stringify(literal(out.parts[index].value)!.value)}`);
          }
        });
        break;
      case "call": {
        if (out.callee.kind === "ident" && out.callee.name === "kilnUiTruthy" && out.args[0] && this.derived.has(out.args[0])) {
          return this.constant(Boolean(literal(out.args[0])!.value), node.span);
        }
        break;
      }
      case "binary": {
        const left = literal(out.left), right = literal(out.right);
        if ((node.op === "===" || node.op === "!==") && left && right &&
            (this.derived.has(out.left) || this.derived.has(out.right))) {
          return this.constant((left.value === right.value) === (node.op === "==="), node.span);
        }
        break;
      }
      case "unary":
        if (node.op === "!" && this.derived.has(out.operand)) return this.constant(!literal(out.operand)!.value, node.span);
        break;
      case "logical": {
        // Только по левой части: правая тогда не вычисляется, а левая — сигнал остаётся сигналом.
        const left = literal(out.left);
        if (left && (this.derived.has(out.left) || this.derived.has(out.right))) {
          return this.keep(node, Boolean(left.value) === (node.op === "&&") ? out.right : out.left);
        }
        break;
      }
      case "conditional":
        if (this.derived.has(out.condition)) {
          return this.keep(node, literal(out.condition)!.value ? out.whenTrue : out.whenFalse);
        }
        break;
    }
    return out;
  }

  private empty(span: Node["span"]): Node {
    const out = { kind: "block", scopeId: 0, statements: [], transparent: true, span };
    this.folded.add(out);
    return out;
  }

  private ifStatement(node: Node): Node {
    const condition = this.visit(node.condition) as Node;
    if (this.derived.has(condition)) {
      // Текст мёртвой ветки остаётся: `if (false)` убирает сборщик.
      const live = literal(condition)!.value ? node.thenBranch : node.elseBranch;
      if (!live) return this.empty(node.span);
      const out = { ...this.visit(live) as Node };
      this.folded.add(out);
      return out;
    }
    return {
      ...node, condition, thenBranch: this.visit(node.thenBranch),
      ...(node.elseBranch ? { elseBranch: this.visit(node.elseBranch) } : {}),
    };
  }

  private switchStatement(node: Node): Node {
    const discriminant = this.visit(node.discriminant) as Node;
    const entry = (item: Node) => ({ ...item, statements: this.statements(item.statements) });
    if (!this.derived.has(discriminant)) {
      return { ...node, discriminant, cases: node.cases.map(entry) };
    }
    const value = literal(discriminant)!.value;
    let start = node.cases.findIndex((item: Node) => item.test && literal(item.test)?.value === value);
    if (start < 0) start = node.cases.findIndex((item: Node) => !item.test);
    const live: Node[] = [];
    for (let i = start; start >= 0 && i < node.cases.length; i++) {
      live.push(node.cases[i]);
      if (node.cases[i].statements.some(terminates)) break;
    }
    for (const item of node.cases) if (!live.includes(item)) this.replace(item.span.start, item.span.end, "");
    if (!live.length) return this.empty(node.span);
    return { ...node, discriminant, cases: live.map(entry), exhaustive: false };
  }

  private value(value: UiValue): UiValue {
    if (value.kind === "node") return { kind: "node", node: this.node(value.node) };
    if (value.kind === "value") return { kind: "value", expression: this.expr(value.expression) };
    return {
      kind: "classes",
      entries: value.entries.flatMap(item => {
        if (!item.test) return [item];
        const test = this.expr(item.test);
        if (!this.derived.has(test)) return [{ ...item, test }];
        const { test: _, ...rest } = item;
        return literal(test)!.value ? [rest] : [];
      }),
    };
  }

  node(node: UiNode): UiNode {
    switch (node.kind) {
      case "fragment": return { ...node, children: node.children.map(child => this.node(child)) };
      case "value": return { ...node, expression: this.expr(node.expression) };
      case "slot": return node;
      case "callback": return { ...node, setup: this.statements(node.setup), body: this.node(node.body) };
      case "conditional": {
        const test = this.expr(node.test);
        if (!this.derived.has(test)) return { ...node, test, yes: this.node(node.yes), no: this.node(node.no) };
        const live = literal(test)!.value ? node.yes : node.no;
        const out = this.node(live);
        this.replace(node.span.start, live.span.start, "(");
        this.replace(live.span.end, node.span.end, ")");
        return out;
      }
      case "tag":
        if (node.category === "flow" && node.name === "Show") return this.show(node);
        if (node.category === "flow" && node.name === "Switch") return this.switchTag(node);
        return this.tag(node);
    }
  }

  private tag(node: Tag): Tag {
    const attributes: Record<string, UiValue> = Object.create(null);
    for (const [name, value] of Object.entries(node.attributes)) attributes[name] = this.value(value);
    return { ...node, attributes, children: node.children.map(child => this.node(child)) };
  }

  private constantWhen(node: Tag): { truthy: boolean; when: UiValue } | undefined {
    const when = node.attributes.when;
    if (when?.kind !== "value") return;
    const expression = this.expr(when.expression);
    if (this.derived.has(expression)) return { truthy: Boolean(literal(expression)!.value), when: { kind: "value", expression } };
  }

  /** Ветка `fallback`, которая не покажется никогда. */
  private dropFallback(node: Tag): Tag {
    const { fallback, ...attributes } = node.attributes;
    if (!fallback) return node;
    const span = fallback.kind === "node" ? fallback.node.span : fallback.kind === "value" ? fallback.expression.span : undefined;
    if (span) this.replace(span.start, span.end, "null");
    return { ...node, attributes };
  }

  private show(node: Tag): UiNode {
    const known = this.constantWhen(node);
    if (!known) return this.tag(node);
    if (known.truthy) {
      const rest = this.dropFallback(node);
      const [only] = rest.children;
      // Функции-потомку значение передаёт сам `Show`.
      if (rest.children.length === 1 && only.kind === "callback" && only.parameters.length) {
        return this.tag({ ...rest, attributes: { ...rest.attributes, when: known.when } });
      }
      return { kind: "fragment", children: rest.children.map(child => this.node(child)), span: node.span };
    }
    const fallback = node.attributes.fallback;
    if (!fallback || fallback.kind === "classes") {
      this.replace(node.span.start, node.span.end, "<></>");
      return { kind: "fragment", children: [], span: node.span };
    }
    const span = fallback.kind === "node" ? fallback.node.span : fallback.expression.span;
    const out: UiNode = fallback.kind === "node" ? this.node(fallback.node)
      : { kind: "value", expression: this.expr(fallback.expression), span };
    this.replace(node.span.start, span.start, "<>{");
    this.replace(span.end, node.span.end, "}</>");
    return out;
  }

  private switchTag(node: Tag): UiNode {
    const children: UiNode[] = [];
    let winner: Tag | undefined;
    let matches = 0;
    for (const child of node.children) {
      if (child.kind !== "tag" || child.name !== "Match") {
        children.push(this.node(child));
        continue;
      }
      const known = winner ? undefined : this.constantWhen(child);
      if (winner || known && !known.truthy) {
        this.replace(child.span.start, child.span.end, "");
        continue;
      }
      const out = this.tag(known ? { ...child, attributes: { ...child.attributes, when: known.when } } : child);
      if (known) winner = out;
      matches++;
      children.push(out);
    }
    // Всё после верного `Match` и `fallback` не покажется.
    const base = winner ? this.dropFallback(node) : node;
    if (winner && matches === 1 && !winner.children.some(child => child.kind === "callback")) {
      return { kind: "fragment", children: winner.children, span: node.span };
    }
    const attributes: Record<string, UiValue> = Object.create(null);
    for (const [name, value] of Object.entries(base.attributes)) attributes[name] = this.value(value);
    return { ...base, attributes, children };
  }
}

/** Подставляет платформу сборки и убирает ветки остальных. Формат дерева тот же. */
export function foldPlatform(input: TargetInput, platform: string): TargetInput {
  let changed = false;
  const views = input.views.map(view => {
    if (!JSON.stringify(view.components).includes(`"${platformCall}"`)) return view;
    changed = true;
    const folder = new Folder(platform, view);
    const components = view.components.map(component => ({
      ...component, setup: folder.statements(component.setup), body: folder.node(component.body),
    }));
    return { ...view, components, edits: folder.edits };
  });
  // Без `usePlatform` дерево — то же самое, объект за объектом.
  return { ...input, views: changed ? views : input.views, platform };
}
