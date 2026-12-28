import { capabilities } from "./capabilities.ts";
import { targetInput } from "./prune.ts";
import { strictChecks } from "./strict.ts";
import type { Capability, KilnTarget, TargetInput } from "./index.ts";
import type { Diagnostic, UiNode } from "../parse/index.ts";
import type { Span } from "../ir/index.ts";
import type { LogicExpr, LogicImportDecl, LogicProjectIr, LogicStmt } from "../logic/index.ts";

export interface UsageSite {
  file: string;
  line: number;
  column: number;
  span?: Span;
}

export interface ProjectUsage {
  capabilities: Map<Capability, UsageSite>;
  cssProperties: Map<string, UsageSite>;
}

/** Примитивы, которые объявляют отдельной возможностью цели. */
const primitiveCapability: Record<string, Capability> = { VirtualList: "virtualList", FocusGroup: "focus" };
const capabilitySet = new Set<string>(capabilities);
const hookNames = new Set<string>([
  "useQuery", "useInfiniteQuery", "useTranslation", "useNavigate", "useGoBack",
  "useBackHandler", "useKeyHandler", "useRouteParams", "useSearch", "useRouteContext", "logFrame",
  "usePlatform", "useTvMode", "useWindowClass", "setTvMode", "createContext", "useContext", "useQueryClient",
]);
const timerNames = new Set(["setTimeout", "setInterval", "clearTimeout", "clearInterval"]);
// KILN-19a: в IR таймеры помечены ключами JS-каталога.
const timerBuiltinNames = new Set(["global.setTimeout", "global.setInterval", "global.clearTimeout", "global.clearInterval"]);

function lineColumn(source: string | undefined, start: number): { line: number; column: number } {
  if (source === undefined) return { line: 1, column: 1 };
  const lines = source.slice(0, start).split(/\r\n|\r|\n/);
  return { line: lines.length, column: lines.at(-1)!.length + 1 };
}

function walkExpr(expr: LogicExpr, visit: (expr: LogicExpr) => void): void {
  visit(expr);
  switch (expr.kind) {
    case "binary": walkExpr(expr.left, visit); walkExpr(expr.right, visit); break;
    case "unary": walkExpr(expr.operand, visit); break;
    case "logical": walkExpr(expr.left, visit); walkExpr(expr.right, visit); break;
    case "nullish": walkExpr(expr.left, visit); walkExpr(expr.right, visit); break;
    case "conditional": walkExpr(expr.condition, visit); walkExpr(expr.whenTrue, visit); walkExpr(expr.whenFalse, visit); break;
    case "assign": walkExpr(expr.target, visit); walkExpr(expr.value, visit); break;
    case "update": walkExpr(expr.operand, visit); break;
    case "call": walkExpr(expr.callee, visit); expr.args.forEach(arg => walkExpr(arg, visit)); break;
    case "methodCall": walkExpr(expr.object, visit); expr.args.forEach(arg => walkExpr(arg, visit)); break;
    case "member": walkExpr(expr.object, visit); break;
    case "index": walkExpr(expr.object, visit); walkExpr(expr.index, visit); break;
    case "objectLiteral":
      expr.parts.forEach(part => walkExpr(part.value, visit));
      break;
    case "arrayLiteral": expr.elements.forEach(element => walkExpr(element.value, visit)); break;
    case "tupleLiteral": expr.elements.forEach(element => walkExpr(element, visit)); break;
    case "spread": walkExpr(expr.expr, visit); break;
    case "template": expr.expressions.forEach(part => walkExpr(part, visit)); break;
    case "arrowFn":
      if (expr.body.kind === "expr") walkExpr(expr.body.expr, visit);
      else expr.body.statements.forEach(statement => walkStmt(statement, visit));
      break;
    case "await": walkExpr(expr.expr, visit); break;
    case "newMap": if (expr.entries) walkExpr(expr.entries, visit); break;
    case "newSet": if (expr.values) walkExpr(expr.values, visit); break;
    case "newError": walkExpr(expr.message, visit); break;
    case "numberLiteral": case "stringLiteral": case "booleanLiteral": case "nullLiteral":
    case "ident": case "newAbortController": break;
    default: assertNever(expr);
  }
}

function walkStmt(stmt: LogicStmt, visit: (expr: LogicExpr) => void): void {
  switch (stmt.kind) {
    case "block": stmt.statements.forEach(statement => walkStmt(statement, visit)); break;
    case "varDecl": walkExpr(stmt.init, visit); break;
    case "expr": walkExpr(stmt.expr, visit); break;
    case "return": if (stmt.value) walkExpr(stmt.value, visit); break;
    case "if":
      walkExpr(stmt.condition, visit);
      walkStmt(stmt.thenBranch, visit);
      if (stmt.elseBranch) walkStmt(stmt.elseBranch, visit);
      break;
    case "switch":
      walkExpr(stmt.discriminant, visit);
      stmt.cases.forEach(entry => {
        if (entry.test) walkExpr(entry.test, visit);
        entry.statements.forEach(statement => walkStmt(statement, visit));
      });
      break;
    case "while": walkExpr(stmt.condition, visit); walkStmt(stmt.body, visit); break;
    case "for":
      if (stmt.init) walkStmt(stmt.init, visit);
      if (stmt.condition) walkExpr(stmt.condition, visit);
      stmt.update?.forEach(item => walkExpr(item, visit));
      walkStmt(stmt.body, visit);
      break;
    case "forOf": walkExpr(stmt.iterable, visit); walkStmt(stmt.body, visit); break;
    case "try":
      stmt.tryBlock.forEach(statement => walkStmt(statement, visit));
      stmt.catchClause?.body.forEach(statement => walkStmt(statement, visit));
      stmt.finallyBlock?.forEach(statement => walkStmt(statement, visit));
      break;
    case "throw": walkExpr(stmt.value, visit); break;
    case "break": case "continue": case "declare": break;
    default: assertNever(stmt);
  }
}

/** Полнота обхода: новый вид выражения или оператора роняет typecheck, а не молча пропускается. */
function assertNever(value: never): never {
  throw new Error(`Неизвестный вид: ${JSON.stringify(value)}`);
}

function walkNode(node: UiNode, source: string | undefined, record: (capability: Capability, site: UsageSite) => void, visit: (expr: LogicExpr) => void): void {
  if (node.kind === "tag") {
    const capability = primitiveCapability[node.name] ??
      (capabilitySet.has(node.name) ? node.name as Capability : undefined);
    if (capability) record(capability, { ...lineColumn(source, node.span.start), file: node.span.file, span: node.span });
    node.children.forEach(child => walkNode(child, source, record, visit));
    for (const value of Object.values(node.attributes)) {
      if (value.kind === "value") walkExpr(value.expression, visit);
      else if (value.kind === "classes") value.entries.forEach(entry => { if (entry.test) walkExpr(entry.test, visit); });
      else if (value.kind === "style") {
        record("inlineStyle", { ...lineColumn(source, node.span.start), file: node.span.file, span: node.span });
        if (value.style.width) walkExpr(value.style.width.expression, visit);
        if (value.style.height) walkExpr(value.style.height.expression, visit);
      } else if (value.kind === "node") walkNode(value.node, source, record, visit);
    }
  } else if (node.kind === "fragment") {
    node.children.forEach(child => walkNode(child, source, record, visit));
  } else if (node.kind === "value") {
    walkExpr(node.expression, visit);
  } else if (node.kind === "conditional") {
    walkExpr(node.test, visit);
    walkNode(node.yes, source, record, visit);
    walkNode(node.no, source, record, visit);
  } else if (node.kind === "callback") {
    node.setup.forEach(stmt => walkStmt(stmt, visit));
    walkNode(node.body, source, record, visit);
  }
}

/** Псевдонимы импорта: локальное имя → имя из API Kiln (`import { useNavigate as nav }`). */
function aliasMap(imports: readonly LogicImportDecl[]): Map<string, string> {
  const aliases = new Map<string, string>();
  for (const decl of imports) {
    for (const name of decl.names) if (name.local !== name.imported) aliases.set(name.local, name.imported);
  }
  return aliases;
}

function logicVisit(expr: LogicExpr, file: string, source: string | undefined, record: (capability: Capability, site: UsageSite) => void, aliases: ReadonlyMap<string, string>): void {
  if (expr.kind !== "call") return;
  const callee = expr.callee.kind === "ident" ? expr.callee.name : undefined;
  const name = callee === undefined ? undefined
    : callee.startsWith("kilnUi_") ? callee.slice("kilnUi_".length)
    : aliases.get(callee) ?? callee;
  const site = { ...lineColumn(source, expr.span.start), file, span: expr.span };
  if (name && hookNames.has(name)) record(name as Capability, site);
  if ((expr.builtin && timerBuiltinNames.has(expr.builtin)) || (name && timerNames.has(name))) record("timers", site);
}

/** Какие возможности и CSS-свойства использует проект и где первое место использования. */
export function collectUsage(input: TargetInput): ProjectUsage {
  const usage: ProjectUsage = { capabilities: new Map(), cssProperties: new Map() };
  const record = (capability: Capability, site: UsageSite) => {
    if (!usage.capabilities.has(capability)) usage.capabilities.set(capability, site);
  };
  for (const view of input.views) {
    const aliases = aliasMap(view.logic.imports);
    const visit = (expr: LogicExpr) => logicVisit(expr, view.file, view.source, record, aliases);
    for (const component of view.components) {
      component.setup.forEach(stmt => walkStmt(stmt, visit));
      walkNode(component.body, view.source, record, visit);
    }
    view.logic.functions.forEach(fn => fn.body.forEach(stmt => walkStmt(stmt, visit)));
    view.logic.vars.forEach(decl => walkExpr(decl.init, visit));
  }
  for (const module of input.logic?.modules ?? []) {
    const source = input.logicSources?.[module.file];
    const aliases = aliasMap(module.imports);
    const visit = (expr: LogicExpr) => logicVisit(expr, module.file, source, record, aliases);
    module.functions.forEach(fn => fn.body.forEach(stmt => walkStmt(stmt, visit)));
    module.vars.forEach(decl => walkExpr(decl.init, visit));
  }
  if (input.routes?.length) {
    const route = input.routes[0];
    record("routes", { file: route.span.file, ...lineColumn(input.sources?.[route.span.file], route.span.start), span: route.span });
  }
  if (input.translations && Object.keys(input.translations.namespaces).length) {
    const source = input.translations.sources[0];
    record("translations", source
      ? { file: source.span.file, ...lineColumn(input.sources?.[source.span.file], source.span.start), span: source.span }
      : { file: "", line: 1, column: 1 });
  }
  for (const module of input.css?.modules ?? []) {
    for (const face of module.fontFaces ?? []) {
      record("fontFace", {
        file: module.file,
        ...lineColumn(input.cssSources?.[module.file], face.span.start),
        span: { ...face.span, file: module.file },
      });
    }
    for (const rule of module.rules) {
      if (rule.selectors.some(s => s.pseudoElement === "placeholder")) {
        record("placeholder", {
          file: module.file,
          ...lineColumn(input.cssSources?.[module.file], rule.span.start),
          span: { ...rule.span, file: module.file },
        });
      }
    }
    const declarations = [
      ...module.rules.flatMap(rule => Object.entries(rule.declarations)),
      ...module.keyframes.flatMap(keyframe => keyframe.frames.flatMap(frame => Object.entries(frame.declarations))),
    ];
    for (const [property, value] of declarations) {
      if (!usage.cssProperties.has(property)) {
        usage.cssProperties.set(property, { file: module.file, line: value.position.line, column: value.position.column, span: { ...value.span, file: module.file } });
      }
    }
  }
  return usage;
}

/**
 * На каждую использованную возможность, которую цель объявляет неподдержанной, —
 * диагностика `KTGT0001`; плюс запреты самой цели (`target.check`).
 */
export function checkTarget(target: KilnTarget, source: TargetInput, platform: string = target.platforms[0]): Diagnostic[] {
  // Возможности и проверки цели видят только то, что попадёт в эту сборку.
  const input = targetInput(target, source, platform);
  const usage = collectUsage(input);
  // Сами вызовы `usePlatform()` свёртка убирает: возможность берётся из исходного проекта.
  const platformSite = input.views === source.views ? undefined : collectUsage(source).capabilities.get("usePlatform");
  if (platformSite) usage.capabilities.set("usePlatform", platformSite);
  const out: Diagnostic[] = [];
  const issue = (what: string, site: UsageSite, text: string) => out.push({
    code: "KTGT0001", level: "error", file: site.file, line: site.line, column: site.column,
    message: `${what} is not supported by target ${target.id}: ${text}`,
    ...(site.span ? { span: site.span } : {}),
  });
  for (const [capability, site] of usage.capabilities) {
    const status = target.capabilities[capability];
    if (typeof status !== "string") issue(capability, site, status.unsupported);
  }
  for (const [property, site] of usage.cssProperties) {
    const status = target.cssSupport(property);
    if (typeof status !== "string") issue(property, site, status.unsupported);
  }
  out.push(...strictChecks(input));
  out.push(...target.check(input, out.some(diagnostic => diagnostic.level === "error")));
  return out;
}