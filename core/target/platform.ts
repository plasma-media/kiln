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
const tvCall = "kilnUi_useTvMode";
/** Вызовы, возвращающие аксессор: прочитать его ещё раз или не читать — без разницы. */
const accessorCalls = new Set(["kilnUi_createMemo", tvCall, "kilnUi_useWindowClass"]);

type Value = string | number | boolean | null;
type Tag = Extract<UiNode, { kind: "tag" }>;
type Node = Record<string, any>;

function literal(expr: Node): { value: Value } | undefined {
  if (expr.kind === "nullLiteral") return { value: null };
  if (expr.kind === "stringLiteral" || expr.kind === "booleanLiteral" || expr.kind === "numberLiteral") return { value: expr.value };
}

const both = (left: string[] | undefined, right: string[] | undefined) => left && right && [...left, ...right];

function typeNames(type: Node): string[] | undefined {
  if (type.kind === "null") return [];
  if (type.kind === "nullable") return typeNames(type.inner);
  if (type.kind === "literal" && typeof type.value === "string") return [type.value];
  if (type.kind === "literalUnion" && type.base === "string") return type.values;
}

/** The names which a folded `data-theme` can still be; undefined when the tree does not say. */
function themeNames(expr: Node): string[] | undefined {
  if (expr.kind === "stringLiteral") return [expr.value];
  if (expr.kind === "nullLiteral") return [];
  if (expr.kind === "conditional") return both(themeNames(expr.whenTrue), themeNames(expr.whenFalse));
  if (expr.kind === "logical" || expr.kind === "nullish") return both(themeNames(expr.left), themeNames(expr.right));
  return typeNames(expr.type);
}

/** Puts the context providers of a removed node on what took its place, as the parser marks children. */
function mark(node: UiNode, marks: NonNullable<UiNode["provided"]>): UiNode {
  return node.kind === "fragment" ? { ...node, children: node.children.map(child => mark(child, marks)) }
    : { ...node, provided: [...marks, ...node.provided ?? []] };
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
  /** Nodes written between the tags of another one, where `{…}` is enough and a fragment is not allowed. */
  private readonly jsxChildren = new WeakSet<UiNode>();
  private readonly constants = new Map<number, Value>();
  /** Начала выражений-операторов блока: там «(» без «;» склеилось бы с предыдущей строкой. */
  private readonly statementStarts = new Set<number>();
  /** Операторы, оставшиеся от свёрнутого условия. */
  private readonly folded = new WeakSet<object>();
  /** Убранный и заменённый текст: ссылки внутри него мертвы. */
  readonly dead: { start: number; end: number }[] = [];
  private readonly tvMode: boolean | undefined;
  private readonly accessors = new Set<number>();
  private readonly signals = new Set<number>();
  private readonly tvAccessors = new Set<number>();

  constructor(platform: string, view: { source: string; edits: UiEdit[] }, tvMode?: boolean) {
    this.platform = platform;
    this.tvMode = tvMode;
    this.source = view.source;
    this.edits = [...view.edits];
  }

  /** Заменяет диапазон исходника; правки внутри него пропадают вместе с текстом. */
  private replace(start: number, end: number, text: string) {
    this.edits = this.edits.filter(edit => !(edit.start >= start && edit.end <= end) ||
      edit.start === edit.end && (edit.start === start || edit.start === end));
    this.edits.push({ start, end, text });
    if (end > start) this.dead.push({ start, end });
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

  /** Значение условия, известное при сборке, хотя само выражение читает что-то ещё. */
  private truth(expr: Node): boolean | undefined {
    if (this.derived.has(expr)) return Boolean(literal(expr)!.value);
    if (expr.kind === "unary" && expr.op === "!") {
      const value = this.truth(expr.operand);
      return value === undefined ? undefined : !value;
    }
    if (expr.kind !== "logical") return;
    const left = this.truth(expr.left), right = this.truth(expr.right);
    const decides = expr.op === "||";
    if (left === decides || right === decides) return decides;
    if (left !== undefined && right !== undefined) return !decides;
  }

  /** Выражение можно не вычислять: ни вызовов с действием, ни присваиваний. */
  private effectFree(expr: Node): boolean {
    switch (expr.kind) {
      case "numberLiteral": case "stringLiteral": case "booleanLiteral": case "nullLiteral": case "ident": return true;
      case "member": return this.effectFree(expr.object);
      case "unary": return this.effectFree(expr.operand);
      case "binary": case "logical": case "nullish": return this.effectFree(expr.left) && this.effectFree(expr.right);
      case "call": return expr.args.length === 0 && expr.callee.kind === "ident" &&
        (this.accessors.has(expr.callee.symbolId) || expr.callee.name.startsWith("__kiln_prop_"));
    }
    return false;
  }

  /** `flag() && false` в условии — это `false`, если `flag()` можно не вычислять. */
  private decide<T extends Node>(expr: T): T {
    if (this.derived.has(expr)) return expr;
    const value = this.truth(expr);
    return value === undefined || !this.effectFree(expr) ? expr : this.constant(value, expr.span) as T;
  }

  statements(list: readonly LogicStmt[]): LogicStmt[] {
    const out: LogicStmt[] = [];
    for (const [index, stmt] of list.entries()) {
      if (stmt.kind === "expr") this.statementStarts.add(stmt.expr.span.start);
      const result = this.visit(stmt) as LogicStmt;
      out.push(result);
      // После свёрнутого `if (…) return` остаток недостижим: он тоже чужая ветка.
      if (this.folded.has(result) && terminates(result)) {
        if (index + 1 < list.length) this.replace(list[index + 1].span.start, list.at(-1)!.span.end, "");
        break;
      }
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
        if (this.tvMode !== undefined && node.args.length === 0 &&
            (node.callee.kind === "ident" && this.tvAccessors.has(node.callee.symbolId) ||
             node.callee.kind === "call" && node.callee.callee.kind === "ident" && node.callee.callee.name === tvCall)) {
          return this.constant(this.tvMode, node.span);
        }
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
        const callee = out.init.kind === "call" && out.init.callee.kind === "ident" ? out.init.callee.name : undefined;
        if (callee === "kilnUi_createSignal") this.signals.add(node.symbolId);
        if (callee && accessorCalls.has(callee)) this.accessors.add(node.symbolId);
        if (callee === tvCall) this.tvAccessors.add(node.symbolId);
        // `const [value, set] = createSignal()`: аксессор — нулевой элемент.
        if (out.init.kind === "index" && this.signals.has(out.init.object.symbolId) && out.init.index.value === 0) {
          this.accessors.add(node.symbolId);
        }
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
        out.condition = this.decide(out.condition);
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
    const condition = this.decide(this.visit(node.condition) as Node);
    const value = this.truth(condition);
    if (value === undefined) {
      return {
        ...node, condition, thenBranch: this.visit(node.thenBranch),
        ...(node.elseBranch ? { elseBranch: this.visit(node.elseBranch) } : {}),
      };
    }
    const live = value ? node.thenBranch : node.elseBranch;
    // Условие с действием остаётся выражением перед живой веткой.
    const effect = !this.derived.has(condition);
    if (effect) {
      this.replace(node.span.start, condition.span.start, "{ void (");
      this.replace(condition.span.end, live ? live.span.start : node.span.end, live ? "); " : "); }");
    } else this.replace(node.span.start, live ? live.span.start : node.span.end, live ? "{ " : "{}");
    if (live) this.replace(live.span.end, node.span.end, " }");
    const kept = live ? { ...this.visit(live) as Node } : undefined;
    const out = !effect ? kept ?? this.empty(node.span) : {
      ...this.empty(node.span),
      statements: [{ kind: "expr", expr: condition, span: condition.span }, ...(kept ? [kept] : [])],
    };
    this.folded.add(out);
    return out;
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
    // Every branch spreads its source: a field which is not listed here must not be lost.
    if (value.kind === "node") return { ...value, node: this.node(value.node) };
    if (value.kind === "value") {
      const removed = this.dead.length;
      const expression = this.expr(value.expression);
      // `themes` is what the authored expression can be: folding may leave fewer names.
      const left = value.themes && this.dead.length > removed ? themeNames(expression) : undefined;
      return { ...value, expression, ...(left ? { themes: value.themes!.filter(name => left.includes(name)) } : {}) };
    }
    if (value.kind === "svg") return value;
    if (value.kind === "style") {
      const { width, height } = value.style;
      return {
        ...value,
        style: {
          ...value.style,
          ...(width ? { width: { ...width, expression: this.expr(width.expression) } } : {}),
          ...(height ? { height: { ...height, expression: this.expr(height.expression) } } : {}),
        },
      };
    }
    return {
      ...value,
      entries: value.entries.flatMap(item => {
        if (!item.test) return [item];
        const test = this.decide(this.expr(item.test));
        if (!this.derived.has(test)) return [{ ...item, test }];
        const { test: _, ...rest } = item;
        if (literal(test)!.value) return [rest];
        // `...null` в литерале объекта ничего не добавляет.
        if (item.span) this.replace(item.span.start, item.span.end, "...null");
        return [];
      }),
    };
  }

  node(node: UiNode): UiNode {
    const out = this.bare(node);
    if (!node.provided) return out;
    const marks = node.provided.map(item => ({ ...item, value: this.expr(item.value) }));
    // A node which stayed, or was copied, still has the marks as written; a live branch has its own.
    const { provided, ...rest } = out;
    return mark(provided === node.provided ? rest as UiNode : out, marks);
  }

  private bare(node: UiNode): UiNode {
    if (node.kind === "tag" || node.kind === "fragment") node.children.forEach(child => this.jsxChildren.add(child));
    switch (node.kind) {
      case "fragment": return { ...node, children: node.children.map(child => this.node(child)) };
      case "value": return { ...node, expression: this.expr(node.expression) };
      case "slot": return node;
      case "callback": return { ...node, setup: this.statements(node.setup), body: this.node(node.body) };
      case "conditional": {
        const test = this.decide(this.expr(node.test));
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
    // Функции-потомку нужно само значение, а не только его истинность.
    const takesValue = node.children.some(child => child.kind === "callback" && child.parameters.length);
    const read = this.expr(when.expression);
    const expression = takesValue ? read : this.decide(read);
    if (this.derived.has(expression)) return { truthy: Boolean(literal(expression)!.value), when: { ...when, expression } };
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
    const inside = this.jsxChildren.has(node);
    if (!fallback || fallback.kind === "classes" || fallback.kind === "style" || fallback.kind === "svg") {
      this.replace(node.span.start, node.span.end, inside ? "{null}" : "<></>");
      return { kind: "fragment", children: [], span: node.span };
    }
    const span = fallback.kind === "node" ? fallback.node.span : fallback.expression.span;
    const out: UiNode = fallback.kind === "node" ? this.node(fallback.node)
      : { kind: "value", expression: this.expr(fallback.expression), span };
    this.replace(node.span.start, span.start, inside ? "{" : "<>{");
    this.replace(span.end, node.span.end, inside ? "}" : "}</>");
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

/**
 * Подставляет платформу сборки (и постоянный режим ТВ, если он задан) и убирает ветки
 * остальных. Формат дерева тот же.
 */
export function foldPlatform(input: TargetInput, platform: string, tvMode?: boolean): TargetInput {
  let changed = false;
  const dead: NonNullable<TargetInput["dead"]> = {};
  const needsFold = (value: unknown): boolean => {
    if (!value) return false;
    const text = JSON.stringify(value);
    return text.includes(`"${platformCall}"`) || (tvMode !== undefined && text.includes(`"${tvCall}"`));
  };
  const foldLogic = (mod: NonNullable<UiModule["logic"]>, folder: Folder) => ({
    ...mod,
    functions: mod.functions.map(fn => ({
      ...fn,
      params: fn.params.map(p => p.defaultValue ? { ...p, defaultValue: folder.expr(p.defaultValue) } : p),
      body: folder.statements(fn.body),
    })),
    vars: mod.vars.map(v => ({ ...v, init: folder.expr(v.init) })),
    ...(mod.reactive || mod.sourceEdits ? { sourceEdits: folder.edits } : {}),
  });
  const views = input.views.map(view => {
    const foldComponents = needsFold(view.components);
    const foldViewLogic = needsFold(view.logic);
    if (!foldComponents && !foldViewLogic) return view;
    changed = true;
    const folder = new Folder(platform, view, tvMode);
    const components = foldComponents ? view.components.map(component => ({
      ...component, setup: folder.statements(component.setup), body: folder.node(component.body),
    })) : view.components;
    const logic = foldViewLogic && view.logic ? foldLogic(view.logic, folder) : view.logic;
    dead[view.file] = folder.dead;
    return { ...view, components, logic, edits: folder.edits };
  });
  let logicChanged = false;
  const logicModules = input.logic?.modules.map(mod => {
    if (!needsFold(mod)) return mod;
    changed = true;
    logicChanged = true;
    const folder = new Folder(platform, { source: input.logicSources?.[mod.file] ?? "", edits: mod.sourceEdits ?? [] }, tvMode);
    const folded = foldLogic(mod, folder);
    dead[mod.file] = folder.dead;
    return folded;
  });
  const logic = logicChanged && input.logic && logicModules
    ? { ...input.logic, modules: logicModules }
    : input.logic;
  // Без `usePlatform` дерево — то же самое, объект за объектом.
  return { ...input, views: changed ? views : input.views, logic, platform, ...(changed ? { dead } : {}) };
}
