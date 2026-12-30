import keyTable from "../api/keys.json" with { type: "json" };
import { SymbolFlags, TypeFlags, type Checker, type Program, type Type, type TypeReference } from "tsrs/sync";
import { declaredName } from "./routes.ts";
import { searchFields } from "./search.ts";
import * as ast from "tsrs/ast";
import { attributeHints, htmlAttributes, htmlTags, primitives, removedPrimitives, safeIdentifier, tagAttributes, type Span } from "../ir/index.ts";
import {
  lowerLogicFragments, type LogicDiagnostic, type LogicExpr, type LogicLowering,
  type LogicModule, type LogicParam, type LogicSourceInput, type LogicStmt, type LogicType,
} from "../logic/index.ts";
import { isNumericType, sourceRewrites } from "../logic/analyzer.ts";
import { exitDurationMs, type CssIr } from "../style/model.ts";
import type { Diagnostic } from "./index.ts";
import { isKilnTypeFile } from "./type-files.ts";
import { isPackageFile } from "./project-files.ts";
import type { HookProject } from "./hooks.ts";
import { runSetupOnce } from "./setup-once.ts";
import { parseSvgElement, svgPaintRef, type UiSvgColor, type UiSvgGradient, type UiSvgPaint, type UiSvgShape, type UiSvgSpec, type UiSvgStop } from "./svg.ts";
export { svgPaintRef };
export type { UiSvgColor, UiSvgGradient, UiSvgPaint, UiSvgShape, UiSvgSpec, UiSvgStop };

export const flowTags = ["Show", "Switch", "Match", "For", "Loading", "Errored"] as const;
export const reactiveNames = ["createSignal", "createMemo", "untrack", "flush", "createEffect", "onCleanup", "omit", "merge",
  "createContext", "useContext"];
export const uiHookNames = [
  "useQuery", "useInfiniteQuery", "useTranslation",
  "useNavigate", "useGoBack", "useBackHandler", "useKeyHandler", "useRouteParams", "useSearch", "useRouteContext", "logFrame", "useQueryClient",
  "usePlatform", "useTvMode", "useWindowClass", "setTvMode",
];
const primitiveAttrs = ["id", "class", "aria-label", "ref", "children"];
const attributes: Record<string, readonly string[]> = {
  VirtualList: ["items", "keyed", "contentType", "direction", "itemSize", "estimatedItemSize", "overscan", "prefetch", "anchorKey", "onAnchorChange", "onReachEnd", "onVisibleKeys", "fallback"],
  FocusGroup: ["kind", "targets", "left", "right", "up", "down", "entry", "initialFocus", "listId", "outerListId", "outerKey"],
  Show: ["when", "keyed", "fallback"], Switch: ["fallback"], Match: ["when"], For: ["each", "keyed", "fallback"],
  Loading: ["when", "keepPrevious", "fallback"], Errored: ["error", "onReset", "fallback"],
};

export type UiDiagnosticCode = "K126" | "K127" | "K128" | "K129" | "K201" | "KCSS0032";
export type ComponentDecl = ast.FunctionDeclaration | ast.ArrowFunction | ast.FunctionExpression;
export interface UiProp { name: string; type: LogicType; optional: boolean }
export interface UiClass { module: string; name: string; test?: LogicExpr;
  /** Свойство `[s.name]: test` целиком — чтобы свёртка убрала его из исходника. */
  span?: Span }
export interface UiInlineSize {
  unit: "px" | "%";
  expression: LogicExpr;
  literal?: boolean;
  /**
   * The expression of a `${…}` template as written. The platform folding replaces `expression` by the
   * branch which stays and edits the source inside this range only.
   */
  authored?: Span;
  span: Span;
}
export interface UiInlineStyle {
  width?: UiInlineSize;
  height?: UiInlineSize;
}
export type UiValue = { kind: "value"; expression: LogicExpr; themes?: string[] } | { kind: "classes"; entries: UiClass[] }
  | { kind: "style"; style: UiInlineStyle }
  | { kind: "svg"; spec: UiSvgSpec }
  | { kind: "node"; node: UiNode };
/** Провайдер контекста над узлом: `<Ctx value={…}>`. Раскладки он не создаёт. */
export interface UiProvided { context: LogicExpr; value: LogicExpr }
export type UiNode = { provided?: UiProvided[] } & (
  | { kind: "fragment"; children: UiNode[]; span: Span }
  | { kind: "value"; expression: LogicExpr; span: Span }
  | { kind: "conditional"; test: LogicExpr; yes: UiNode; no: UiNode; span: Span }
  | { kind: "slot"; name: string; span: Span }
  | { kind: "callback"; parameters: LogicParam[]; setup: LogicStmt[]; body: UiNode; span: Span }
  | { kind: "tag"; name: string; category: "primitive" | "flow" | "component"; componentFile?: string;
      /** The authored HTML tag; `name` is then the kind of the element. */
      tag?: string;
      /** Every variant of the parent is a block container: the element does not shrink, a button is as wide as its content. */
      inBlock?: boolean;
      /** A component call: a spread of the props carries `children` to it in a browser build. */
      spreadsChildren?: true;
      /** A component call: the props whose value comes from a spread. */
      spreadProps?: string[];
      children: UiNode[]; attributes: Record<string, UiValue>; span: Span });
export interface UiComponent {
  /** Контексты без значения по умолчанию, нужные компоненту и его хукам: имя и файл объявления. */
  requires?: { name: string; file: string }[];
  name: string;
  exported: boolean;
  exportName?: string;
  props: UiProp[];
  setup: LogicStmt[];
  body: UiNode;
  span: Span;
}
export interface UiEdit { start: number; end: number; text: string }
export interface UiModule {
  file: string;
  source: string;
  components: UiComponent[];
  logic: LogicModule;
  edits: UiEdit[];
  /** Every `data-theme` of the module with the names its value may take. */
  keyCalls?: { at: number; needsDepth: boolean; names: string[] }[];
  keyButtons?: { at: number; names: string[] }[];
  themeUses?: { names: string[]; span: Span }[];
  imports: { start: number; end: number; file: string | null; specifier: string;
    names: { local: string; imported: string; typeOnly: boolean }[]; css?: string; }[];
}

const unknown: LogicType = { kind: "unknown" };
const sync = { async: false, canThrow: false, cancellable: false };
const markupPropMessage = (name: string) => `Property ${name} takes markup, and a component receives markup only as children. ` +
  "Hint: pass it as children, or choose it at the call site with Show or Switch.";

const jsx = (node: ast.Node): node is ast.JsxElement | ast.JsxSelfClosingElement | ast.JsxFragment =>
  ast.isJsxElement(node) || ast.isJsxSelfClosingElement(node) || ast.isJsxFragment(node);

// KILN-19a/2: есть ли в поддереве JSX — для отличения компонента от логического экспорта.
const hasJsx = (node: ast.Node): boolean => {
  if (jsx(node)) return true;
  let found = false;
  node.forEachChild(child => { if (!found) found = hasJsx(child); });
  return found;
};

/** The themes which the elements of the views can take: the others do not reach the output. */
export function usedThemeNames(views: UiModule[]): Set<string> {
  const names = new Set<string>();
  const visit = (node: UiNode) => {
    if (node.kind === "fragment") node.children.forEach(visit);
    else if (node.kind === "conditional") { visit(node.yes); visit(node.no); }
    else if (node.kind === "callback") visit(node.body);
    else if (node.kind === "tag") {
      node.children.forEach(visit);
      for (const [name, value] of Object.entries(node.attributes)) {
        if (value.kind === "node") visit(value.node);
        else if (name === "data-theme" && node.category !== "component" && value.kind === "value") {
          // A pass which rebuilt the value and lost the field would prune the themes silently.
          if (!value.themes) throw new Error(`Kiln bug: data-theme without its theme names at ${node.span.file}:${node.span.start}`);
          value.themes.forEach(theme => names.add(theme));
        }
      }
    }
  };
  for (const view of views) for (const component of view.components) visit(component.body);
  return names;
}

export type ForKeyMode =
  | { kind: "identity" }
  | { kind: "positional" }
  | { kind: "selector"; expression: LogicExpr }
  | { kind: "unsupported"; expression: LogicExpr };

/**
 * How `<For>` (or `<VirtualList>`) keys its items, decided from the value/type of `keyed`
 * rather than its syntactic form. Shared by the frontend and the emitters.
 */
export function forKeyMode(attr: UiValue | undefined): ForKeyMode {
  if (!attr || attr.kind !== "value") return { kind: "identity" };
  const expr = attr.expression;
  if (expr.kind === "booleanLiteral") return expr.value ? { kind: "identity" } : { kind: "positional" };
  if (expr.type.kind === "literal" && typeof expr.type.value === "boolean") {
    return expr.type.value ? { kind: "identity" } : { kind: "positional" };
  }
  if (expr.kind === "nullLiteral" || expr.type.kind === "null" || expr.type.kind === "void") {
    return { kind: "identity" };
  }
  if (expr.type.kind === "function") return { kind: "selector", expression: expr };
  return { kind: "unsupported", expression: expr };
}

/**
 * KILN-24: how long the content of `<Show>` stays to leave: the longest of its direct primitive
 * children; 0 — it is removed at once. `css` holds the sheets of the module. Both targets use it.
 */
export function showExitDurationMs(node: UiNode, css: CssIr | undefined): number {
  if (!css || node.kind !== "tag" || node.category !== "flow" || node.name !== "Show") return 0;
  const keyed = node.attributes.keyed;
  if (keyed?.kind === "value" && keyed.expression.kind === "booleanLiteral" && keyed.expression.value) return 0;
  const flatten = (nodes: UiNode[]): UiNode[] => nodes.flatMap(item => item.kind === "fragment" ? flatten(item.children) : [item]);
  const only = node.children.length === 1 ? node.children[0] : undefined;
  return Math.max(0, ...flatten(only?.kind === "callback" ? [only.body] : node.children).map(child => {
    const attr = child.kind === "tag" && child.category === "primitive" ? child.attributes.class : undefined;
    if (attr?.kind !== "classes") return 0;
    return exitDurationMs(css, attr.entries.flatMap(entry =>
      css.modules.find(sheet => sheet.file === entry.module)?.classes[entry.name] ?? []));
  }));
}

export function lowerUi(
  program: Program, checker: Checker, input: LogicSourceInput, fileName: (path: string) => string,
  declarations: { name: string; exported: boolean; exportName?: string; declaration: ComponentDecl }[],
  cssBindings: Map<number, string>,
  diagnostics: Diagnostic[],
  typeFiles: ReadonlySet<string>,
  contractsPackage = "kiln.generated.contracts",
  project?: HookProject,
): UiModule | undefined {
  const { file, source, absoluteFile } = input;
  /** Модуль без компонентов: только свои хуки и значения уровня модуля. */
  const logicOnly = !declarations.length;
  if (logicOnly && !project?.files.has(absoluteFile)) return;
  const span = (node: ast.Node): Span => ({ file, start: node.getStart(source), end: node.getEnd() });
  const original = (node: ast.Node) => node.getText(source);
  function report(code: UiDiagnosticCode | LogicDiagnostic["code"], node: ast.Node, message: string) {
    const range = span(node);
    const { line, character } = source.getLineAndCharacterOfPosition(range.start);
    diagnostics.push({ code, level: "error", file, line: line + 1, column: character + 1, span: range, message });
  }
  function symbol(node: ast.Node) {
    const raw = checker.getSymbolAtLocation(node);
    return raw && (raw.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(raw) : raw);
  }
  const keyCalls: NonNullable<UiModule["keyCalls"]> = [];
  const keyButtons: NonNullable<UiModule["keyButtons"]> = [];
  const registeredKeyNames = new Set(Object.entries(keyTable)
    .filter(([name, row]) => row[2] === "media" || /^\d$/.test(name)).map(([name]) => name));
  function registeredKeysOf(handler: ast.Expression): string[] {
    const keys = new Set<string>();
    const visited = new Set<ast.Node>();
    function visit(node: ast.Node) {
      if (visited.has(node)) return;
      visited.add(node);
      if ((ast.isStringLiteral(node) || ast.isNoSubstitutionTemplateLiteral(node)) && registeredKeyNames.has(node.text)) {
        keys.add(node.text);
      }
      if (ast.isIdentifier(node)) {
        const declaration = symbol(node)?.declarations[0]?.resolve();
        if (declaration && !declaration.getSourceFile().isDeclarationFile) {
          if (ast.isVariableDeclaration(declaration) && declaration.initializer) visit(declaration.initializer);
          if (ast.isFunctionDeclaration(declaration) && declaration.body) visit(declaration.body);
        }
      }
      node.forEachChild(visit);
    }
    visit(handler);
    return [...keys].sort();
  }
  const imports: UiModule["imports"] = [];
  const edits: UiEdit[] = [];
  const components: UiComponent[] = [];
  const logicDiagnostics: LogicDiagnostic[] = [];
  let propBinding: number | undefined;
  let currentProps: UiProp[] = [];
  let nullablePropNames = new Set<string>();
  const localComponentSymbols = new Set<number>();
  for (const decl of declarations) {
    const sym = ast.isFunctionDeclaration(decl.declaration) && decl.declaration.name
      ? checker.getSymbolAtLocation(decl.declaration.name)
      : ast.isVariableDeclaration(decl.declaration.parent) && ast.isIdentifier(decl.declaration.parent.name)
        ? checker.getSymbolAtLocation(decl.declaration.parent.name)
        : undefined;
    if (sym) localComponentSymbols.add(sym.id);
  }
  // KILN-19a/2: компонент ли то, на что ссылается выражение, — по объявлению символа, не по имени.
  const refersToComponent = (node: ast.Node): boolean => {
    const decl = symbol(node)?.declarations[0]?.resolve();
    if (!decl) return false;
    if (ast.isFunctionDeclaration(decl)) return decl.body !== undefined && hasJsx(decl.body);
    return ast.isVariableDeclaration(decl) && decl.initializer !== undefined && hasJsx(decl.initializer);
  };
  const allowsNullType = (t: Type): boolean => {
    if (t.flags & TypeFlags.Any) return false;
    if (t.flags & TypeFlags.Null) return true;
    return (t.flags & TypeFlags.Union) !== 0 && checker.typeToString(t).split("|").some(part => part.trim() === "null");
  };
  /** Whether a value of the type is markup, or a function which builds it. */
  const isMarkupType = (type: Type, depth = 0): boolean => {
    if (depth > 3) return false;
    if (type.isUnionType()) return type.getTypes().some(member => isMarkupType(member, depth + 1));
    if (checker.getPropertiesOfType(type).some(member => member.name === "__kilnElement")) return true;
    return type.getCallSignatures().some(signature => {
      const result = checker.getReturnTypeOfSignature(signature);
      return Boolean(result && isMarkupType(result, depth + 1));
    });
  };
  const themeUses: NonNullable<UiModule["themeUses"]> = [];
  /** The strings a value of the type can be; undefined when it is not a closed list of them. */
  const themeNames = (type: Type): string[] | undefined => {
    if (type.flags & (TypeFlags.Null | TypeFlags.Undefined)) return [];
    if (type.isUnionType()) {
      const members = type.getTypes().map(themeNames);
      return members.every(member => member !== undefined) ? members.flat() as string[] : undefined;
    }
    return type.isStringLiteralType() ? [type.value] : undefined;
  };
  const projections = new Map<number, Map<string, LogicExpr>>();
  /** Copies of the props which `omit` left without `children`. */
  const withoutChildren = new WeakSet<Map<string, LogicExpr>>();
  const translationBindings = new Map<number, { varName: string; namespace: string }>();
  const navigateBindings = new Set<number>();
  const primitiveDeclaration = (path?: string) => path !== undefined && isKilnTypeFile(path, typeFiles);
  const edit = (node: ast.Node, text: string) => edits.push({ ...span(node), text });
  for (const stmt of source.statements) {
    if (!ast.isImportDeclaration(stmt) || !ast.isStringLiteral(stmt.moduleSpecifier)) continue;
    const specifier = stmt.moduleSpecifier.text;
    const clause = stmt.importClause;
    const target = program.getResolvedModuleFromModuleSpecifier(stmt.moduleSpecifier, absoluteFile);
    const typeOnly = clause?.phaseModifier === ast.SyntaxKind.TypeKeyword;
    const names: UiModule["imports"][number]["names"] = [];
    if (clause?.name) names.push({ local: clause.name.text, imported: "default", typeOnly });
    if (clause?.namedBindings && ast.isNamedImports(clause.namedBindings)) for (const name of clause.namedBindings.elements) {
      names.push({ local: name.name.text, imported: (name.propertyName ?? name.name).text, typeOnly: typeOnly || name.isTypeOnly });
    }
    const css = clause?.name && cssBindings.get(checker.getSymbolAtLocation(clause.name)?.id ?? -1);
    imports.push({ ...span(stmt), specifier, file: target ? fileName(target.resolvedFileName) : null, names, ...(css ? { css } : {}) });
  }
  function value(node: ast.Expression, lowering: LogicLowering, attrName?: string): UiValue {
    if (jsx(node)) return { kind: "node", node: tree(node, lowering) };
    if (attrName === "fallback" && ast.isArrowFunction(node)) return { kind: "node", node: tree(node, lowering) };
    return { kind: "value", expression: lowering.expression(node) };
  }
  function classes(expr: ast.Expression, lowering: LogicLowering): UiValue {
    const entries: UiClass[] = [];
    function add(node: ast.Expression, test?: LogicExpr, property?: Span) {
      if (ast.isArrayLiteralExpression(node)) {
        for (const entry of node.elements) add(entry, test, property);
      } else if (ast.isObjectLiteralExpression(node)) {
        for (const entry of node.properties) {
          if (ast.isPropertyAssignment(entry) && ast.isComputedPropertyName(entry.name)) {
            add(entry.name.expression, lowering.expression(entry.initializer), span(entry));
          } else report("K127", entry, "A conditional class requires a computed CSS module key.");
        }
      } else if (ast.isPropertyAccessExpression(node)) {
        const binding = checker.getSymbolAtLocation(node.expression);
        const module = cssBindings.get(binding?.id ?? -1);
        if (module) entries.push({ module, name: node.name.text, ...(test ? { test, span: property } : {}) });
        else report("K127", node, "Expected a CSS module class.");
      } else report("K127", node, "Expected a CSS module class.");
    }
    add(expr);
    return { kind: "classes", entries };
  }
  function inlineStyle(expr: ast.Expression, lowering: LogicLowering): UiValue {
    const out: UiInlineStyle = {};
    let node = expr;
    while (ast.isParenthesizedExpression(node)) node = node.expression;
    if (!ast.isObjectLiteralExpression(node)) {
      report("K127", expr, "Inline style must be an object literal with width or height; put other styles in CSS.");
      return { kind: "style", style: out };
    }
    for (const entry of node.properties) {
      if (!ast.isPropertyAssignment(entry) || (!ast.isIdentifier(entry.name) && !ast.isStringLiteral(entry.name))) {
        report("K127", entry, "Inline style supports only width and height properties; put other styles in CSS.");
        continue;
      }
      const key = entry.name.text;
      if (key !== "width" && key !== "height") {
        report("K127", entry.name, `Inline style does not support ${key}; put it in CSS.`);
        continue;
      }
      let val = entry.initializer;
      while (ast.isParenthesizedExpression(val)) val = val.expression;
      if (ast.isTemplateExpression(val)) {
        const suffix = val.templateSpans.length === 1 ? val.templateSpans[0].literal.text : "";
        if (val.head.text !== "" || val.templateSpans.length !== 1 || (suffix !== "%" && suffix !== "px")) {
          report("K127", val, `Inline style ${key} must be \`\${number}%\` or \`\${number}px\`; put other styles in CSS.`);
          continue;
        }
        const inner = lowering.expression(val.templateSpans[0].expression);
        if (!isNumericType(inner.type)) {
          report("K127", val.templateSpans[0].expression, `Inline style ${key} expression must be a number; put other styles in CSS.`);
          continue;
        }
        out[key] = { unit: suffix, expression: inner, authored: inner.span, span: span(val) };
      } else if (ast.isStringLiteral(val) || ast.isNoSubstitutionTemplateLiteral(val)) {
        const text = val.text.trim();
        const match = /^((?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*(%|px)$/i.exec(text);
        if (match && Number.isFinite(Number(match[1])) && Number(match[1]) >= 0) {
          const unit = match[2].toLowerCase() === "%" ? "%" : "px";
          out[key] = {
            unit,
            expression: { kind: "numberLiteral", value: Number(match[1]), type: { kind: "number" }, span: span(val) },
            literal: true,
            span: span(val),
          };
        } else if (text === "0") {
          out[key] = {
            unit: "px",
            expression: { kind: "numberLiteral", value: 0, type: { kind: "number" }, span: span(val) },
            literal: true,
            span: span(val),
          };
        } else {
          report("K127", val, `Inline style ${key} must be a non-negative % or px length; put other styles in CSS.`);
        }
      } else {
        report("K127", val, `Inline style ${key} must be a % or px template or string literal; put other styles in CSS.`);
      }
    }
    return { kind: "style", style: out };
  }

  /** Inside a text tag or a button, whose white space between expressions is a part of the text. */
  let spaces = false;
  function tree(node: ast.Expression, lowering: LogicLowering): UiNode {
    const range = span(node);
    if (ast.isParenthesizedExpression(node)) return tree(node.expression, lowering);
    if (ast.isConditionalExpression(node)) return { kind: "conditional", test: lowering.expression(node.condition),
      yes: tree(node.whenTrue, lowering), no: tree(node.whenFalse, lowering), span: range };
    if (ast.isArrowFunction(node)) return lowering.scope(() => {
      const { params, preamble } = lowering.parameters(node.parameters);
      const { setup, body } = functionBody(node.body, lowering);
      return { kind: "callback", parameters: params, setup: [...preamble, ...setup], body, span: range };
    });
    if (!jsx(node)) {
      if (ast.isPropertyAccessExpression(node) && node.name.text === "children" &&
          propBinding !== undefined && checker.getSymbolAtLocation(node.expression)?.id === propBinding) {
        return { kind: "slot", name: "children", span: range };
      }
      return { kind: "value", expression: lowering.expression(node), span: range };
    }
    const children: UiNode[] = [];
    const outer = spaces;
    if (!ast.isJsxFragment(node)) {
      const opening = ast.isJsxElement(node) ? node.openingElement : node;
      const own = ast.isIdentifier(opening.tagName) ? htmlTags[opening.tagName.text] : undefined;
      spaces = own === "Text" || own === "Button";
    }
    const isSvgRoot = !ast.isJsxFragment(node) && ast.isIdentifier((ast.isJsxElement(node) ? node.openingElement : node).tagName) &&
      (ast.isJsxElement(node) ? node.openingElement : node).tagName.getText(source) === "svg";
    // As JSX reads it: white space is text unless it holds a line break. Beside elements it is not a child:
    // a browser drops it from a flex container.
    const spaced = !isSvgRoot && spaces && !ast.isJsxSelfClosingElement(node) &&
      node.children.some(child => ast.isJsxExpression(child) && child.expression) &&
      !node.children.some(child => ast.isJsxElement(child) || ast.isJsxSelfClosingElement(child));
    if (!isSvgRoot && !ast.isJsxSelfClosingElement(node)) for (const child of node.children) {
      if (ast.isJsxText(child)) { // Frontend reports authored UI text through KI18N0008.
        if (spaced && /^[ \t]+$/.test(child.text)) children.push({ kind: "value", span: span(child),
          expression: { kind: "stringLiteral", value: child.text, type: { kind: "string" }, span: span(child) } });
        continue;
      }
      if (ast.isJsxExpression(child)) {
        if (child.expression) children.push(tree(child.expression, lowering));
      } else children.push(tree(child, lowering));
    }
    spaces = outer;
    if (ast.isJsxFragment(node)) return { kind: "fragment", children, span: range };
    const tag = ast.isJsxElement(node) ? node.openingElement : node;
    const resolved = symbol(tag.tagName);
    if (resolved && project?.contexts.has(resolved.id)) return provider(tag, children, lowering, range);
    const intrinsic = ast.isIdentifier(tag.tagName) && /^[a-z]/.test(tag.tagName.text) ? tag.tagName.text : undefined;
    let name = intrinsic ? htmlTags[intrinsic] ?? "Box" : resolved?.name ?? original(tag.tagName);
    const declaration = intrinsic ? undefined : resolved?.declarations[0]?.resolve();
    const declaredFile = declaration?.getSourceFile().fileName;
    const fromKiln = declaredFile?.endsWith(".d.ts") && primitiveDeclaration(declaredFile);
    const declaredPrimitive = fromKiln && (primitives as readonly string[]).includes(name);
    const declaredFlow = declaredFile?.endsWith(".d.ts") && (flowTags as readonly string[]).includes(name);
    const category = intrinsic || declaredPrimitive ? "primitive" : declaredFlow ? "flow" : "component";
    const componentFile = category === "component" && declaredFile?.endsWith(".tsx") ? fileName(declaredFile) : undefined;
    const staticComponent = componentFile && declaration && (ast.isFunctionDeclaration(declaration) ||
      ast.isVariableDeclaration(declaration) && declaration.initializer &&
      (ast.isArrowFunction(declaration.initializer) || ast.isFunctionExpression(declaration.initializer)));
    if (staticComponent) name = declaredName(declaration!) ?? name;
    if (intrinsic && !htmlTags[intrinsic]) {
      report("K126", tag.tagName, `Unsupported tag <${intrinsic}>. Hint: the tags are ${Object.keys(htmlTags).join(", ")}.`);
    } else if (category === "component" && !staticComponent) {
      const removed = removedPrimitives[original(tag.tagName)];
      report("K126", tag.tagName, "JSX tag must resolve to a primitive or a function component." +
        (removed ? ` Hint: ${original(tag.tagName)} is gone, write ${removed}.` : ""));
    }
    if (!intrinsic && category !== "component") {
      const rendered = `__kiln${name}`;
      edit(tag.tagName, rendered);
      if (ast.isJsxElement(node)) edit(node.closingElement.tagName, rendered);
    }
    const props: Record<string, UiValue> = Object.create(null);
    const keyNames = new Set<string>();
    let spreadsChildren = false;
    const spreadProps = new Set<string>();
    for (const attr of tag.attributes.properties) {
      if (!ast.isJsxAttribute(attr)) {
        const binding = checker.getSymbolAtLocation(attr.expression);
        const fields = binding && projections.get(binding.id);
        if (category === "component" && fields) {
          spreadsChildren ||= !withoutChildren.has(fields);
          for (const [name, expression] of fields) {
            props[name] = { kind: "value", expression };
            spreadProps.add(name);
          }
          continue;
        }
        report("K127", attr, "JSX spread needs a statically projected props object.");
        continue;
      }
      const authored = original(attr.name);
      const allowed = intrinsic ? [...htmlAttributes, ...tagAttributes[intrinsic] ?? []] as readonly string[]
        : category === "primitive" ? [...primitiveAttrs, ...attributes[name] ?? []] : attributes[name] ?? [];
      if (category !== "component" && !allowed.includes(authored)) {
        const hint = attributeHints[authored];
        report("K127", attr.name, `Unsupported attribute ${authored} on ${intrinsic ? `<${intrinsic}>` : name}.${hint ? ` ${hint}` : ""}`);
        continue;
      }
      // The emitters name a label `title`.
      const key = authored === "aria-label" && category === "primitive" ? "title" : authored;
      const init = attr.initializer;
      if (intrinsic === "button" && (key === "onKeyDown" || key === "onKeyUp") &&
          init && ast.isJsxExpression(init) && init.expression) {
        for (const name of registeredKeysOf(init.expression)) keyNames.add(name);
      }
      // As JSX reads them, the later one wins: a `children` attribute after a spread replaces what it carried.
      if (key === "children") spreadsChildren = false;
      spreadProps.delete(key);
      // `children={…}` is the same as children between the tags, which win over it.
      if (key === "children" && category === "component" && init && ast.isJsxExpression(init) && init.expression) {
        if (ast.isJsxSelfClosingElement(node) || !node.children.some(child => !ast.isJsxText(child))) {
          children.push(tree(init.expression, lowering));
        }
        continue;
      }
      if (key === "children" && category !== "component") {
        if (init && ast.isJsxExpression(init) && init.expression) children.push(tree(init.expression, lowering));
        else if (init && jsx(init)) children.push(tree(init, lowering));
        continue;
      }
      // Only `children` carries markup into a component: any other property would lose it silently.
      if (category === "component" && key !== "children" && init &&
          (jsx(init) || ast.isJsxExpression(init) && init.expression && jsx(init.expression))) {
        report("KLOG0025", attr.name, markupPropMessage(key));
        continue;
      }
      if (key === "style" && category === "primitive") {
        if (init && ast.isJsxExpression(init) && init.expression) {
          props[key] = inlineStyle(init.expression, lowering);
        } else {
          report("K127", init ?? attr.name, "Inline style must be an object literal with width or height; put other styles in CSS.");
        }
        continue;
      }
      if (key === "data-theme") {
        if (category === "component") {
          report("KCSS0032", attr.name, "data-theme goes on an HTML tag: a component would not receive it. Hint: wrap the component in a <div>.");
          continue;
        }
        const written = init && ast.isJsxExpression(init) ? init.expression : init;
        const names = written && (ast.isStringLiteral(written) ? [written.text] : themeNames(checker.getTypeAtLocation(written)));
        if (!names) {
          report("KCSS0032", init ?? attr.name, "data-theme takes a string literal or a union of string literals, with null or undefined. " +
            'Hint: type the value, as in createSignal<"light" | "dark">("light").');
        } else themeUses.push({ names, span: span(init!) });
      }
      if (!init) props[key] = { kind: "value", expression: { kind: "booleanLiteral", value: true, type: { kind: "boolean" }, span: span(attr) } };
      else if (ast.isStringLiteral(init)) props[key] = { kind: "value", expression: { kind: "stringLiteral", value: init.text, type: { kind: "string" }, span: span(init) } };
      else if (ast.isJsxExpression(init) && init.expression) props[key] =
        key === "class" && category === "primitive" ? classes(init.expression, lowering) : value(init.expression, lowering, key);
      else if (jsx(init)) props[key] = { kind: "node", node: tree(init, lowering) };
      const written = key === "data-theme" ? props[key] : undefined;
      const use = themeUses.at(-1);
      if (written?.kind === "value") written.themes = use && init && use.span.start === init.getStart(source) ? use.names : [];
    }
    const between = !ast.isJsxSelfClosingElement(node) && node.children.some(child => !ast.isJsxText(child));
    if (intrinsic === "button" && (props.onKeyDown || props.onKeyUp)) {
      keyButtons.push({ at: node.getStart(source), names: [...keyNames].sort() });
    }
    if (intrinsic === "svg") {
      props.__svg = { kind: "svg", spec: parseSvgElement(node, source, (code, at, msg) => report(code, at, msg), {
        span: at => span(at),
        classes: expression => {
          const value = classes(expression, lowering);
          if (value.kind !== "classes") return [];
          if (value.entries.some(entry => entry.test)) report("K127", expression, "The class of <stop> cannot change; switch between two <svg> icons with <Show>.");
          return value.entries.map(({ module, name }) => ({ module, name }));
        },
      }) };
      // Only keep standard element props on the IR node; SVG presentation/geometry is in `__svg`.
      for (const svgOnly of tagAttributes.svg ?? []) delete props[svgOnly];
    }
    if (intrinsic) {
      // What the tag itself says, for the emitters.
      if (/^h[1-6]$/.test(intrinsic)) props.heading = { kind: "value", expression: { kind: "numberLiteral", value: Number(intrinsic[1]), type: { kind: "number" }, span: span(tag.tagName) } };
      if (intrinsic === "dialog") props.modal = { kind: "value", expression: { kind: "booleanLiteral", value: true, type: { kind: "boolean" }, span: span(tag.tagName) } };
    }
    if ((category === "flow" && name === "For") || (category === "primitive" && name === "VirtualList")) {
      const each = name === "VirtualList" ? props.items : props.each;
      const mode = forKeyMode(props.keyed);
      if (mode.kind === "unsupported") {
        report("K127", tag, `${name} keyed must be a key function${name === "For" ? ", true, or false" : ""}.`);
      } else if (name === "VirtualList" && mode.kind !== "selector") {
        report("K127", tag, "VirtualList keyed must be a key function.");
      } else if (each?.kind === "value" && each.expression.kind === "arrayLiteral" && mode.kind !== "positional") {
        if (mode.kind === "identity") checkStaticKeys(tag, each.expression, undefined);
        else if (mode.expression.kind === "arrowFn") checkStaticKeys(tag, each.expression, mode.expression);
      }
    }
    return { kind: "tag", name, category, componentFile, ...(intrinsic ? { tag: intrinsic } : {}), ...(spreadsChildren && !between ? { spreadsChildren } : {}),
      ...(spreadProps.size ? { spreadProps: [...spreadProps] } : {}), children, attributes: props, span: range };
  }

  /** `<Ctx value={…}>`: дети остаются на своих местах и помечаются значением контекста. */
  function provider(tag: ast.JsxOpeningLikeElement, children: UiNode[], lowering: LogicLowering, range: Span): UiNode {
    let value: LogicExpr | undefined;
    for (const attr of tag.attributes.properties) {
      const name = ast.isJsxAttribute(attr) ? original(attr.name) : "...";
      const init = ast.isJsxAttribute(attr) ? attr.initializer : undefined;
      if (name === "value" && init && ast.isStringLiteral(init)) {
        value = { kind: "stringLiteral", value: init.text, type: { kind: "string" }, span: span(init) };
      } else if (name === "value" && init && ast.isJsxExpression(init) && init.expression) {
        value = lowering.expression(init.expression);
      } else report("K127", attr, "A context provider takes `value` and children.");
    }
    if (!value) report("K127", tag, "A context provider takes `value` and children.");
    const context = lowering.expression(tag.tagName as ast.Expression);
    const mark = (nodes: UiNode[]) => {
      for (const child of nodes) {
        if (child.kind === "fragment") mark(child.children);
        else if (value) child.provided = [{ context, value }, ...(child.provided ?? [])];
      }
    };
    mark(children);
    return { kind: "fragment", children, span: range };
  }

  function checkStaticKeys(tag: ast.JsxOpeningLikeElement,
    each: Extract<LogicExpr, { kind: "arrayLiteral" }>, selector?: Extract<LogicExpr, { kind: "arrowFn" }>) {
    const body = selector?.body.kind === "expr" ? selector.body.expr : undefined;
    const field = body?.kind === "member" ? body.property : undefined;
    const keys = new Set<string | number>();
    for (const { value: item, spread } of each.elements) {
      if (spread) continue;
      const key = field && item.kind === "objectLiteral" ? item.parts.findLast(entry => entry.kind === "field" && entry.name === field)?.value : item;
      if (key?.kind !== "stringLiteral" && key?.kind !== "numberLiteral") continue;
      if (keys.has(key.value)) report("K201", tag, "Duplicate static list key.");
      keys.add(key.value);
    }
  }

  function functionBody(block: ast.ConciseBody, lowering: LogicLowering) {
    if (!ast.isBlock(block)) {
      const setup: LogicStmt[] = [];
      return { setup, body: returnedOnce(tree(block, lowering), setup) };
    }
    const last = block.statements.at(-1);
    if (!last || !ast.isReturnStatement(last) || !last.expression) {
      report("K128", block, "A component or slot needs a final return containing its view.");
      return { setup: [], body: { kind: "fragment", children: [], span: span(block) } satisfies UiNode };
    }
    const setup = once(block.statements.slice(0, -1).flatMap(stmt => setupStatement(stmt, lowering) ??
      [lowering.statement(stmt)].filter((item): item is LogicStmt => item !== null)), lowering.forward);
    return { setup, body: returnedOnce(tree(last.expression, lowering), setup) };
  }

  /**
   * Что компонент возвращает вне разметки, Solid тоже вычисляет один раз: условие корневого
   * тернарника и корневое значение. Выражения внутри разметки остаются живыми.
   */
  function returnedOnce(node: UiNode, setup: LogicStmt[]): UiNode {
    const take = (expression: LogicExpr) => {
      const out = once([{ kind: "return", value: expression, span: expression.span }]);
      const last = out.pop() as LogicStmt & { kind: "return" };
      setup.push(...out);
      return last.value!;
    };
    if (node.kind === "conditional") {
      return { ...node, test: take(node.test), yes: returnedOnce(node.yes, setup), no: returnedOnce(node.no, setup) };
    }
    return node.kind === "value" ? { ...node, expression: take(node.expression) } : node;
  }

  /** Имена своих хуков в этом файле, включая псевдонимы импорта и реэкспорта. */
  const hookNames = new Set([...project?.byName.keys() ?? []]);
  if (project) {
    for (const stmt of source.statements) {
      const bindings = ast.isImportDeclaration(stmt) ? stmt.importClause?.namedBindings : undefined;
      if (bindings && ast.isNamedImports(bindings)) for (const item of bindings.elements) {
        const raw = checker.getSymbolAtLocation(item.name);
        const target = raw && (raw.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(raw) : raw);
        const decl = target?.declarations[0]?.resolve();
        const isHook = decl && (
          project.hooks.has(decl) ||
          (ast.isVariableDeclaration(decl) && (() => {
            let init = decl.initializer;
            while (init && ast.isParenthesizedExpression(init)) init = init.expression;
            return Boolean(init && project.hooks.has(init));
          })())
        );
        if (isHook) hookNames.add(item.name.text);
      }
    }
  }
  const once = (statements: LogicStmt[], forward?: (symbolId: number) => boolean) => runSetupOnce(statements, hookNames, refused => {
    logicDiagnostics.push(diagnosticAt("KLOG0026", refused.span, "A loop or switch with `return` in the setup of a hook " +
      "can not be run once: move it into a function and call that."));
  }, forward);
  function diagnosticAt(code: LogicDiagnostic["code"], where: Span, message: string): LogicDiagnostic {
    const { line, character } = source.getLineAndCharacterOfPosition(where.start);
    return { code, level: "error", file, line: line + 1, column: character + 1, span: where, message };
  }

  /** Оператор установки компонента или хука с особым разбором; остальные понижаются как обычные. */
  function setupStatement(stmt: ast.Statement, lowering: LogicLowering): LogicStmt[] | undefined {
    if (ast.isVariableStatement(stmt) && stmt.declarationList.declarations.length === 1) {
      const declaration = stmt.declarationList.declarations[0];
      const init = declaration.initializer;
      // `const p = props` is the same live object under another name: its fields read the getters.
      if (init && stmt.declarationList.flags & ast.NodeFlags.Const && ast.isIdentifier(declaration.name)) {
        let value = init;
        while (ast.isParenthesizedExpression(value) || ast.isNonNullExpression(value) || ast.isAsExpression(value) ||
            ast.isSatisfiesExpression(value)) value = value.expression;
        const fields = ast.isIdentifier(value) ? propsFields(checker.getSymbolAtLocation(value)?.id, span(value)) : undefined;
        const binding = checker.getSymbolAtLocation(declaration.name);
        if (fields && binding) {
          projections.set(binding.id, fields);
          return [];
        }
      }
      if (init && ast.isCallExpression(init) && ast.isIdentifier(declaration.name)) {
        const hook = symbol(init.expression);
        const name = hook?.name;
        if ((name === "omit" || name === "merge") && primitiveDeclaration(hook?.declarations[0]?.resolve()?.getSourceFile().fileName)) {
          const result = projectProps(init, name, lowering);
          const binding = checker.getSymbolAtLocation(declaration.name);
          if (result && binding) projections.set(binding.id, result);
          return [];
        }
        if (name === "useNavigate" && primitiveDeclaration(hook?.declarations[0]?.resolve()?.getSourceFile().fileName)) {
          const binding = checker.getSymbolAtLocation(declaration.name);
          if (binding) navigateBindings.add(binding.id);
        }
      }
      if (init && ast.isCallExpression(init)) {
        const hook = symbol(init.expression);
        if (hook?.name === "useTranslation" && primitiveDeclaration(hook.declarations[0]?.resolve()?.getSourceFile().fileName)) {
          const nsArg = init.arguments[0];
          if (nsArg && ast.isStringLiteral(nsArg)) {
            const ns = nsArg.text;
            const varName = `__kiln_tr_${safeIdentifier(ns)}`;
            let trSymbolId = -1;
            if (ast.isObjectBindingPattern(declaration.name)) {
              for (const el of declaration.name.elements) {
                const elName = el.name;
                if (elName && (el.propertyName ?? elName).getText(source) === "t" && ast.isIdentifier(elName)) {
                  const id = checker.getSymbolAtLocation(elName)?.id;
                  if (id !== undefined) {
                    trSymbolId = id;
                    translationBindings.set(id, { varName, namespace: ns });
                  }
                }
              }
            } else if (ast.isIdentifier(declaration.name)) {
              const id = checker.getSymbolAtLocation(declaration.name)?.id;
              if (id !== undefined) {
                trSymbolId = id;
                translationBindings.set(id, { varName, namespace: ns });
              }
            }
            const range = span(stmt);
            const nsType: LogicType = { kind: "record", id: `Namespace_${safeIdentifier(ns)}`, name: `Namespace_${safeIdentifier(ns)}`, typeArgs: [], fields: [] };
            const keyIdent: LogicExpr = { kind: "ident", name: `Key_${safeIdentifier(ns)}`, type: unknown, span: span(nsArg) };
            return [{
              kind: "varDecl",
              name: varName,
              symbolId: trSymbolId,
              mutable: false,
              type: nsType,
              init: call("useTranslation", [keyIdent], nsType, span(init)),
              span: range,
            }];
          }
        }
      }
    }
    if (!ast.isVariableStatement(stmt)) return;
    const lowered = lowering.statement(stmt);
    if (lowered?.kind === "varDecl" && lowered.init.kind === "call" && lowered.init.callee.kind === "ident" &&
        ["kilnUi_useQuery", "kilnUi_useInfiniteQuery", "kilnUi_useSearch"].includes(lowered.init.callee.name)) {
      return [{ ...lowered, type: lowered.init.type }];
    }
    return lowered ? [lowered] : [];
  }

  /** The getters of the component's props or of an earlier copy of them; nothing for any other value. */
  function propsFields(binding: number | undefined, where: Span): Map<string, LogicExpr> | undefined {
    if (binding === undefined) return;
    const inherited = projections.get(binding);
    if (inherited) {
      const copy = new Map(inherited);
      if (withoutChildren.has(inherited)) withoutChildren.add(copy);
      return copy;
    }
    if (binding !== propBinding) return;
    return new Map(currentProps.filter(prop => prop.name !== "children").map(prop =>
      [prop.name, call(`__kiln_prop_${prop.name}`, [], prop.type, where)]));
  }

  const reportedProps = new Set<number>();
  /** `title(props)`, `[props]`, `{ ...props }`: on Android there is no such object. */
  function checkWholeProps(node: ast.Identifier): void {
    const shorthand = ast.isShorthandPropertyAssignment(node.parent) && node.parent.name === node;
    const binding = (shorthand ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node))?.id;
    if (binding === undefined || binding !== propBinding && !projections.has(binding)) return;
    // `props.id` reads one field; the name of `x.props` is not a use.
    if (ast.isPropertyAccessExpression(node.parent) && node.parent.expression === node) return;
    const range = span(node);
    if (reportedProps.has(range.start)) return;
    reportedProps.add(range.start);
    report("KLOG0014", node, `Construct ${node.text} used as a whole value is not supported: on Android every property is a getter of its own and there is no object to pass. Hint: read the fields, as in title({ id: ${node.text}.id }), or pass a getter () => ${node.text}.id to a hook or a context.`);
  }

  function projectProps(init: ast.CallExpression, mode: "omit" | "merge", lowering: LogicLowering) {
    const [first, second] = init.arguments;
    const target = mode === "omit" ? first : second;
    const fields = target && propsFields(checker.getSymbolAtLocation(target)?.id, span(target));
    if (!fields) {
      report("K128", init, "Props projection needs the current component's props or an earlier projection.");
      return;
    }
    if (mode === "omit") {
      for (const key of init.arguments.slice(1)) {
        if (!ast.isStringLiteral(key)) report("K128", key, "omit requires literal keys.");
        else {
          fields.delete(key.text);
          if (key.text === "children") withoutChildren.add(fields);
        }
      }
    } else if (first && ast.isObjectLiteralExpression(first)) {
      for (const entry of first.properties) {
        if (!ast.isPropertyAssignment(entry) || !(ast.isIdentifier(entry.name) || ast.isStringLiteral(entry.name))) {
          report("K128", entry, "merge defaults require statically named values.");
          continue;
        }
        // Decision 2026-12-22 (F5): merge default on a nullable prop field is a compile error with `??` hint.
        if (nullablePropNames.has(entry.name.text)) {
          const defText = original(entry.initializer);
          const range = span(entry);
          const { line, character } = source.getLineAndCharacterOfPosition(range.start);
          diagnostics.push({
            code: "KLOG0019",
            level: "error",
            file,
            line: line + 1,
            column: character + 1,
            span: range,
            message: `Default value in merge() for nullable prop "${entry.name.text}" is not supported; use \`?? ${defText}\` instead.`,
          });
          continue;
        }
        // merge() searches sources from right to left and falls back on undefined.
        const fallback = lowering.expression(entry.initializer);
        const previous = fields.get(entry.name.text);
        fields.set(entry.name.text, previous ? {
          kind: "nullish", left: previous, right: fallback, type: fallback.type, span: span(entry),
        } : fallback);
      }
    } else report("K128", init, "merge requires an object literal for defaults.");
    return fields;
  }

  const timerNames = new Set(["setTimeout", "setInterval", "clearTimeout", "clearInterval"]);
  let componentDepth = 0;
  let componentHasTimer = false;
  function globalTimerName(expr: ast.Expression): string | undefined {
    if (!ast.isIdentifier(expr)) return undefined;
    const sym = symbol(expr);
    if (!sym || !timerNames.has(sym.name)) return undefined;
    const decl = sym.declarations[0]?.resolve();
    if (!decl) return sym.name;
    return program.isSourceFileDefaultLibrary(decl.getSourceFile()) ? sym.name : undefined;
  }
  function injectKilnTimers(body: ast.ConciseBody) {
    if (ast.isBlock(body)) {
      const start = body.getStart(source);
      edits.push({ start: start + 1, end: start + 1,
        text: `\n  const __kiln_timers = __kiln_createKilnTimers();\n  __kiln_onCleanup(() => __kiln_timers.clearAll());\n  ` });
    } else {
      const start = body.getStart(source);
      const end = body.getEnd();
      edits.push({ start, end: start, text: `{ const __kiln_timers = __kiln_createKilnTimers(); __kiln_onCleanup(() => __kiln_timers.clearAll()); return ` });
      edits.push({ start: end, end, text: `; }` });
    }
  }

  const asyncAttrNames = new Set(["onFocus", "onBlur", "onLoad", "onError", "onContextMenu", "onKeyDown", "onKeyUp"]);
  // KILN-15-R1 P2-4: юнион-тип (например `Promise<T> | undefined`) не имеет одного
  // алиас-символа — проверяем каждого компонента юниона.
  function isPromiseLikeType(type: Type): boolean {
    if (type.isUnionType()) return type.getTypes().some(isPromiseLikeType);
    const name = type.getAliasSymbol()?.name ?? type.getSymbol()?.name;
    return name === "Promise" || name === "PromiseLike";
  }
  function isAsyncCall(node: ast.CallExpression): boolean {
    const sigs = checker.getTypeAtLocation(node.expression).getCallSignatures();
    if (!sigs.length) return false;
    return isPromiseLikeType(checker.getReturnTypeOfSignature(sigs[0]));
  }
  // Ссылка на async-функцию (`onFocus={load}`): тип-функции с Promise-подобным возвратом.
  function isAsyncFunctionRef(node: ast.Expression): boolean {
    const sigs = checker.getTypeAtLocation(node).getCallSignatures();
    if (!sigs.length) return false;
    return isPromiseLikeType(checker.getReturnTypeOfSignature(sigs[0]));
  }
  function findAsyncWork(root: ast.Node): ast.Node | undefined {
    // Сам обработчик/apply — async-функция: это асинхронная работа (истинное срабатывание).
    if ((ast.isArrowFunction(root) || ast.isFunctionExpression(root)) &&
        root.modifiers?.some(m => m.kind === ast.SyntaxKind.AsyncKeyword)) {
      return root;
    }
    // KILN-15-R1 P2-4: объявление `const f = async () => {}` без вызова — не работа;
    // ложное срабатывание убрано. Вызов такой функции ловится через isAsyncCall.
    let found: ast.Node | undefined;
    const walk = (n: ast.Node): void => {
      if (found) return;
      if (ast.isAwaitExpression(n) || (ast.isCallExpression(n) && isAsyncCall(n))) {
        found = n;
        return;
      }
      n.forEachChild(walk);
    };
    walk(root);
    return found;
  }

  /** Ждёт промис только `onClick` у `<button>`; в остальных синхронных местах приложение не соберётся. */
  function checkSynchronousSlot(node: ast.Expression): void {
    const literal = ast.isArrowFunction(node) || ast.isFunctionExpression(node);
    if (!literal && !ast.isIdentifier(node) && !ast.isPropertyAccessExpression(node)) return;
    if (!ast.isJsxExpression(node.parent) || !ast.isJsxAttribute(node.parent.parent)) return;
    const attribute = node.parent.parent;
    const name = original(attribute.name);
    const element = attribute.parent.parent as ast.JsxOpeningElement;
    if (asyncAttrNames.has(name) || name === "onClick" && element.tagName.getText() === "button") return;
    const isAsync = literal ? node.modifiers?.some(m => m.kind === ast.SyntaxKind.AsyncKeyword)
      : checker.getTypeAtLocation(node).getCallSignatures().some(signature => isPromiseLikeType(checker.getReturnTypeOfSignature(signature)));
    if (!isAsync) return;
    const slot = checker.getContextualType(node);
    const returns = slot && checker.getNonNullableType(slot).getCallSignatures()[0];
    if (!returns || isPromiseLikeType(checker.getReturnTypeOfSignature(returns))) return;
    report("KLOG0022", node, `Async function in ${name} is not supported: this handler is synchronous. Only <button onClick> awaits it; a component prop that receives it must return Promise<void>.`);
  }

  /** Типы данных `useQuery({…})`: написанные или выведенные; без них у данных не было бы типа. */
  function queryTypes(node: ast.CallExpression, lowering: LogicLowering): LogicType[] {
    const written = node.typeArguments;
    const types = written?.length
      ? written.map(item => lowering.typeFor(checker.getTypeFromTypeNode(item), item))
      : checker.getTypeArgumentsForResolvedSignature(checker.getResolvedSignature(node)).map(item => {
        if (!(item.flags & (TypeFlags.Unknown | TypeFlags.Any | TypeFlags.Never))) return lowering.typeFor(item, node);
        report("KLOG0014", node, `The data type of ${node.expression.getText()} cannot be inferred. ` +
          "Hint: write the type arguments, as in useQuery<Movie[]>({…}) or useInfiniteQuery<Page, number>({…}).");
        return unknown;
      });
    return types;
  }

  const lowerViews = (lowering: LogicLowering) => {
    for (const { name, exported, exportName, declaration } of declarations) lowering.scope(() => {
      componentDepth++;
      componentHasTimer = false;
      try {
      const parameter = declaration.parameters[0];
      propBinding = parameter && checker.getSymbolAtLocation(parameter.name)?.id;
      if (parameter && (!ast.isIdentifier(parameter.name) || declaration.parameters.length > 1)) {
        report("K128", parameter, "Components take a single named props parameter.");
      }
      nullablePropNames = new Set<string>();
      currentProps = parameter ? checker.getPropertiesOfType(checker.getTypeAtLocation(parameter)).map(prop => {
        const tsType = checker.getTypeOfSymbolAtLocation(prop, parameter);
        if (allowsNullType(tsType)) nullablePropNames.add(prop.name);
        const markup = prop.name !== "children" && isMarkupType(tsType);
        if (markup) {
          const declared = prop.declarations[0]?.resolve();
          report("KLOG0025", declared && declared.getSourceFile() === parameter.getSourceFile() ? declared : parameter,
            markupPropMessage(prop.name));
        }
        const type = prop.name === "children" || markup ? unknown : lowering.typeFor(tsType, parameter);
        return { name: prop.name, type, optional: Boolean(prop.flags & SymbolFlags.Optional) };
      }) : [];
      projections.clear();
      const { setup, body } = functionBody(declaration.body!, lowering);
      const requires = [...project?.required.get(declaration) ?? []].map(id => {
        const info = project!.contexts.get(id)!;
        return { name: info.name, file: fileName(info.file) };
      });
      components.push({ name, exported, exportName, props: currentProps, setup, body, span: span(declaration),
        ...(requires.length ? { requires } : {}) });
      if (componentHasTimer) injectKilnTimers(declaration.body!);
      } finally {
        componentDepth--;
      }
    });
  };
  const hookState: boolean[] = [];
  const hooks = project && {
    // Объявление контекста тоже даёт имя безымянному типу его значения.
    is: (node: ast.Node) => project.hooks.has(node) || [...project.contexts.values()].some(item => item.declaration === node),
    enter: () => {
      componentDepth++;
      hookState.push(componentHasTimer);
      componentHasTimer = false;
      propBinding = undefined;
      currentProps = [];
      projections.clear();
    },
    leave: (node: ast.Node) => {
      const timers = componentHasTimer;
      if (timers) injectKilnTimers((node as ComponentDecl).body!);
      componentDepth--;
      componentHasTimer = hookState.pop()!;
      const info = project.hooks.get(node)!;
      return { timers, cleanup: info.cleanup, window: info.window };
    },
    statement: setupStatement,
    finish: once,
  };
  const overrideExpression = (node: ast.Expression, lowering: LogicLowering): LogicExpr | undefined => {
    if (componentDepth > 0 && ast.isCallExpression(node) && ast.isIdentifier(node.expression)) {
      const timer = globalTimerName(node.expression);
      if (timer) {
        edit(node.expression, `__kiln_timers.${timer.startsWith("clear") ? "clear" : timer}`);
        componentHasTimer = true;
      }
    }
    // KLOG0022: async work is not supported in synchronous focus/lifecycle handlers or createEffect apply/compute.
    if (ast.isArrowFunction(node) || ast.isFunctionExpression(node)) {
      const attr = ast.isJsxAttribute(node.parent) ? node.parent
        : ast.isJsxExpression(node.parent) && ast.isJsxAttribute(node.parent.parent) ? node.parent.parent
        : undefined;
      if (attr && asyncAttrNames.has(original(attr.name))) {
        const offender = findAsyncWork(node);
        if (offender) report("KLOG0022", offender, `Async call in ${original(attr.name)} is not supported; use setTimeout or an async onClick handler.`);
      }
    }
    checkSynchronousSlot(node);
    // KILN-15-R1 P2-4: `onFocus={ref}` — ссылка на async-функцию (пропуск).
    if (!ast.isArrowFunction(node) && !ast.isFunctionExpression(node) &&
        ast.isJsxExpression(node.parent) && ast.isJsxAttribute(node.parent.parent)) {
      const attr = node.parent.parent;
      if (asyncAttrNames.has(original(attr.name)) && isAsyncFunctionRef(node)) {
        report("KLOG0022", node, `Async call in ${original(attr.name)} is not supported; use setTimeout or an async onClick handler.`);
      }
    }
    if (ast.isCallExpression(node) && ast.isIdentifier(node.expression)) {
      const sym = symbol(node.expression);
      if ((sym?.name === "createEffect" || sym?.name === "useKeyHandler") && primitiveDeclaration(sym.declarations[0]?.resolve()?.getSourceFile().fileName)) {
        for (const arg of node.arguments) {
          const offender = findAsyncWork(arg) ?? (sym.name === "useKeyHandler" && isAsyncFunctionRef(arg) ? arg : undefined);
          if (offender) {
            report("KLOG0022", offender, `Async call in ${sym.name} is not supported; use setTimeout or an async onClick handler.`);
            break;
          }
        }
      }
    }
    const range = span(node);
    if (ast.isIdentifier(node)) checkWholeProps(node);
    if (ast.isPropertyAccessExpression(node)) {
      const binding = checker.getSymbolAtLocation(node.expression)?.id;
      const projected = binding === undefined ? undefined : projections.get(binding)?.get(node.name.text);
      if (projected) return { ...projected, span: range };
      // `children` is markup of the component, a copy of the props does not carry it.
      if (node.name.text === "children" && binding !== undefined && projections.has(binding)) {
        report("KLOG0014", node, `Construct children of a copy of props is not supported. Hint: write props.children.`);
      }
    }
    if (ast.isPropertyAccessExpression(node) && propBinding !== undefined &&
        checker.getSymbolAtLocation(node.expression)?.id === propBinding) {
      // Markup is read by `tree` as a slot and never gets here. As a value, `children` of the type `Children`
      // does not lower; another type (`JSX.Element`) must not get around that: on Android there is no value,
      // and in a browser it could put a button into a button unseen (K129).
      if (node.name.text === "children") {
        report("KLOG0012", node, "props.children is markup, not a value. Hint: write {props.children} where it " +
          "is shown (also as a branch of ?: or the child of <Show>).");
        return call("__kiln_prop_children", [], unknown, range);
      }
      const prop = currentProps.find(item => item.name === node.name.text);
      if (prop) return call(`__kiln_prop_${prop.name}`, [], lowering.type(node), range);
    }
    if (ast.isCallExpression(node)) {
      const calleeSym = symbol(node.expression);
      const target = calleeSym?.declarations[0]?.resolve()?.getSourceFile();
      const sameFileComponent = target?.fileName === absoluteFile && calleeSym !== undefined && localComponentSymbols.has(calleeSym.id);
      // KILN-19a/2: кросс-.tsx вызов — K128 только если цель компонент (вызов компонента как функции).
      // Портативный логический экспорт (функция/константа верхнего уровня без JSX) разрешён в теле
      // компонента, обработчике и createMemo; K128 остаётся для компонентов и кода внешнего пакета.
      const crossTsxComponent = target !== undefined && target.fileName.endsWith(".tsx") && target.fileName !== absoluteFile &&
        refersToComponent(node.expression);
      if (target && (sameFileComponent || crossTsxComponent ||
          program.isSourceFileFromExternalLibrary(target) && isPackageFile(target.fileName) && !primitiveDeclaration(target.fileName))) {
        report("K128", node.expression, "Calls across the UI boundary require a portable logic export.");
      }
    }
    if (ast.isCallExpression(node) && ast.isIdentifier(node.expression)) {
      const sym = symbol(node.expression);
      const binding = checker.getSymbolAtLocation(node.expression)?.id;
      if (binding !== undefined && navigateBindings.has(binding) && node.arguments[0] && ast.isObjectLiteralExpression(node.arguments[0])) {
        const fields = new Map<string, ast.Expression>();
        for (const prop of node.arguments[0].properties) {
          if (ast.isPropertyAssignment(prop) && (ast.isIdentifier(prop.name) || ast.isStringLiteral(prop.name))) {
            fields.set(prop.name.text, prop.initializer);
          } else if (ast.isShorthandPropertyAssignment(prop) && ast.isIdentifier(prop.name)) {
            fields.set(prop.name.text, prop.name);
          }
        }
        const emptyMapExpr = (): LogicExpr => call("emptyMap", [], unknown, range);
        const falseExpr = (): LogicExpr => ({ kind: "booleanLiteral", value: false, type: { kind: "boolean" }, span: range });
        const navCall = call(node.expression.text, [
          fields.has("to") ? lowering.expression(fields.get("to")!) : { kind: "stringLiteral", value: "/", type: { kind: "string" }, span: range },
          fields.has("params") ? lowering.expression(fields.get("params")!) : emptyMapExpr(),
          fields.has("search") ? lowerSearchValues(fields.get("search")!) : emptyMapExpr(),
          fields.has("replace") ? lowering.expression(fields.get("replace")!) : falseExpr(),
        ], { kind: "void" }, range);
        if (navCall.kind === "call") navCall.callee = lowering.expression(node.expression);
        return navCall;

        // The values of one search are of different kinds, which no dictionary of the logic holds: they are
        // passed one by one. An absent value (`undefined`) adds no key.
        function lowerSearchValues(value: ast.Expression): LogicExpr {
          // A spread or a computed key is left to the common lowering, so that no key is dropped silently.
          const plain = (item: ast.ObjectLiteralElementLike): boolean => ast.isShorthandPropertyAssignment(item) ||
            ast.isPropertyAssignment(item) && (ast.isIdentifier(item.name) || ast.isStringLiteral(item.name));
          if (!ast.isObjectLiteralExpression(value) || !value.properties.every(plain)) return lowering.expression(value);
          const pairs = value.properties.flatMap(item => {
            if (!ast.isPropertyAssignment(item) && !ast.isShorthandPropertyAssignment(item)) return [];
            const given = ast.isPropertyAssignment(item) ? item.initializer : ast.isIdentifier(item.name) ? item.name : undefined;
            if (!given || !(ast.isIdentifier(item.name) || ast.isStringLiteral(item.name))) return [];
            const key: LogicExpr = { kind: "stringLiteral", value: item.name.text, type: { kind: "string" }, span: range };
            return [key, lowering.expression(given)];
          });
          return pairs.length ? call("kilnSearchOf", pairs, unknown, range) : emptyMapExpr();
        }
      }
      const tr = binding !== undefined ? translationBindings.get(binding) : undefined;
      if (tr) {
        const keyArg = node.arguments[0];
        if (keyArg && ast.isStringLiteral(keyArg)) {
          const argsObj = node.arguments[1];
          const loweredArgs: LogicExpr[] = [];
          if (argsObj && ast.isObjectLiteralExpression(argsObj)) {
            const entries: [string, LogicExpr][] = [];
            for (const prop of argsObj.properties) {
              if (ast.isPropertyAssignment(prop) && (ast.isIdentifier(prop.name) || ast.isStringLiteral(prop.name))) {
                entries.push([prop.name.text, lowering.expression(prop.initializer)]);
              } else if (ast.isShorthandPropertyAssignment(prop) && ast.isIdentifier(prop.name)) {
                entries.push([prop.name.text, lowering.expression(prop.name)]);
              }
            }
            entries.sort((a, b) => a[0].localeCompare(b[0]));
            for (const [, expr] of entries) loweredArgs.push(expr);
          }
          return memberCall(tr.varName, `t_${safeIdentifier(keyArg.text)}`, loweredArgs, { kind: "string" }, range);
        }
      }
      const name = sym?.name;
      if (name === "Boolean") return call("kilnUiTruthy", node.arguments.map(lowering.expression), { kind: "boolean" }, range);
      const fromPrimitives = primitiveDeclaration(sym?.declarations[0]?.resolve()?.getSourceFile().fileName);
      if (name && fromPrimitives && (reactiveNames.includes(name) || uiHookNames.includes(name))) {
        if (name === "useKeyHandler" && node.arguments[0]) {
          const at = node.arguments.at(-1)!.getEnd();
          if (!keyCalls.some(call => call.at === at)) {
            keyCalls.push({ at, needsDepth: node.arguments.length === 1, names: registeredKeysOf(node.arguments[0]) });
          }
        }
        const nullExpr = (): LogicExpr => ({ kind: "nullLiteral", type: { kind: "null" }, span: range });
        if (name === "useQuery" && node.arguments[0] && ast.isObjectLiteralExpression(node.arguments[0])) {
          const fields = new Map<string, ast.Expression>();
          for (const prop of node.arguments[0].properties) {
            if (ast.isPropertyAssignment(prop) && (ast.isIdentifier(prop.name) || ast.isStringLiteral(prop.name))) {
              fields.set(prop.name.text, prop.initializer);
            } else if (ast.isShorthandPropertyAssignment(prop) && ast.isIdentifier(prop.name)) {
              fields.set(prop.name.text, prop.name);
            }
          }
          const getField = (k: string) => fields.has(k) ? lowering.expression(fields.get(k)!) : nullExpr();
          const queryKeyExpr = fields.has("queryKey") && ast.isArrayLiteralExpression(fields.get("queryKey")!)
            ? {
                kind: "arrayLiteral" as const,
                elements: (fields.get("queryKey") as ast.ArrayLiteralExpression).elements.map(el => ({
                  value: lowering.expression(el),
                  spread: false,
                })),
                type: { kind: "array" as const, element: { kind: "queryKeyPart" as const } },
                span: span(fields.get("queryKey")!),
              }
            : getField("queryKey");
          const [tArg] = queryTypes(node, lowering);
          const retType: LogicType = {
            kind: "function", typeParams: [], params: [], async: false,
            returnType: { kind: "record", id: "KilnUiQueryResult", name: "KilnUiQueryResult", typeArgs: [tArg], fields: [] },
          };
          return call("kilnUi_useQuery", [
            queryKeyExpr, getField("queryFn"),
            getField("staleTime"), getField("gcTime"), getField("enabled"), getField("retry"), getField("retryDelay"),
          ], retType, range);
        }
        if (name === "useInfiniteQuery" && node.arguments[0] && ast.isObjectLiteralExpression(node.arguments[0])) {
          const fields = new Map<string, ast.Expression>();
          for (const prop of node.arguments[0].properties) {
            if (ast.isPropertyAssignment(prop) && (ast.isIdentifier(prop.name) || ast.isStringLiteral(prop.name))) {
              fields.set(prop.name.text, prop.initializer);
            } else if (ast.isShorthandPropertyAssignment(prop) && ast.isIdentifier(prop.name)) {
              fields.set(prop.name.text, prop.name);
            }
          }
          const getField = (k: string) => fields.has(k) ? lowering.expression(fields.get(k)!) : nullExpr();
          const queryKeyExpr = fields.has("queryKey") && ast.isArrayLiteralExpression(fields.get("queryKey")!)
            ? {
                kind: "arrayLiteral" as const,
                elements: (fields.get("queryKey") as ast.ArrayLiteralExpression).elements.map(el => ({
                  value: lowering.expression(el),
                  spread: false,
                })),
                type: { kind: "array" as const, element: { kind: "queryKeyPart" as const } },
                span: span(fields.get("queryKey")!),
              }
            : getField("queryKey");
          const [tArg, pArg] = queryTypes(node, lowering);
          const retType: LogicType = {
            kind: "function", typeParams: [], params: [], async: false,
            returnType: { kind: "record", id: "KilnUiInfiniteQueryResult", name: "KilnUiInfiniteQueryResult", typeArgs: [tArg, pArg], fields: [] },
          };
          return call("kilnUi_useInfiniteQuery", [
            queryKeyExpr, getField("initialPageParam"), getField("queryFn"), getField("getNextPageParam"),
            getField("staleTime"), getField("gcTime"), getField("enabled"), getField("retry"), getField("retryDelay"),
          ], retType, range);
        }
        // `useQuery(options())`: настройки приходят значением `UiQueryOptions<T>`.
        if ((name === "useQuery" || name === "useInfiniteQuery") && node.arguments[0]) {
          const args = checker.getTypeArgumentsForResolvedSignature(checker.getResolvedSignature(node))
            .map(item => lowering.typeFor(item, node));
          const record = name === "useQuery" ? "KilnUiQueryResult" : "KilnUiInfiniteQueryResult";
          const options = lowering.expression(node.arguments[0]);
          const expected = name === "useQuery" ? "KilnUiQueryOptions" : "KilnUiInfiniteQueryOptions";
          const given = options.type.kind === "nullable" ? options.type.inner : options.type;
          if (given.kind !== "record" || given.id !== expected) {
            report("KLOG0014", node.arguments[0], `Construct ${name}() of this value is not supported: it takes an object ` +
              `literal or a value of Ui${expected.slice(6)}<…>. Hint: annotate the function or the variable with that type, ` +
              "without fields of its own.");
          }
          return call(`kilnUi_${name}`, [options], {
            kind: "function", typeParams: [], params: [], async: false,
            returnType: { kind: "record", id: record, name: record, typeArgs: args, fields: [] },
          }, range);
        }
        if (name === "useSearch") return lowerSearch(node, lowering, range);
        if (name === "useNavigate") {
          return call("kilnUi_useNavigate", [], { kind: "record", id: "KilnUiNavigator", name: "KilnUiNavigator", typeArgs: [], fields: [] }, range);
        }
        // A projection of props is lowered by the setup; anywhere else there is no function to call.
        if (name === "omit" || name === "merge") {
          report("K128", node, `${name}() is supported only for the props of a component, in a statement of its setup. ` +
            "Hint: build the object with a spread, as in { ...defaults, ...value }.");
          return nullExpr();
        }
        // Вне установки компонента остаётся только значение уровня модуля (остальное — KLOG0026).
        const prefix = componentDepth === 0 && (name === "createSignal" || name === "createMemo") ? "kilnModule_" : "kilnUi_";
        return call(prefix + name, node.arguments.map(lowering.expression), lowering.type(node), range);
      }
    }
    if (ast.isCallExpression(node) && ast.isPropertyAccessExpression(node.expression) && node.expression.name.text === "t") {
      const binding = checker.getSymbolAtLocation(node.expression.expression)?.id;
      const tr = binding !== undefined ? translationBindings.get(binding) : undefined;
      if (tr) {
        const keyArg = node.arguments[0];
        if (keyArg && ast.isStringLiteral(keyArg)) {
          const argsObj = node.arguments[1];
          const loweredArgs: LogicExpr[] = [];
          if (argsObj && ast.isObjectLiteralExpression(argsObj)) {
            const entries: [string, LogicExpr][] = [];
            for (const prop of argsObj.properties) {
              if (ast.isPropertyAssignment(prop) && (ast.isIdentifier(prop.name) || ast.isStringLiteral(prop.name))) {
                entries.push([prop.name.text, lowering.expression(prop.initializer)]);
              } else if (ast.isShorthandPropertyAssignment(prop) && ast.isIdentifier(prop.name)) {
                entries.push([prop.name.text, lowering.expression(prop.name)]);
              }
            }
            entries.sort((a, b) => a[0].localeCompare(b[0]));
            for (const [, expr] of entries) loweredArgs.push(expr);
          }
          return memberCall(tr.varName, `t_${safeIdentifier(keyArg.text)}`, loweredArgs, { kind: "string" }, range);
        }
      }
    }
  };
  /**
   * `useSearch<T>()`: Android builds the class of `T` from the search of the page; the web takes the list of
   * the fields, to give an object with the keys of `T` which are there. A required field has an empty value
   * when there is none, which only happens without a router.
   */
  function lowerSearch(node: ast.CallExpression, lowering: LogicLowering, range: Span): LogicExpr {
    const typeNode = node.typeArguments?.[0];
    const fields = typeNode && searchFields(checker, typeNode);
    const type: LogicType = typeNode && typeof fields === "object"
      ? lowering.typeFor(checker.getTypeFromTypeNode(typeNode), typeNode) : unknown;
    const result: LogicType = { kind: "function", typeParams: [], params: [], async: false, returnType: type };
    // The error of a wrong `T` is already reported.
    if (!fields || typeof fields !== "object" || type.kind !== "record") return call("kilnUi_useSearch", [], result, range);
    const at = node.getEnd() - 1;
    if (!edits.some(edit => edit.start === at && edit.end === at)) {
      edits.push({ start: at, end: at, text: JSON.stringify(fields.map(field => [field.name, field.kind, field.optional ? 0 : 1])) });
    }
    const source: LogicExpr = { kind: "ident", name: "__kiln_search", type: { kind: "dict", value: unknown }, span: range };
    const parts = fields.map(field => {
      const declared = type.fields.find(item => item.name === field.name)!.type;
      const nullable = declared.kind === "nullable";
      const kind = field.kind[0].toUpperCase() + field.kind.slice(1);
      return { kind: "field" as const, name: field.name, value: call(`kilnSearch${nullable ? "" : "Required"}${kind}`,
        [source, { kind: "stringLiteral", value: field.name, type: { kind: "string" }, span: range }], declared, range) };
    });
    const build: LogicExpr = {
      kind: "arrowFn", params: [{ name: "__kiln_search", symbolId: -1, type: { kind: "dict", value: unknown }, optional: false, span: range }],
      scopeId: -1,
      body: { kind: "expr", expr: { kind: "objectLiteral", recordId: type.id, recordName: type.name, typeArgs: type.typeArgs, parts, type, span: range } },
      returnType: type, effects: sync, type: { kind: "function", typeParams: [], params: [], async: false, returnType: type },
      span: range,
    };
    return call("kilnUi_useSearch", [build], result, range);
  }
  const logic = lowerLogicFragments(program, checker, input, fileName, logicDiagnostics,
    logicOnly ? undefined : lowerViews,
    // В модуле без компонентов обычные функции понижаются как логика: замены действуют только в хуках.
    (node, lowering) => logicOnly && componentDepth === 0 && !isModuleState(node) ? undefined : overrideExpression(node, lowering),
    kilnTypes(typeFiles), localComponentSymbols, (path: string) => isKilnTypeFile(path, typeFiles), hooks);
  if (logicOnly) logic.reactive = true;
  diagnostics.push(...logicDiagnostics);
  edits.push(...sourceRewrites(source));
  return { file, source: source.getFullText(), components, logic, edits, imports,
    ...(keyCalls.length ? { keyCalls } : {}), ...(keyButtons.length ? { keyButtons } : {}), ...(themeUses.length ? { themeUses } : {}) };

  function isModuleState(node: ast.Expression) {
    if (!ast.isCallExpression(node) || !ast.isIdentifier(node.expression)) return false;
    const sym = symbol(node.expression);
    return Boolean(sym && ["createSignal", "createMemo", "createContext"].includes(sym.name) &&
      primitiveDeclaration(sym.declarations[0]?.resolve()?.getSourceFile().fileName));
  }
}

/** Типы API, у которых в выводе своё имя; действуют и в обычных модулях логики. */
export function kilnTypes(typeFiles: ReadonlySet<string>) {
  const runtimeRecords: Record<string, string> = {
    ElementRef: "KilnElementRef", RouteContextHandle: "KilnUiRouteContext", RouteNavigateFn: "KilnUiNavigator",
    UiQueryResult: "KilnUiQueryResult", UiInfiniteQueryResult: "KilnUiInfiniteQueryResult",
    UiQueryOptions: "KilnUiQueryOptions", UiInfiniteQueryOptions: "KilnUiInfiniteQueryOptions", Context: "KilnContext",
  };
  /**
   * Безымянный объект с формой настроек запроса — это и есть `UiQueryOptions`: автор вправе не писать
   * аннотацию у функции, переменной или литерала, а рантайму нужна запись с именем.
   */
  const queryShape = (type: Type, checker: Checker, resolve: (inner: Type) => LogicType): LogicType | undefined => {
    const own = type.getSymbol();
    if (type.getAliasSymbol() || !own || !(own.flags & (SymbolFlags.ObjectLiteral | SymbolFlags.TypeLiteral))) return;
    const properties = new Map(checker.getPropertiesOfType(type).map(item => [item.name, item]));
    if (!properties.has("queryKey") || !properties.has("queryFn")) return;
    const infinite = properties.has("initialPageParam") && properties.has("getNextPageParam");
    const allowed = ["queryKey", "queryFn", "staleTime", "gcTime", "enabled", "retry", "retryDelay",
      ...(infinite ? ["initialPageParam", "getNextPageParam"] : [])];
    if ([...properties.keys()].some(name => !allowed.includes(name))) return;
    const load = checker.getTypeOfSymbol(properties.get("queryFn")!)?.getCallSignatures()[0];
    const result = load && checker.getReturnTypeOfSignature(load);
    const loaded = result && resolve(result);
    if (loaded?.kind !== "promise") return;
    const param = infinite ? checker.getTypeOfSymbol(properties.get("initialPageParam")!) : undefined;
    const name = infinite ? "KilnUiInfiniteQueryOptions" : "KilnUiQueryOptions";
    return { kind: "record", id: name, name, typeArgs: [loaded.value, ...(param ? [resolve(param)] : [])], fields: [] };
  };
  return (type: Type, checker: Checker, resolve: (inner: Type) => LogicType): LogicType | undefined => {
    const shaped = queryShape(type, checker, resolve);
    if (shaped) return shaped;
    const alias = type.getAliasSymbol() ?? type.getSymbol();
    const fromPrims = alias && isKilnTypeFile(alias.declarations[0]?.resolve()?.getSourceFile().fileName ?? "", typeFiles);
    if (!fromPrims) return;
    if (Object.hasOwn(runtimeRecords, alias.name)) {
      const args = type.getAliasSymbol() ? type.getAliasTypeArguments()
        : type.isTypeReference() ? checker.getTypeArguments(type as TypeReference) : [];
      const name = runtimeRecords[alias.name];
      return { kind: "record", id: name, name, typeArgs: args.map(resolve), fields: [] };
    }
    if (alias.name === "Translator" || alias.name === "RouteDestinationInput") return unknown;
    if (alias.name === "Setter") {
      return { kind: "function", typeParams: [], params: [{ name: "value", type: unknown, optional: false }],
        returnType: { kind: "void" }, async: false };
    }
  };
}

function call(name: string, args: LogicExpr[], type: LogicType, span: Span): LogicExpr {
  return { kind: "call", callee: { kind: "ident", name, type: unknown, span }, args, typeArgs: [], effects: sync, type, span };
}

function memberCall(obj: string, property: string, args: LogicExpr[], type: LogicType, span: Span): LogicExpr {
  return {
    kind: "call",
    callee: {
      kind: "member",
      object: { kind: "ident", name: obj, type: unknown, span },
      property,
      optional: false,
      receiverKind: "record",
      type: unknown,
      span,
    },
    args,
    typeArgs: [],
    effects: sync,
    type,
    span,
  };
}
