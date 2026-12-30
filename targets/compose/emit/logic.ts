import { outputName } from "@plasma-media/kiln-core/ir";
import type { Span } from "@plasma-media/kiln-core/ir";
import type {
  ObjectPart,
  LogicExpr,
  LogicFunctionDecl,
  LogicModule,
  LogicRecordDecl,
  LogicStmt,
  LogicType,
  LogicUnionDecl,
  TypeParam,
} from "@plasma-media/kiln-core/logic";

type MethodCallNode = Extract<LogicExpr, { kind: "methodCall" }>;
import { cloneKey, fieldOrder, recordFields, isPureExpr, offsetToLineCol, type CloneShapes, type JsCallId, type JsMethodId } from "@plasma-media/kiln-core/logic";
import { plainKt } from "./composable-reads.ts";
import type { KotlinSourceMap, KotlinSourceMapEntry } from "./source-map.ts";

const KT_KEYWORDS = new Set([
  "as", "break", "class", "continue", "do", "else", "false", "for", "fun", "if",
  "in", "interface", "is", "null", "object", "package", "return", "super", "this",
  "throw", "true", "try", "typealias", "typeof", "val", "var", "when", "while",
]);

export function ktIdent(name: string): string {
  const mangled =
    name.includes("$") || name.includes("__d")
      ? name.replace(/__d|\$/g, m => (m === "$" ? "__d1" : "__d0"))
      : name;
  // `_`, `__` … в Kotlin зарезервированы и пишутся только в кавычках.
  return KT_KEYWORDS.has(mangled) || /^_+$/.test(mangled) || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(mangled) ? `\`${mangled}\`` : mangled;
}

/**
 * Функции и объекты Kotlin, которые генератор пишет без получателя, и их пакеты. Когда модуль
 * занял такое имя значением, генератор пишет его с пакетом: имя автора не меняется.
 */
export const KT_PRINTED: Readonly<Record<string, string>> = {
  run: "kotlin", error: "kotlin", Pair: "kotlin", Triple: "kotlin", Double: "kotlin", IllegalStateException: "kotlin",
  listOf: "kotlin.collections", mutableListOf: "kotlin.collections", emptyList: "kotlin.collections",
  setOf: "kotlin.collections", linkedMapOf: "kotlin.collections", LinkedHashMap: "kotlin.collections",
  LinkedHashSet: "kotlin.collections", coroutineScope: "kotlinx.coroutines",
  remember: "androidx.compose.runtime", rememberKilnTimers: "app.kiln.runtime",
};

/**
 * Имя значения автора: объявление верхнего уровня, локальное, параметр, импорт. Всё на `kiln` —
 * рантайм Kiln, поэтому такое имя автора получает хвост `__d2`: автору он недоступен, его `__d`
 * пишется `__d0`. Поля и методы объектов идут через `ktIdent` и имени не меняют.
 */
export function ktValueName(name: string): string {
  return /^[kK]iln/.test(name) ? `${name.replace(/__d|\$/g, m => (m === "$" ? "__d1" : "__d0"))}__d2` : ktIdent(name);
}

export function ktUserIdent(name: string, prefix = ""): string {
  if (!prefix) return ktIdent(name);
  const mangled =
    name.includes("$") || name.includes("__d")
      ? name.replace(/__d|\$/g, m => (m === "$" ? "__d1" : "__d0"))
      : name;
  return /^[A-Za-z0-9_]+$/.test(mangled) ? `${prefix}${mangled}` : `\`${prefix}${mangled}\``;
}

/** Whether a Kotlin type string has a function arrow `->` outside `(...)` and `<...>`. */
function hasTopLevelArrow(type: string): boolean {
  let paren = 0;
  let angle = 0;
  for (let i = 0; i < type.length; i++) {
    const ch = type[i];
    if (ch === "-" && type[i + 1] === ">") {
      if (paren === 0 && angle === 0) return true;
      i++;
      continue;
    }
    if (ch === "(") paren++;
    else if (ch === ")") paren = Math.max(0, paren - 1);
    else if (ch === "<") angle++;
    else if (ch === ">") angle = Math.max(0, angle - 1);
  }
  return false;
}

/**
 * Make a Kotlin type nullable without double `?` or redundant parentheses.
 * Decides by `LogicType` when available, otherwise parses top-level `->` and trailing `?`
 * with balanced `(...)` / `<...>` so `(A) -> B?`, `suspend () -> String?`, and `@Composable () -> String?`
 * become `((...) -> ...)?`, while `Map<String, () -> String?>` becomes `Map<String, () -> String?>?`.
 */
export function ktNullableType(kotlinType: string, logicType?: LogicType): string {
  const trimmed = kotlinType.trim();
  if (logicType) {
    switch (logicType.kind) {
      case "nullable":
      case "null":
      case "unknown":
      case "queryKeyPart":
        return trimmed;
      case "function":
        return `(${trimmed})?`;
      default:
        return trimmed.endsWith("?") ? trimmed : `${trimmed}?`;
    }
  }
  if (hasTopLevelArrow(trimmed)) return `(${trimmed})?`;
  return trimmed.endsWith("?") ? trimmed : `${trimmed}?`;
}

/** KILN-41: every type of the program, and every type parameter, is prefixed, so none can shadow Kotlin, Compose or Kiln. */
function ktProgramType(name: string): string {
  return ktUserIdent(name, "T_");
}

export function ktTypeParam(name: string): string {
  return ktProgramType(name);
}

function ktSafeSuffix(name: string): string {
  return name.replace(/[^A-Za-z0-9_]/g, "_");
}

/** Statements which hold other statements of the same function, and the lists they hold. */
function nestedStatements(stmt: LogicStmt): LogicStmt[][] {
  switch (stmt.kind) {
    case "block": return [stmt.statements];
    case "if": return [[stmt.thenBranch], ...(stmt.elseBranch ? [[stmt.elseBranch]] : [])];
    case "try": return [stmt.tryBlock, stmt.catchClause?.body ?? [], stmt.finallyBlock ?? []];
    case "switch": return stmt.cases.map(c => c.statements);
    case "while": case "for": case "forOf": return [[stmt.body]];
    default: return [];
  }
}

const isLoop = (stmt: LogicStmt): boolean => stmt.kind === "while" || stmt.kind === "for" || stmt.kind === "forOf";

/** Whether the statements assign the symbol, in a function inside them too. */
function assigns(node: unknown, symbolId: number): boolean {
  if (!node || typeof node !== "object") return false;
  if (Array.isArray(node)) return node.some(item => assigns(item, symbolId));
  const { kind, target, operand } = node as { kind?: string; target?: LogicExpr; operand?: LogicExpr };
  const written = kind === "assign" ? target : kind === "update" ? operand : undefined;
  if (written?.kind === "ident" && written.symbolId === symbolId) return true;
  return Object.values(node).some(item => assigns(item, symbolId));
}

/**
 * Whether a `break` of this switch is left in a branch: a bare one which no inner loop or switch takes, or
 * one with the name of the switch anywhere inside.
 */
function breaksSwitch(statements: readonly LogicStmt[], label: string | undefined, inner: boolean): boolean {
  return statements.some(stmt => stmt.kind === "break"
    ? (stmt.label === undefined ? !inner : stmt.label === label)
    : nestedStatements(stmt).some(list => breaksSwitch(list, label, inner || isLoop(stmt) || stmt.kind === "switch")));
}

/** A `break` of the switch after which the branch has nothing left to run is what `when` does by itself. */
function withoutTailBreaks(statements: readonly LogicStmt[], label: string | undefined, tail: boolean): LogicStmt[] {
  return statements.flatMap((stmt, index): LogicStmt[] => {
    const last = tail && index === statements.length - 1;
    const one = (item: LogicStmt): LogicStmt => withoutTailBreaks([item], label, last)[0] ??
      { kind: "block", scopeId: -1, statements: [], transparent: true, span: item.span };
    if (!last) return [stmt];
    if (stmt.kind === "break") return stmt.label === undefined || stmt.label === label ? [] : [stmt];
    if (stmt.kind === "block") return [{ ...stmt, statements: withoutTailBreaks(stmt.statements, label, true) }];
    if (stmt.kind === "if") {
      return [{ ...stmt, thenBranch: one(stmt.thenBranch), ...(stmt.elseBranch ? { elseBranch: one(stmt.elseBranch) } : {}) }];
    }
    if (stmt.kind === "try") {
      return [{ ...stmt, tryBlock: withoutTailBreaks(stmt.tryBlock, label, true), ...(stmt.catchClause
        ? { catchClause: { ...stmt.catchClause, body: withoutTailBreaks(stmt.catchClause.body, label, true) } } : {}) }];
    }
    return [stmt];
  });
}

/** A bare `continue` of the loop which holds these statements, written inside a `switch` of theirs. */
function continuesThroughSwitch(statements: readonly LogicStmt[], inSwitch: boolean): boolean {
  return statements.some(stmt => stmt.kind === "continue" ? inSwitch && stmt.label === undefined
    : !isLoop(stmt) && nestedStatements(stmt).some(list => continuesThroughSwitch(list, inSwitch || stmt.kind === "switch")));
}

export function kotlinPackageForModule(file: string, basePackage = "kiln.generated.logic"): string {
  const noExt = outputName(file).replace(/\.(?:[cm]?ts|tsx)$/, "");
  const segments = noExt
    .split("/")
    .filter(Boolean)
    .map(seg => "m_" + seg.replace(/[^A-Za-z0-9_]/g, "_"));
  return `${basePackage}.${segments.join(".")}`;
}

export function kotlinFileNameForModule(file: string): string {
  const base = file.split("/").pop() ?? "Logic";
  const stem = base.replace(/\.(?:[cm]?ts|tsx)$/, "").replace(/[^A-Za-z0-9_]/g, "_");
  const pascal = stem.charAt(0).toUpperCase() + stem.slice(1);
  return `${pascal}Logic.kt`;
}

export interface KotlinEmitResult {
  fileName: string;
  packageName: string;
  code: string;
  sourceMap: KotlinSourceMap;
}

export interface KotlinFragments {
  imports: string[];
  render(writer: {
    line(text: string, span?: Span): void;
    /** How many lines are written; with `edit` and `remove`, for what only the code after a line decides. */
    position(): number;
    /** Whether a line from `from` on names `name`. */
    mentions(name: string, from: number): boolean;
    /** The lines from `from` on. */
    text(from: number): readonly string[];
    /**
     * Remembers what has been written; the function returned takes back everything since, with its
     * source maps and the numbers of its names, to write it in another way.
     */
    mark(): () => void;
    edit(at: number, change: (text: string) => string): void;
    /** Only with authored spans in the text itself (`fragments`): later line numbers move. */
    remove(at: number): void;
    expression(expr: LogicExpr, expected?: LogicType): string;
    type(type: LogicType): string;
    /**
     * Значение-обработчик ровно под Kotlin-тип `(params) -> Unit`. `direct` — выражение стоит
     * прямо в аргументе вызова, где Kotlin сам принимает лямбду без параметров и `::fn`.
     */
    handler(expr: LogicExpr, params: LogicType[], direct?: boolean): string;
    /** Тело `{ signal -> … }` для асинхронного обработчика из условного выражения. */
    asyncBranches(expr: LogicExpr): string;
    statement(stmt: LogicStmt, indent: string): void;
  }): void;
}

/** The classes of records without a declared type (KILN-34): one module of the project. */
export const SHAPES_PACKAGE = "kiln.generated.shapes";
const shapeNames = /\bShape_[A-Za-z0-9_]*_[0-9a-f]{8}\b/g;

/** The module of shapes: the classes which the other modules name, and no more. */
export function emitShapes(modules: readonly LogicModule[], code: Iterable<string>): string | undefined {
  const used = new Set([...code].flatMap(text => text.match(shapeNames) ?? []));
  if (!used.size) return;
  const declarations = new Map(modules.flatMap(mod => mod.foreign?.records ?? []).filter(r => r.shape).map(r => [r.name, r]));
  const classes = [...used].sort().map(name => {
    const shape = declarations.get(name)!;
    if (!shape.fields.length) {
      return `class ${name} {\n    override fun equals(other: Any?): Boolean = other is ${name}\n    override fun hashCode(): Int = 0\n}`;
    }
    // `out`: `{ a: string }` given where `{ a: string | null }` is expected is the same object.
    const params = shape.typeParams.map(p => `out ${p.name}`).join(", ");
    const fields = shape.fields.map((f, i) => `    val ${ktIdent(f.name)}: ${shape.typeParams[i].name},`).join("\n");
    return `data class ${name}<${params}>(\n${fields}\n)`;
  });
  return [`package ${SHAPES_PACKAGE}`, "", classes.join("\n\n"), ""].join("\n");
}

const keyCallback: Extract<LogicType, { kind: "function" }> = {
  kind: "function", typeParams: [], async: false, returnType: { kind: "boolean" },
  params: [{ name: "event", type: { kind: "record", id: "KilnKeyEvent", name: "KilnKeyEvent", typeArgs: [], fields: [] }, optional: false }],
};

export function emitKotlinModule(
  mod: LogicModule,
  options: { basePackage?: string; packageName?: string; fileName?: string; fragments?: KotlinFragments; importPackage?: (file: string) => string; skipImportFiles?: Set<string>; contractsPackage?: string; userIdentPrefix?: string; userImportedNames?: Set<string> } = {},
): KotlinEmitResult {
  const packageName = options.packageName ?? kotlinPackageForModule(mod.file, options.basePackage);
  // KILN-19a/5: кросс-.tsx импорт должен ссылаться на пакет экрана цели (где эмитятся функции),
  // а не на базовый пакет логики. Цель .tsx передаёт свой резолвер пакетов.
  const importPackage = options.importPackage ?? ((file: string) => kotlinPackageForModule(file, options.basePackage));
  const fileName = options.fileName ?? kotlinFileNameForModule(mod.file);
  const userPrefix = options.userIdentPrefix ?? "";
  // A screen resolves the packages of screens only; a `.ts` module is where its own name says.
  const packageOf = (file: string) => file.endsWith(".tsx") ? importPackage(file) : kotlinPackageForModule(file, options.basePackage);
  const ownTypes = new Set([...mod.records, ...mod.unions].map(decl => decl.id));
  const foreignTypes = new Map((mod.foreign?.types ?? []).map(type => [type.id, type.file]));
  // Simple names which two declarations would share in this file: such a foreign type is written with its package.
  const takenNames = new Set([...mod.records, ...mod.unions, ...mod.functions.flatMap(fn => fn.typeParams),
    ...[...mod.records, ...mod.unions].flatMap(decl => decl.typeParams)].map(decl => decl.name));
  for (const type of mod.foreign?.types ?? []) {
    const others = mod.foreign!.types.filter(other => other.name === type.name && packageOf(other.file) !== packageOf(type.file));
    if (others.length) takenNames.add(type.name);
  }
  const typeImports = new Set<string>();
  /**
   * The Kotlin name of a record or a union, wherever it is written. Which module declares it decides:
   * this one, another module of the program (imported, or written with its package when two types share
   * the name), or none, which is a type of Kiln or the class of a shape.
   */
  function typeName(id: string, name: string): string {
    if (ownTypes.has(id)) return ktProgramType(name);
    const file = foreignTypes.get(id);
    if (file === undefined) return ktIdent(name);
    const pkg = packageOf(file);
    if (pkg === packageName) return ktProgramType(name);
    if (takenNames.has(name)) return `${pkg}.${ktProgramType(name)}`;
    typeImports.add(`import ${pkg}.${ktProgramType(name)}`);
    return ktProgramType(name);
  }
  const uId = (name: string): string =>
    name.startsWith("__kiln_") ? ktIdent(name) : userPrefix ? ktUserIdent(name, userPrefix) : ktValueName(name);
  const knownUserNames = userPrefix
    ? new Set<string>([
        ...mod.functions.map(f => f.name),
        ...mod.vars.map(v => v.name),
        ...mod.imports.flatMap(imp => imp.names.map(n => n.local)),
        ...(options.userImportedNames ?? []),
      ])
    : new Set<string>();

  // Экран свои имена пишет с приставкой и ничего не заслоняет.
  const bound = new Set(userPrefix ? [] : [...mod.symbols.map(symbol => symbol.name), ...mod.functions.map(f => f.name),
    ...mod.vars.map(v => v.name), ...mod.imports.flatMap(imp => imp.names.map(n => n.local)),
    ...mod.exports.flatMap(exp => exp.names.map(n => n.exported))]);
  /** Свой вызов функции или объекта Kotlin: с пакетом, когда имя занял модуль. */
  const std = (name: string): string => bound.has(name) ? `${KT_PRINTED[name]}.${name}` : name;

  const lines: string[] = [];
  const mappings: KotlinSourceMapEntry[] = [];
  let tempCounter = 0;

  const recordById = new Map<string, LogicRecordDecl>([...(mod.foreign?.records ?? []), ...mod.records].map(r => [r.id, r]));
  /** KILN-32: печатается хук со своими таймерами — они принадлежат вызвавшему компоненту. */
  let ownTimers = false;
  /** KILN-32: `let` установки, живущие в `KilnRef`. */
  const refSymbols = new Set<number>();
  const unionById = new Map<string, LogicUnionDecl>([...(mod.foreign?.unions ?? []), ...mod.unions].map(u => [u.id, u]));
  const capturedSymbols = new Set<number>();

  function emitKtJsonDecoder(t: LogicType, vExpr: string, pathExpr: string): string {
    switch (t.kind) {
      case "string":
        return `kilnJsonExpectString(${vExpr}, ${pathExpr})`;
      case "number":
        return `kilnJsonExpectNumber(${vExpr}, ${pathExpr})`;
      case "int":
        return `kilnJsonExpectInt(${vExpr}, ${pathExpr})`;
      case "boolean":
        return `kilnJsonExpectBoolean(${vExpr}, ${pathExpr})`;
      case "null":
        return `if (${vExpr} is KilnJsonNull) null else throw KilnJsonValidationException("expected_null:" + ${pathExpr})`;
      case "literal":
        if (typeof t.value === "string") return `kilnJsonExpectLiteralStr(${vExpr}, ${escapeString(t.value)}, ${pathExpr})`;
        if (typeof t.value === "number") return `kilnJsonExpectLiteralNum(${vExpr}, ${formatDoubleLiteral(t.value)}, ${pathExpr})`;
        return `kilnJsonExpectLiteralBool(${vExpr}, ${t.value ? "true" : "false"}, ${pathExpr})`;
      case "literalUnion": {
        const tmp = `__jlu_${++tempCounter}`;
        if (t.base === "string") {
          const allowed = t.values.map(v => escapeString(String(v))).join(", ");
          return `${std("run")} { val ${tmp} = kilnJsonExpectString(${vExpr}, ${pathExpr}); if (${tmp} !in ${std("setOf")}(${allowed})) throw KilnJsonValidationException("expected_literal:" + ${pathExpr}); ${tmp} }`;
        }
        if (t.base === "number") {
          const allowed = t.values.map(v => formatDoubleLiteral(Number(v))).join(", ");
          return `${std("run")} { val ${tmp} = kilnJsonExpectNumber(${vExpr}, ${pathExpr}); if (${tmp} !in ${std("setOf")}(${allowed})) throw KilnJsonValidationException("expected_literal:" + ${pathExpr}); ${tmp} }`;
        }
        return `kilnJsonExpectBoolean(${vExpr}, ${pathExpr})`;
      }
      case "nullable": {
        const tmp = `__jn_${++tempCounter}`;
        return `${std("run")} { val ${tmp} = ${vExpr}; if (${tmp} is KilnJsonNull) null else ${emitKtJsonDecoder(t.inner, tmp, pathExpr)} }`;
      }
      case "array": {
        const elVar = `__je_${++tempCounter}`;
        const pVar = `__jp_${++tempCounter}`;
        return `kilnJsonExpectArray(${vExpr}, ${pathExpr}) { ${elVar}, ${pVar} -> ${emitKtJsonDecoder(t.element, elVar, pVar)} }`;
      }
      case "dict": {
        const elVar = `__jd_${++tempCounter}`;
        const pVar = `__jp_${++tempCounter}`;
        return `kilnJsonExpectDict(${vExpr}, ${pathExpr}) { ${elVar}, ${pVar} -> ${emitKtJsonDecoder(t.value, elVar, pVar)} }`;
      }
      case "record": {
        const fields = recordFields(t, recordById.get(t.id));
        const objVar = `__jo_${++tempCounter}`;
        const args = fields.map(f => {
          const fPath = `(${pathExpr} + ${escapeString("." + f.name)})`;
          if (f.optional) {
            const fTmp = `__jf_${++tempCounter}`;
            const innerTy = f.type.kind === "nullable" ? f.type.inner : f.type;
            return `${ktIdent(f.name)} = ${std("run")} { val ${fTmp} = ${objVar}[${escapeString(f.name)}]; if (${fTmp} == null || ${fTmp} is KilnJsonNull) null else ${emitKtJsonDecoder(innerTy, fTmp, fPath)} }`;
          }
          const rawField = `kilnJsonExpectField(${objVar}, ${escapeString(f.name)}, ${fPath})`;
          return `${ktIdent(f.name)} = ${emitKtJsonDecoder(f.type, rawField, fPath)}`;
        });
        return `${std("run")} { val ${objVar} = kilnJsonExpectObject(${vExpr}, ${pathExpr}); ${typeName(t.id, t.name)}(${args.join(", ")}) }`;
      }
      case "union": {
        const u = unionById.get(t.id);
        if (!u) return `throw KilnJsonValidationException("unknown_variant:" + ${pathExpr})`;
        const objVar = `__ju_${++tempCounter}`;
        const tagVar = `__jt_${++tempCounter}`;
        const discPath = `(${pathExpr} + ${escapeString("." + u.discriminant)})`;
        const firstTag = u.variants[0]?.tagValue;
        const tagExtract =
          typeof firstTag === "string"
            ? `kilnJsonExpectString(kilnJsonExpectField(${objVar}, ${escapeString(u.discriminant)}, ${discPath}), ${discPath})`
            : typeof firstTag === "number"
              ? `kilnJsonExpectNumber(kilnJsonExpectField(${objVar}, ${escapeString(u.discriminant)}, ${discPath}), ${discPath})`
              : `kilnJsonExpectBoolean(kilnJsonExpectField(${objVar}, ${escapeString(u.discriminant)}, ${discPath}), ${discPath})`;
        const branches = u.variants.map(v => {
          const vLit =
            typeof v.tagValue === "string"
              ? escapeString(v.tagValue)
              : typeof v.tagValue === "number"
                ? formatDoubleLiteral(v.tagValue)
                : v.tagValue ? "true" : "false";
          const rec = recordById.get(v.recordId);
          const recTy: LogicType = { kind: "record", id: v.recordId, name: v.recordName, typeArgs: t.typeArgs, fields: rec?.fields ?? [] };
          return `${vLit} -> ${emitKtJsonDecoder(recTy, vExpr, pathExpr)}`;
        });
        return `${std("run")} { val ${objVar} = kilnJsonExpectObject(${vExpr}, ${pathExpr}); val ${tagVar} = ${tagExtract}; when (${tagVar}) { ${branches.join("; ")}; else -> throw KilnJsonValidationException("unknown_variant:" + ${discPath}) } }`;
      }
      default:
        return `throw KilnJsonValidationException("unsupported_type:" + ${pathExpr})`;
    }
  }

  function emitKtJsonEncoder(t: LogicType, vExpr: string): string {
    switch (t.kind) {
      case "string":
      case "number":
      case "int":
      case "boolean":
      case "null":
      case "literal":
      case "literalUnion":
        return `kilnJsonEncodePrimitive(${vExpr})`;
      case "nullable": {
        const tmp = `__jen_${++tempCounter}`;
        return `${std("run")} { val ${tmp} = ${vExpr}; if (${tmp} == null) "null" else ${emitKtJsonEncoder(t.inner, tmp)} }`;
      }
      case "array": {
        const elVar = `__jea_${++tempCounter}`;
        return `("[" + (${vExpr}).joinToString(",") { ${elVar} -> ${emitKtJsonEncoder(t.element, elVar)} } + "]")`;
      }
      case "dict": {
        const kvVar = `__jed_${++tempCounter}`;
        return `("{" + (${vExpr}).entries.joinToString(",") { ${kvVar} -> kilnJsonQuoteString(${kvVar}.key) + ":" + ${emitKtJsonEncoder(t.value, `${kvVar}.value`)} } + "}")`;
      }
      case "tuple": {
        const tmp = `__jep_${++tempCounter}`;
        const slots = t.elements.map((el, i) => emitKtJsonEncoder(el, `${tmp}.${["first", "second", "third"][i]}`));
        return `${std("run")} { val ${tmp} = ${vExpr}; "[" + ${std("listOf")}(${slots.join(", ")}).joinToString(",") + "]" }`;
      }
      case "record": {
        const order = fieldOrder(t, recordById.get(t.id));
        const fieldMap = new Map(recordFields(t, recordById.get(t.id)).map(f => [f.name, f]));
        const tmp = `__jer_${++tempCounter}`;
        const parts = order.map(name => {
          const f = fieldMap.get(name)!;
          return `${escapeString(`"${name}":`)} + ${emitKtJsonEncoder(f.type, `${tmp}.${ktIdent(name)}`)}`;
        });
        return `${std("run")} { val ${tmp} = ${vExpr}; "{" + ${std("listOf")}(${parts.join(", ")}).joinToString(",") + "}" }`;
      }
      case "union": {
        const u = unionById.get(t.id);
        if (!u) return `"null"`;
        const tmp = `__jeu_${++tempCounter}`;
        const branches = u.variants.map(v => {
          const rec = recordById.get(v.recordId);
          const recTy: LogicType = { kind: "record", id: v.recordId, name: v.recordName, typeArgs: t.typeArgs, fields: rec?.fields ?? [] };
          return `is ${typeName(v.recordId, v.recordName)} -> ${emitKtJsonEncoder(recTy, tmp)}`;
        });
        return `${std("run")} { val ${tmp} = ${vExpr}; when (${tmp}) { ${branches.join("; ")} } }`;
      }
      default:
        return `kilnJsonEncodePrimitive(${vExpr})`;
    }
  }
  /** `structuredClone`: выражение по типу; функция на тип — только для рекурсивных записей и объединений. */
  function emitKtClone(shapes: CloneShapes, root: LogicType, vExpr: string): string {
    const children = (t: LogicType): LogicType[] => {
      switch (t.kind) {
        case "nullable": return [t.inner];
        case "array": case "set": return [t.element];
        case "tuple": return t.elements;
        case "dict": return [t.value];
        case "map": return [t.key, t.value];
        case "record": return shapes.records[cloneKey(t)].fields.map(f => f.type);
        case "union": return shapes.unions[cloneKey(t)].variants;
        default: return [];
      }
    };
    const recursive = new Map<string, { type: LogicType; name: string }>();
    const stack = new Set<string>();
    const seen = new Set<string>();
    const scan = (t: LogicType): void => {
      const key = t.kind === "record" || t.kind === "union" ? cloneKey(t) : undefined;
      if (key !== undefined) {
        if (stack.has(key)) {
          if (!recursive.has(key)) recursive.set(key, { type: t, name: `__clone_${++tempCounter}` });
          return;
        }
        if (seen.has(key)) return;
        stack.add(key);
      }
      children(t).forEach(scan);
      if (key !== undefined) { stack.delete(key); seen.add(key); }
    };
    scan(root);

    const copy = (t: LogicType, v: string): string => {
      const found = t.kind === "record" || t.kind === "union" ? recursive.get(cloneKey(t)) : undefined;
      return found ? `${found.name}(${v})` : body(t, v);
    };
    const body = (t: LogicType, v: string): string => {
      const x = `__c_${++tempCounter}`;
      switch (t.kind) {
        case "nullable": return `${v}?.let { ${x} -> ${copy(t.inner, x)} }`;
        case "array": return `${v}.map { ${x} -> ${copy(t.element, x)} }.toMutableList()`;
        case "set": return `${v}.mapTo(${std("LinkedHashSet")}()) { ${x} -> ${copy(t.element, x)} }`;
        case "dict": return `${v}.entries.associateTo(${std("LinkedHashMap")}()) { ${x} -> ${x}.key to ${copy(t.value, `${x}.value`)} }`;
        case "map": return `${v}.entries.associateTo(${std("LinkedHashMap")}()) { ${x} -> ${copy(t.key, `${x}.key`)} to ${copy(t.value, `${x}.value`)} }`;
        case "tuple": {
          if (t.elements.length === 2) return `${v}.let { ${x} -> ${std("Pair")}(${copy(t.elements[0], `${x}.first`)}, ${copy(t.elements[1], `${x}.second`)}) }`;
          if (t.elements.length === 3) return `${v}.let { ${x} -> ${std("Triple")}(${copy(t.elements[0], `${x}.first`)}, ${copy(t.elements[1], `${x}.second`)}, ${copy(t.elements[2], `${x}.third`)}) }`;
          return `${v}.let { ${x} -> ${std("mutableListOf")}<Any?>(${t.elements.map((el, i) => copy(el, `(${x}[${i}] as ${emitType(el)})`)).join(", ")}) }`;
        }
        case "record": {
          const fields = shapes.records[cloneKey(t)].fields;
          if (fields.length === 0) return v;
          return `${v}.let { ${x} -> ${x}.copy(${fields.map(f => `${ktIdent(f.name)} = ${copy(f.type, `${x}.${ktIdent(f.name)}`)}`).join(", ")}) }`;
        }
        case "union": {
          const branches = shapes.unions[cloneKey(t)].variants.map(variant => {
            const rv = variant as Extract<LogicType, { kind: "record" }>;
            return `is ${typeName(rv.id, rv.name)} -> ${copy(variant, x)}`;
          });
          return `when (val ${x} = ${v}) { ${branches.join("; ")} }`;
        }
        default: return v;
      }
    };
    if (recursive.size === 0) return copy(root, vExpr);
    const declared = [...recursive.values()].map(f => `lateinit var ${f.name}: (${emitType(f.type)}) -> ${emitType(f.type)}`);
    const defined = [...recursive.values()].map(f => `${f.name} = { __v -> ${body(f.type, "__v")} }`);
    return `${std("run")} { ${[...declared, ...defined, copy(root, vExpr)].join("; ")} }`;
  }

  /** Последовательная запись в словарь: повторный ключ остаётся на месте, как в JS. */
  function emitDictParts(valueType: string, parts: ObjectPart[], ctx: EmitCtx): string {
    const out = `__dict${++tempCounter}`;
    const steps = parts.map(p => {
      // Kotlin evaluates the index before the value, as JavaScript does.
      if (p.kind === "entry") return `${out}[${emitExpr(p.key, { ...ctx, directAwait: false })}] = ${emitExpr(p.value, { ...ctx, directAwait: false })}`;
      const value = emitExpr(p.value, { ...ctx, directAwait: false });
      if (p.kind === "field") return `${out}[${escapeString(p.name)}] = ${value}`;
      return p.value.type.kind === "nullable" ? `${value}?.let { ${out}.putAll(it) }` : `${out}.putAll(${value})`;
    });
    return `${std("run")} { val ${out} = ${std("LinkedHashMap")}<String, ${valueType}>(); ${steps.join("; ")}; ${out} }`;
  }

  /**
   * The record a literal builds. The class of a shape has no defaults, so a literal writes every
   * field, and its declaration here carries the types of this use.
   */
  function builtOf(type: LogicType, id: string): LogicRecordDecl | undefined {
    const decl = recordById.get(id);
    const used = unwrap(type);
    if (!decl?.shape || used.kind !== "record") return decl;
    const order = fieldOrder(used, decl);
    return { ...decl, fields: used.fields.map(f => ({ ...f, optional: false })), declFieldOrder: order };
  }

  /** Запись из нескольких источников: каждая часть — в переменную по порядку, поле берёт последний источник. */
  function emitRecordParts(e: Extract<LogicExpr, { kind: "objectLiteral" }>, ctx: EmitCtx): string {
    const rec = builtOf(e.type, e.recordId);
    const temps = e.parts.map(part => {
      const name = `__part${++tempCounter}`;
      const rendered = emitExpr(part.value, { ...ctx, directAwait: false });
      const value = part.kind === "field"
        ? coerce(part.value, rec?.fields.find(f => f.name === part.name)?.type, rendered, ctx)
        : rendered;
      return { part, name, declaration: `val ${name} = ${value}` };
    });
    const args: string[] = [];
    for (const field of rec?.fields ?? []) {
      let current: string | undefined;
      for (const { part, name } of temps) {
        if (part.kind === "field") {
          if (part.name === field.name) current = name;
          continue;
        }
        const nullable = part.value.type.kind === "nullable";
        const source = part.value.type.kind === "nullable" ? part.value.type.inner : part.value.type;
        if (source.kind !== "record") continue;
        const own = recordFields(source, recordById.get(source.id)).find(f => f.name === field.name);
        if (!own) continue;
        const read = widened(`${name}${nullable ? "?." : "."}${ktIdent(field.name)}`, own.type, field.type);
        current = current !== undefined && (nullable || own.optional) ? `(${read} ?: ${current})` : read;
      }
      if (current !== undefined) args.push(`${ktIdent(field.name)} = ${current}`);
      else if (rec?.discriminantField !== field.name) args.push(`${ktIdent(field.name)} = null`);
    }
    return `${std("run")} { ${temps.map(t => t.declaration).join("; ")}; ${typeName(rec?.id ?? e.recordId, rec?.name ?? e.recordName)}(${args.join(", ")}) }`;
  }

  /** A field read out of a spread source: an empty `[]` there is `never[]`, the same list as `T[]`. */
  function widened(read: string, own: LogicType | undefined, wanted: LogicType): string {
    if (!own || own.kind !== "array" || own.element.kind !== "never") return read;
    const list = unwrap(wanted);
    return list.kind === "array" && list.element.kind !== "never" ? `(${read} as ${emitType(wanted)})` : read;
  }

  for (const sc of mod.scopes) {
    for (const symId of sc.captures) capturedSymbols.add(symId);
  }

  const authoredSpans: Span[] = [];

  function marked(text: string, span: Span): string {
    const index = authoredSpans.push(span) - 1;
    return `\u0001+${index}\u0002${text}\u0001-${index}\u0002`;
  }

  function pushLine(text: string, span?: { file: string; start: number; end?: number }): void {
    if (options.fragments && span?.end !== undefined) {
      const start = text.search(/\S/);
      if (start >= 0) text = text.slice(0, start) + marked(text.slice(start), { ...span, end: span.end });
    } else if (span) {
      const { line, column } = offsetToLineCol(mod.lineStarts, span.start);
      mappings.push({ kotlinLine: lines.length + 1, sourceFile: span.file, sourceLine: line, sourceColumn: column });
    }
    lines.push(text);
  }

  function finishCode(): string {
    const code = lines.join("\n") + "\n";
    if (!options.fragments) return code;
    let row = 1;
    let col = 1;
    let cursor = 0;
    const open = new Map<number, { line: number; column: number }>();
    return code.replace(/\u0001([+-])(\d+)\u0002/g, (token, side: string, id: string, offset: number) => {
      const segment = code.slice(cursor, offset).split("\n");
      row += segment.length - 1;
      col = (segment.length > 1 ? 1 : col) + segment.at(-1)!.length;
      cursor = offset + token.length;
      const index = Number(id);
      if (side === "+") open.set(index, { line: row, column: col });
      else {
        const start = open.get(index)!;
        open.delete(index);
        const source = authoredSpans[index];
        const { line, column } = offsetToLineCol(mod.lineStarts, source.start);
        mappings.push({ kotlinLine: start.line, kotlinColumn: start.column, kotlinEndLine: row, kotlinEndColumn: col,
          sourceFile: source.file, sourceLine: line, sourceColumn: column, sourceEnd: source.end });
      }
      return "";
    });
  }

  function emitType(t: LogicType, inPromise = false): string {
    switch (t.kind) {
      case "number":
        return "Double";
      case "int":
        return "Int";
      case "string":
        return "String";
      case "boolean":
        return "Boolean";
      case "void":
        return "Unit";
      case "never":
        return "Nothing";
      case "null":
        return "Any?";
      case "queryKeyPart":
      case "unknown":
        return "Any?";
      case "error":
        return "KilnError";
      case "abortSignal":
        return "KilnAbortSignal";
      case "abortController":
        return "KilnAbortController";
      case "literal":
        if (typeof t.value === "string") return "String";
        if (typeof t.value === "number") return "Double";
        return "Boolean";
      case "literalUnion":
        if (t.base === "string") return "String";
        if (t.base === "number") return "Double";
        return "Boolean";
      case "nullable":
        return ktNullableType(emitType(t.inner), t.inner);
      case "array":
        return `MutableList<${emitType(t.element)}>`;
      case "tuple":
        if (t.elements.length === 2) return `${std("Pair")}<${emitType(t.elements[0])}, ${emitType(t.elements[1])}>`;
        if (t.elements.length === 3) return `${std("Triple")}<${emitType(t.elements[0])}, ${emitType(t.elements[1])}, ${emitType(t.elements[2])}>`;
        return `MutableList<Any?>`;
      case "dict":
        return `${std("LinkedHashMap")}<String, ${emitType(t.value)}>`;
      case "map":
        return `${std("LinkedHashMap")}<${emitType(t.key)}, ${emitType(t.value)}>`;
      case "set":
        return `${std("LinkedHashSet")}<${emitType(t.element)}>`;
      case "settledResult":
        return `KilnSettledResult<${emitType(t.value)}>`;
      case "jsonResult":
        return `KilnJsonResult<${emitType(t.value)}>`;
      case "promise":
        return inPromise ? emitType(t.value) : `kotlinx.coroutines.Deferred<${emitType(t.value)}>`;
      case "typeParam":
        return ktTypeParam(t.name);
      case "record":
        return t.typeArgs.length > 0
          // A shape class is covariant: `Nothing?` of a `null` field fits whatever the other place holds there.
          ? `${typeName(t.id, t.name)}<${t.typeArgs.map(a => a.kind === "null" && t.id.startsWith("Shape_") && !ownTypes.has(t.id) && !foreignTypes.has(t.id) ? "Nothing?" : emitType(a)).join(", ")}>`
          : typeName(t.id, t.name);
      case "union":
        return t.typeArgs.length > 0
          ? `${typeName(t.id, t.name)}<${t.typeArgs.map(a => emitType(a)).join(", ")}>`
          : typeName(t.id, t.name);
      case "function": {
        const params = t.params.map(p => emitType(p.type)).join(", ");
        const ret = emitType(t.returnType);
        return `${t.async ? "suspend " : ""}(${params}) -> ${ret}`;
      }
    }
  }

  function emitTypeParams(tps: TypeParam[]): string {
    if (!tps.length) return "";
    return (
      "<" +
      tps
        .map(tp => (tp.constraint ? `${ktTypeParam(tp.name)} : ${emitType(tp.constraint)}` : ktTypeParam(tp.name)))
        .join(", ") +
      ">"
    );
  }

  function escapeString(s: string): string {
    let out = '"';
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === "\\") out += "\\\\";
      else if (ch === '"') out += '\\"';
      else if (ch === "$") out += "\\$";
      else if (ch === "\n") out += "\\n";
      else if (ch === "\r") out += "\\r";
      else if (ch === "\t") out += "\\t";
      else if (options.fragments && (ch === "\u0001" || ch === "\u0002")) out += ch === "\u0001" ? "\\u0001" : "\\u0002";
      // Одиночный суррогат не переживает запись файла в UTF-8; пара остаётся как есть.
      else if (ch >= "\ud800" && ch <= "\udfff") {
        const pair = s.codePointAt(i)!;
        if (pair > 0xffff) { out += ch + s[++i]; } else out += "\\u" + ch.charCodeAt(0).toString(16);
      }
      else out += ch;
    }
    return out + '"';
  }

  function formatDoubleLiteral(v: number): string {
    if (Number.isNaN(v)) return `${std("Double")}.NaN`;
    if (v === Number.POSITIVE_INFINITY) return `${std("Double")}.POSITIVE_INFINITY`;
    if (v === Number.NEGATIVE_INFINITY) return `${std("Double")}.NEGATIVE_INFINITY`;
    if (Object.is(v, -0)) return "(-0.0)";
    const s = String(v);
    if (!s.includes(".") && !s.includes("e") && !s.includes("E")) return `${s}.0`;
    return s;
  }

  function hasDeferredPromise(stmts: LogicStmt[]): boolean {
    let found = false;
    function walkExpr(e: LogicExpr, insideAwait: boolean): void {
      if (found) return;
      if (e.kind === "await") {
        // Direct await on a call does not need Deferred
        if (e.expr.kind === "call") {
          walkExpr(e.expr.callee, false);
          e.expr.args.forEach(a => walkExpr(a, false));
          return;
        }
        walkExpr(e.expr, true);
        return;
      }
      if (!insideAwait && e.kind === "call" && e.type.kind === "promise") {
        found = true;
        return;
      }
      switch (e.kind) {
        case "binary":
        case "logical":
        case "nullish":
        case "assign":
          walkExpr("left" in e ? e.left : e.target, false);
          walkExpr("right" in e ? e.right : e.value, false);
          break;
        case "unary":
        case "update":
          walkExpr(e.operand, false);
          break;
        case "conditional":
          walkExpr(e.condition, false);
          walkExpr(e.whenTrue, false);
          walkExpr(e.whenFalse, false);
          break;
        case "call":
          walkExpr(e.callee, false);
          e.args.forEach(a => walkExpr(a, false));
          break;
        case "methodCall":
          walkExpr(e.object, false);
          e.args.forEach(a => walkExpr(a, false));
          break;
        case "member":
          walkExpr(e.object, false);
          break;
        case "index":
          walkExpr(e.object, false);
          walkExpr(e.index, false);
          break;
        case "objectLiteral":
          e.parts.forEach(p => { if (p.kind === "entry") walkExpr(p.key, false); walkExpr(p.value, false); });
          break;
        case "arrayLiteral":
          e.elements.forEach(el => walkExpr(el.value, false));
          break;
        case "tupleLiteral":
          e.elements.forEach(el => walkExpr(el, false));
          break;
        case "spread":
          walkExpr(e.expr, false);
          break;
        case "template":
          e.expressions.forEach(ex => walkExpr(ex, false));
          break;
        case "newError":
          walkExpr(e.message, false);
          break;
        default:
          break;
      }
    }
    function walkStmt(s: LogicStmt): void {
      if (found) return;
      switch (s.kind) {
        case "block":
          s.statements.forEach(walkStmt);
          break;
        case "varDecl":
          walkExpr(s.init, false);
          break;
        case "expr":
          walkExpr(s.expr, false);
          break;
        case "return":
          if (s.value) walkExpr(s.value, false);
          break;
        case "if":
          walkExpr(s.condition, false);
          walkStmt(s.thenBranch);
          if (s.elseBranch) walkStmt(s.elseBranch);
          break;
        case "switch":
          walkExpr(s.discriminant, false);
          s.cases.forEach(c => c.statements.forEach(walkStmt));
          break;
        case "while":
          walkExpr(s.condition, false);
          walkStmt(s.body);
          break;
        case "for":
          if (s.init) walkStmt(s.init);
          if (s.condition) walkExpr(s.condition, false);
          s.update?.forEach(item => walkExpr(item, false));
          walkStmt(s.body);
          break;
        case "forOf":
          walkExpr(s.iterable, false);
          walkStmt(s.body);
          break;
        case "try":
          s.tryBlock.forEach(walkStmt);
          s.catchClause?.body.forEach(walkStmt);
          s.finallyBlock?.forEach(walkStmt);
          break;
        case "throw":
          walkExpr(s.value, false);
          break;
        default:
          break;
      }
    }
    stmts.forEach(walkStmt);
    return found;
  }

  interface EmitCtx {
    renames: ReadonlyMap<number, string>;
    inCoroutineScope: boolean;
    /** Код внутри async-функции: вызов без `await` живёт у её владельца, иначе — сам по себе. */
    suspending?: boolean;
    directAwait?: boolean;
    returnLabel?: string;
    /** KILN-35: куда уходит `break` без метки из середины `switch`; имя цикла и признак, что `continue` его требует. */
    switchExit?: string;
    loopLabel?: string;
    inSwitchLoop?: boolean;
    expectedReturnType?: LogicType;
    /** KILN-15-R1: аргумент-лямбда с ожидаемым `Any?` (createEffect apply). */
    expectAnyReturn?: boolean;
    /** Метка лямбды, где голый `return` обязан вернуться как `null` (см. `expectAnyReturn`). */
    applyLabel?: string;
  }

  /**
   * KILN-19a: таблица вывода методов встроенных приёмников.
   * Record<JsMethodId, …> — добавление имени в каталог уронит typecheck,
   * пока цель не опишет вывод. Тело — механический перенос прежнего
   * переключателя по receiverKind+method; вывод побайтово тот же.
   */
  type MethodEmit = (e: MethodCallNode, obj: string, dot: string, args: string[], ctx: EmitCtx) => string;
  /** Значение типа Int там, где помощник рантайма ждёт Double. */
  const asNumber = (expr: LogicExpr, rendered: string): string =>
    unwrap(expr.type).kind === "int" ? `kilnIntToNumber(${rendered})` : rendered;
  const numberArgs = (e: MethodCallNode, args: string[]): string[] => args.map((a, i) => asNumber(e.args[i], a));
  const JS_METHOD_TABLE: Record<JsMethodId, MethodEmit> = {
    "Number.toFixed": (e, obj, dot, args) => `kilnToFixed(${[asNumber(e.object, obj), ...numberArgs(e, args)].join(", ")})`,
    "Number.toString": (e, obj) => `kilnToString(${obj})`,
    "Array.map": (e, obj, dot, args, ctx) => emitElementMethod(e, obj, dot, args, ctx, "map"),
    "Array.filter": (e, obj, dot, args, ctx) => emitElementMethod(e, obj, dot, args, ctx, "filter"),
    "Array.flatMap": (e, obj, dot, args, ctx) => emitElementMethod(e, obj, dot, args, ctx, "flatMap"),
    "Array.reduce": (e, obj, dot, args, ctx) => {
      const fn = e.args[0];
      const elem = elementType(e);
      // У `a?.reduce()` тип вызова nullable, а аккумулятор — нет.
      const result = e.optional ? unwrap(e.type) : e.type;
      const initial = coerce(e.args[1], result, args[1], ctx);
      const indexed = fnArity(fn) >= 3;
      if (fn.kind === "arrowFn" && isFullArrow(fn, indexed ? [result, elem, NUMBER] : [result, elem])) {
        if (!indexed) return `${obj}${dot}fold(${initial}, ${args[0]})`;
        const [p0, p1, p2] = fn.params.map(p => uId(p.name));
        const body = emitArrowBodyInline(fn, ctx);
        return `${obj}${dot}foldIndexed(${initial}) { __idx, ${p0}, ${p1} -> val ${p2} = __idx.toDouble(); ${body} }`;
      }
      const params = [`__acc: ${emitType(result)}`, `__el: ${emitType(elem)}`];
      const passed: CallbackArg[] = [{ code: "__acc", type: result }, { code: "__el", type: elem }];
      if (indexed) {
        params.unshift("__idx: Int");
        passed.push(INDEX_ARG);
      }
      return withCallback(obj, dot, callbackLambda(fn, params, passed, ctx, { returns: result }),
        (receiver, lambda) => `${receiver}${indexed ? "foldIndexed" : "fold"}(${initial}, ${lambda})`);
    },
    "Array.find": (e, obj, dot, args, ctx) => emitVisit(e, obj, dot, args, ctx, "firstOrNull", "kilnArrayFind"),
    "Array.findLast": (e, obj, dot, args, ctx) => emitVisit(e, obj, dot, args, ctx, "lastOrNull", "kilnArrayFindLast"),
    "Array.findIndex": (e, obj, dot, args, ctx) => emitVisit(e, obj, dot, args, ctx, "indexOfFirst", "kilnArrayFindIndex") + ".toDouble()",
    "Array.findLastIndex": (e, obj, dot, args, ctx) => emitVisit(e, obj, dot, args, ctx, "indexOfLast", "kilnArrayFindLastIndex") + ".toDouble()",
    "Array.at": (e, obj, dot, args) => `kilnArrayAt(${obj}, ${args[0]})`,
    "Array.sort": (e, obj, dot, args, ctx) => `kilnArraySort(${obj}, ${comparator(e, args, ctx)})`,
    "Array.toSorted": (e, obj, dot, args, ctx) => `kilnArrayToSorted(${obj}, ${comparator(e, args, ctx)})`,
    "Array.toReversed": (e, obj, dot) => `${obj}${dot}asReversed()${dot}toMutableList()`,
    "Array.some": (e, obj, dot, args, ctx) => emitVisit(e, obj, dot, args, ctx, "any", "kilnArraySome"),
    "Array.every": (e, obj, dot, args, ctx) => emitVisit(e, obj, dot, args, ctx, "all", "kilnArrayEvery"),
    "Array.includes": (e, obj, dot, args) => `kilnArrayIncludes(${obj}, ${args.join(", ")})`,
    "Array.indexOf": (e, obj, dot, args) => `kilnArrayIndexOf(${obj}, ${args.join(", ")})`,
    "Array.lastIndexOf": (e, obj, dot, args) => `kilnArrayLastIndexOf(${obj}, ${args.join(", ")})`,
    "Array.push": (e, obj, dot, args, ctx) => {
      // KILN-19a/4: ноль и больше аргументов, spread в любом месте; аргументы
      // вычисляются до записи (b.push(...b) не зациклится), возврат — новая длина.
      if (e.args.length === 0) return `${std("run")} { ${obj}.size.toDouble() }`;
      if (e.args.length === 1 && e.args[0].kind !== "spread" && isPureExpr(e.object) && isPureExpr(e.args[0])) {
        return `${std("run")} { ${obj}.add(${args[0]}); ${obj}.size.toDouble() }`;
      }
      const pre: string[] = [];
      const writes: string[] = [];
      // Приёмник — один раз и раньше аргументов; простое имя читать дважды безвредно.
      let target = obj;
      if (!isPureExpr(e.object) || !e.args.every(isPureExpr)) {
        target = `__recv${++tempCounter}`;
        pre.push(`val ${target} = ${obj}`);
      }
      for (let i = 0; i < e.args.length; i++) {
        const a = e.args[i];
        const t = `__push${++tempCounter}`;
        if (a.kind === "spread") {
          pre.push(`val ${t} = ${emitExpr(a.expr, { ...ctx, directAwait: false })}.toMutableList()`);
          writes.push(`${target}.addAll(${t})`);
        } else {
          pre.push(`val ${t} = ${args[i]}`);
          writes.push(`${target}.add(${t})`);
        }
      }
      return `${std("run")} { ${[...pre, ...writes, `${target}.size.toDouble()`].join("; ")} }`;
    },
    "Array.pop": (e, obj, dot) => `${obj}${dot}removeLastOrNull()`,
    "Array.shift": (e, obj, dot) => `${obj}${dot}removeFirstOrNull()`,
    "Array.splice": (e, obj, dot, args, ctx) => {
      const count = e.args.length > 1 ? asNumber(e.args[1], args[1]) : `${std("Double")}.POSITIVE_INFINITY`;
      return `kilnArraySplice(${obj}, ${asNumber(e.args[0], args[0])}, ${count}, ${itemList(e, e.args.slice(2), ctx)})`;
    },
    "Array.unshift": (e, obj, dot, args, ctx) => `kilnArrayUnshift(${obj}, ${itemList(e, e.args, ctx)})`,
    "Array.reverse": (e, obj) => `kilnArrayReverse(${obj})`,
    "Array.fill": (e, obj, dot, args, ctx) => {
      const value = coerce(e.args[0], elementType(e), args[0], ctx);
      return `kilnArrayFill(${[obj, value, ...numberArgs(e, args).slice(1)].join(", ")})`;
    },
    "Array.flat": (e, obj, dot) => {
      const elem = elementType(e);
      const inner = unwrap(elem);
      const parts = (it: string): string | undefined => inner.kind === "tuple" && inner.elements.length <= 3
        ? `${std("listOf")}(${["first", "second", "third"].slice(0, inner.elements.length).map(p => `${it}.${p}`).join(", ")})`
        : inner.kind === "array" || inner.kind === "tuple" ? it : undefined;
      const spread = parts("it");
      if (spread === undefined) return `${obj}${dot}toMutableList()`;
      if (elem.kind !== "nullable") return `${obj}${dot}flatMap { ${spread} }${dot}toMutableList()`;
      return `${obj}${dot}flatMap { __item -> __item?.let { ${spread} } ?: ${std("listOf")}(null) }${dot}toMutableList()`;
    },
    "Array.slice": (e, obj, dot, args) => `kilnArraySlice(${obj}${args.length ? ", " + args.join(", ") : ""})`,
    "Array.concat": (e, obj, dot, args) => `kilnArrayConcat(${obj}${args.length ? ", " + args.join(", ") : ""})`,
    "Array.join": (e, obj, dot, args) => `kilnArrayJoin(${obj}${args.length ? ", " + args[0] : ""})`,
    "Array.forEach": (e, obj, dot, args, ctx) => emitVisit(e, obj, dot, args, ctx, "forEach", "forEachIndexed"),
    "Map.get": (e, obj, dot, args) => `kilnMapGet(${obj}, ${args[0]})`,
    "Map.set": (e, obj, dot, args) => `kilnMapSet(${obj}, ${args[0]}, ${args[1]})`,
    "Map.has": (e, obj, dot, args) => `kilnMapHas(${obj}, ${args[0]})`,
    "Map.delete": (e, obj, dot, args) => `kilnMapDelete(${obj}, ${args[0]})`,
    "Map.clear": (e, obj, dot) => `${obj}${dot}clear()`,
    "Map.keys": (e, obj, dot) => `${obj}${dot}keys.toMutableList()`,
    "Map.values": (e, obj, dot) => `${obj}${dot}values.toMutableList()`,
    "Map.entries": (e, obj, dot) => `${obj}${dot}entries.map { ${std("Pair")}(it.key, it.value) }.toMutableList()`,
    "Set.add": (e, obj, dot, args) => `kilnSetAdd(${obj}, ${args[0]})`,
    "Set.has": (e, obj, dot, args) => `kilnSetHas(${obj}, ${args[0]})`,
    "Set.delete": (e, obj, dot, args) => `kilnSetDelete(${obj}, ${args[0]})`,
    "Set.clear": (e, obj, dot) => `${obj}${dot}clear()`,
    "Set.values": (e, obj, dot) => `${obj}${dot}toMutableList()`,
    "String.trim": (e, obj, dot) => `kilnStringTrim(${obj})`,
    "String.trimStart": (e, obj, dot) => `kilnStringTrimStart(${obj})`,
    "String.trimEnd": (e, obj, dot) => `kilnStringTrimEnd(${obj})`,
    "String.toLowerCase": (e, obj, dot) => `kilnStringToLowerCase(${obj})`,
    "String.toUpperCase": (e, obj, dot) => `kilnStringToUpperCase(${obj})`,
    "String.startsWith": (e, obj, dot, args) => `kilnStringStartsWith(${obj}, ${args.join(", ")})`,
    "String.endsWith": (e, obj, dot, args) => `kilnStringEndsWith(${obj}, ${args.join(", ")})`,
    "String.includes": (e, obj, dot, args) => `kilnStringIncludes(${obj}, ${args.join(", ")})`,
    "String.indexOf": (e, obj, dot, args) => `kilnStringIndexOf(${obj}, ${args.join(", ")})`,
    "String.lastIndexOf": (e, obj, dot, args) => `kilnStringLastIndexOf(${obj}, ${args.join(", ")})`,
    "String.slice": (e, obj, dot, args) => `kilnStringSlice(${obj}${args.length ? ", " + args.join(", ") : ""})`,
    "String.substring": (e, obj, dot, args) => `kilnStringSubstring(${obj}, ${args.join(", ")})`,
    "String.split": (e, obj, dot, args) => `kilnStringSplit(${obj}, ${args.join(", ")})`,
    "String.replace": (e, obj, dot, args) => `kilnStringReplace(${obj}, ${args[0]}, ${args[1]})`,
    "String.replaceAll": (e, obj, dot, args) => `kilnStringReplaceAll(${obj}, ${args[0]}, ${args[1]})`,
    "String.padStart": (e, obj, dot, args) => `kilnStringPadStart(${obj}, ${args.join(", ")})`,
    "String.padEnd": (e, obj, dot, args) => `kilnStringPadEnd(${obj}, ${args.join(", ")})`,
    "String.at": (e, obj, dot, args) => `kilnStringAt(${obj}, ${args[0]})`,
    "String.repeat": (e, obj, dot, args) => `kilnStringRepeat(${obj}, ${args[0]})`,
    "String.charAt": (e, obj, dot, args) => `kilnStringCharAt(${[obj, ...numberArgs(e, args)].join(", ")})`,
    "String.charCodeAt": (e, obj, dot, args) => `kilnStringCharCodeAt(${[obj, ...numberArgs(e, args)].join(", ")})`,
    "String.localeCompare": (e, obj, dot, args) => `kilnLocaleCompare(${obj}, ${args[0]})`,
    "AbortController.abort": (e, obj, dot, args) => `${obj}${dot}abort(${args.join(", ")})`,
    "AbortSignal.throwIfAborted": (e, obj, dot) => `${obj}${dot}throwIfAborted()`,
  };

  /**
   * KILN-19a: карта обработанных ключей каталога (global/static/constructor).
   * Добавление имени в каталог уронит typecheck, пока цель его не опишет
   * (в переключателе вызовов или в пути `new`).
   */
  const JS_CALL_HANDLED: Record<JsCallId, true> = {
    "global.parseInt": true, "global.parseFloat": true, "global.String": true, "global.Number": true,
    "global.encodeURIComponent": true, "global.decodeURIComponent": true, "String.fromCharCode": true, "global.structuredClone": true, "console.log": true, "console.error": true, "Date.now": true,
    "Math.random": true, "Math.sin": true, "Math.cos": true,
    "global.setTimeout": true, "global.setInterval": true, "global.clearTimeout": true, "global.clearInterval": true,
    "Promise.all": true, "Promise.race": true, "Promise.allSettled": true,
    "Array.from": true,
    "JSON.stringify": true,
    "Object.assign": true, "Object.keys": true, "Object.values": true, "Object.entries": true, "Object.fromEntries": true,
    "Number.parseInt": true, "Number.parseFloat": true, "Number.isNaN": true, "Number.isFinite": true, "Number.isInteger": true,
    "Math.floor": true, "Math.ceil": true, "Math.round": true, "Math.abs": true, "Math.trunc": true, "Math.sign": true,
    "Math.sqrt": true, "Math.log": true, "Math.exp": true, "Math.clz32": true, "Math.pow": true, "Math.min": true, "Math.max": true,
    "Map": true, "Set": true, "Error": true, "AbortController": true,
  };

  // KILN-19a: колбэки и любые функции-значения выводятся под форму, которую ждёт Kotlin, здесь.
  const NUMBER: LogicType = { kind: "number" };
  type CallbackArg = { code: string; type: LogicType };
  type FunctionType = Extract<LogicType, { kind: "function" }>;
  const INDEX_ARG: CallbackArg = { code: "__idx.toDouble()", type: NUMBER };

  const unwrap = (t: LogicType): LogicType => (t.kind === "nullable" ? t.inner : t);

  function functionType(fn: LogicExpr): FunctionType {
    const t = unwrap(fn.type);
    if (t.kind !== "function") throw new Error(`KILN-19a: ожидалась функция, получен тип ${t.kind}`);
    return t;
  }

  /** Число параметров самой функции — из выражения любого вида. */
  function fnArity(fn: LogicExpr): number {
    if (fn.kind === "arrowFn") return fn.params.length;
    if (fn.kind === "conditional") return Math.max(fnArity(fn.whenTrue), fnArity(fn.whenFalse));
    return functionType(fn).params.length;
  }

  function fnAsync(fn: LogicExpr): boolean {
    if (fn.kind === "arrowFn") return fn.effects.async;
    if (fn.kind === "conditional") return fnAsync(fn.whenTrue) || fnAsync(fn.whenFalse);
    return functionType(fn).async;
  }

  const needsIntWidening = (from: LogicType, to: LogicType): boolean => from.kind === "int" && unwrap(to).kind === "number";

  /** A call of a function value which leaves optional parameters out: JS passes `undefined`, Kotlin `null`. */
  function withAbsent(args: string[], fn: FunctionType): string[] {
    const missing = fn.params.length - args.length;
    return missing > 0 ? [...args, ...Array<string>(missing).fill("null")] : args;
  }

  /** Collects every `symbolId` targeted by assignment or `++`/`--` inside `root`. */
  function collectReassigned(root: unknown, out = new Set<number>()): Set<number> {
    if (!root || typeof root !== "object") return out;
    if (Array.isArray(root)) {
      for (const item of root) collectReassigned(item, out);
      return out;
    }
    const n = root as Record<string, unknown>;
    if (n.kind === "assign") {
      const target = n.target as Record<string, unknown> | undefined;
      if (target?.kind === "ident" && typeof target.symbolId === "number") out.add(target.symbolId);
    } else if (n.kind === "update") {
      const operand = n.operand as Record<string, unknown> | undefined;
      if (operand?.kind === "ident" && typeof operand.symbolId === "number") out.add(operand.symbolId);
    }
    for (const [k, v] of Object.entries(n)) {
      if (k !== "type" && k !== "span") collectReassigned(v, out);
    }
    return out;
  }

  /** `(n = 5) => …`: the lambda takes an absent value and reads the default, as a declared function does. */
  const hasDefault = (fn: Extract<LogicExpr, { kind: "arrowFn" }>) => fn.params.some(p => p.defaultValue);
  function lambdaParams(fn: Extract<LogicExpr, { kind: "arrowFn" }>, ctx: EmitCtx): { header: string; prologue: string } {
    const reassigned = collectReassigned(fn.body);
    let prologue = "";
    const header = fn.params.map(p => {
      const type = emitType(p.type);
      if (p.defaultValue) {
        const raw = `__p_${ktSafeSuffix(p.name)}`;
        const value = emitExpr(p.defaultValue, { ...ctx, directAwait: false });
        prologue += `var ${uId(p.name)}: ${type} = ${raw} ?: (${value}); `;
        return `${raw}: ${ktNullableType(type, p.type)}`;
      }
      if (reassigned.has(p.symbolId)) {
        const raw = `__p_${ktSafeSuffix(p.name)}`;
        prologue += `var ${uId(p.name)}: ${type} = ${raw}; `;
        return `${raw}: ${type}`;
      }
      return `${uId(p.name)}: ${type}`;
    }).join(", ");
    return { header: fn.params.length ? `${header} ->` : "", prologue };
  }

  /** Inline callback parameter: if reassigned in body, shadow with a local `var`. */
  function inlineParam(p: LogicFunctionDecl["params"][number], reassigned: Set<number>): { param: string; prologue: string } {
    if (!reassigned.has(p.symbolId)) return { param: uId(p.name), prologue: "" };
    const raw = `__p_${ktSafeSuffix(p.name)}`;
    return { param: raw, prologue: `var ${uId(p.name)}: ${emitType(p.type)} = ${raw}; ` };
  }

  /** Стрелка, чьи параметры ровно те, что передаёт приёмник: печатается как есть. */
  function isFullArrow(fn: Extract<LogicExpr, { kind: "arrowFn" }>, passed: LogicType[]): boolean {
    return fn.params.length === passed.length && !hasDefault(fn) &&
      fn.params.every((p, i) => !needsIntWidening(passed[i], p.type));
  }

  /** Лямбда и то, что надо вычислить до неё (`val …; `). */
  type Callback = { prelude: string; lambda: string };
  const asValue = (c: Callback): string => (c.prelude ? `${std("run")} { ${c.prelude}${c.lambda} }` : c.lambda);

  /**
   * Вызов метода приёмника с колбэком. Лямбда остаётся литералом аргумента (inline-методы
   * пропускают в неё suspend, и перегрузки выводятся), приёмник вычисляется раньше колбэка.
   */
  function withCallback(obj: string, dot: string, c: Callback, call: (receiver: string, lambda: string) => string): string {
    if (!c.prelude) return call(`${obj}${dot}`, c.lambda);
    const receiver = `__recv${++tempCounter}`;
    return `${obj}${dot}let { ${receiver} -> ${c.prelude}${call(`${receiver}.`, c.lambda)} }`;
  }

  /**
   * Лямбда ровно с параметрами `ktParams`, вызывающая функцию `fn` с аргументами `passed`
   * (порядок JS). Лишние аргументы отбрасываются, недостающие необязательные — null.
   * Выражение-ссылка вычисляется один раз.
   */
  function callbackLambda(
    fn: LogicExpr,
    ktParams: string[],
    passed: CallbackArg[],
    ctx: EmitCtx,
    opts: { returns?: LogicType; launch?: boolean; discard?: boolean } = {},
  ): Callback {
    const own = fnArity(fn);
    const fnType = fn.kind === "arrowFn" || fn.kind === "conditional" ? undefined : functionType(fn);
    const paramTypes = fn.kind === "arrowFn" ? fn.params.map(p => p.type)
      : fn.kind === "conditional" ? undefined : fnType!.params.map(p => p.type);
    const args = Array.from({ length: own }, (_, i) => {
      const arg = passed[i];
      if (!arg) return "null";
      const target = paramTypes?.[i];
      return target && needsIntWidening(arg.type, target) ? `kilnIntToNumber(${arg.code})` : arg.code;
    });

    // Неизменяемую привязку можно вызвать по имени; всё остальное — во временную переменную.
    const symbolKind = fn.kind === "ident" && fn.symbolId !== undefined ? mod.symbols[fn.symbolId]?.kind : undefined;
    const direct = fn.kind === "ident" &&
      (fn.topFunction || symbolKind === "const" || symbolKind === "function" || symbolKind === "import");
    let prelude = "";
    let callee: string;
    if (direct) {
      const value = emitExpr(fn.topFunction ? { ...fn, topFunction: false } : fn, { ...ctx, directAwait: false });
      callee = value;
    } else {
      callee = `__cb${++tempCounter}`;
      const value = fn.kind === "conditional"
        ? functionValue(fn, widestType(fn), ctx)
        : emitExpr(fn, { ...ctx, directAwait: false });
      // Без объявленного suspend-типа Kotlin считает лямбду во временной переменной обычной.
      const literal = fn.kind === "arrowFn" || fn.kind === "conditional";
      const annotation = literal && fnAsync(fn) ? `: ${emitType(suspendType(fn))}` : "";
      prelude = `val ${callee}${annotation} = ${value}; `;
    }

    let call = `${callee}(${args.join(", ")})`;
    const returned = fn.kind === "arrowFn" ? fn.returnType : fnType?.returnType;
    if (opts.returns && returned && needsIntWidening(returned, opts.returns)) call = `kilnIntToNumber(${call})`;
    if (opts.launch) call = `kilnLaunchDeferred { ${call} }`;
    if (opts.discard && returned && returned.kind !== "void" && returned.kind !== "never") call = `${call}; Unit`;
    const lambda = ktParams.length ? `{ ${ktParams.join(", ")} -> ${call} }` : `{ ${call} }`;
    return { prelude, lambda };
  }

  /** Тип ветви условного выражения с наибольшим числом параметров. */
  function widestType(fn: LogicExpr): FunctionType {
    if (fn.kind === "conditional") {
      const a = widestType(fn.whenTrue);
      const b = widestType(fn.whenFalse);
      return b.params.length > a.params.length ? b : a;
    }
    return functionType(fn);
  }

  function suspendType(fn: LogicExpr): FunctionType {
    const base = fn.kind === "conditional" ? widestType(fn) : functionType(fn);
    const returnType = base.returnType.kind === "promise" ? base.returnType.value : base.returnType;
    return { ...base, async: true, returnType };
  }

  /** Нужна ли обёртка, чтобы значение-функция подошло под тип `target`. */
  function needsAdapter(fn: LogicExpr, target: FunctionType): boolean {
    if (fn.kind === "conditional") return needsAdapter(fn.whenTrue, target) || needsAdapter(fn.whenFalse, target);
    if (unwrap(fn.type).kind !== "function") return false;
    return fnArity(fn) !== target.params.length;
  }

  /** Значение-функция ровно типа `target` (у TS функция с меньшим числом параметров подходит, у Kotlin — нет). */
  function functionValue(fn: LogicExpr, target: FunctionType, ctx: EmitCtx): string {
    if (fn.kind === "conditional") {
      const c = emitExpr(fn.condition, { ...ctx, directAwait: false });
      return `(if (${c}) (${functionValue(fn.whenTrue, target, ctx)}) else (${functionValue(fn.whenFalse, target, ctx)}))`;
    }
    if (!needsAdapter(fn, target)) return emitExpr(fn, { ...ctx, directAwait: false });
    return adaptFunction(fn, target, ctx);
  }

  function adaptFunction(fn: LogicExpr, target: FunctionType, ctx: EmitCtx, discard = false): string {
    const id = ++tempCounter;
    const generic = (t: LogicType): boolean => emitType(t) !== "" && JSON.stringify(t).includes('"typeParam"');
    const params = target.params.map((p, i) => (generic(p.type) ? `__p${id}_${i}` : `__p${id}_${i}: ${emitType(p.type)}`));
    const passed = target.params.map((p, i) => ({ code: `__p${id}_${i}`, type: p.type }));
    return asValue(callbackLambda(fn, params, passed, ctx, { discard }));
  }

  /**
   * Обработчик UI: `(params) -> Unit`. Функция с меньшим числом параметров — тем же адаптером,
   * что и у методов. Ссылка с непустым результатом вне аргумента тоже требует обёртки.
   */
  function handlerValue(fn: LogicExpr, params: LogicType[], direct: boolean, ctx: EmitCtx): string {
    const plain = (): string => emitExpr(fn, { ...ctx, directAwait: false });
    // Nullable-функция (необязательный prop дальше по цепочке) передаётся как есть.
    if (fn.type.kind !== "function" || fnAsync(fn)) return plain();
    const target: FunctionType = {
      kind: "function", typeParams: [], returnType: { kind: "void" }, async: false,
      params: params.map((type, i) => ({ name: `p${i}`, type, optional: false })),
    };
    const unit = (t: LogicType): boolean => t.kind === "void" || t.kind === "never";
    // `val x = …` не знает ожидаемого типа: лямбда с результатом там не становится `-> Unit`.
    const adapt = (): string => adaptFunction(fn, target, ctx, !direct);
    if (fn.kind === "arrowFn") {
      // Литерал без параметров Kotlin сам подгоняет под один неиспользуемый параметр.
      const fits = direct
        ? isFullArrow(fn, params) || (fn.params.length === 0 && params.length <= 1)
        : isFullArrow(fn, params) && unit(fn.returnType);
      return fits ? plain() : adapt();
    }
    const returnsValue = (value: LogicExpr): boolean => value.kind === "conditional"
      ? returnsValue(value.whenTrue) || returnsValue(value.whenFalse)
      : value.kind !== "arrowFn" && value.type.kind === "function" && !unit(value.type.returnType) &&
        !(direct && value.kind === "ident" && value.topFunction === true);
    if (needsAdapter(fn, target) || returnsValue(fn)) return adapt();
    return plain();
  }

  /** Асинхронный обработчик-тернарник: у каждой ветви свой suspend-тип и свой вызов. */
  function asyncBranches(fn: LogicExpr, ctx: EmitCtx): string {
    if (fn.kind === "conditional") {
      const c = emitExpr(fn.condition, { ...ctx, directAwait: false });
      return `if (${c}) { ${asyncBranches(fn.whenTrue, ctx)} } else { ${asyncBranches(fn.whenFalse, ctx)} }`;
    }
    const takesSignal = fnArity(fn) > 0;
    const name = `__branch${++tempCounter}`;
    const value = emitExpr(fn, { ...ctx, directAwait: false });
    return `val ${name}: suspend (${takesSignal ? "KilnAbortSignal" : ""}) -> Unit = ${value}; ${name}(${takesSignal ? "signal" : ""})`;
  }

  /** Приведение значения к типу слота: Int → Double и арность функции. */
  function coerce(expr: LogicExpr, expected: LogicType | undefined, rendered: string, ctx: EmitCtx): string {
    if (!expected) return rendered;
    const base = unwrap(expected);
    if (base.kind === "function" && needsAdapter(expr, base)) return functionValue(expr, base, ctx);
    return coerceIntToNumber(expr, expected, rendered);
  }

  function elementType(e: MethodCallNode): LogicType {
    const t = unwrap(e.object.type);
    if (t.kind !== "array") throw new Error(`KILN-19a: ${e.builtin} вызван не на массиве (${t.kind})`);
    return t.element;
  }

  /** map / filter / flatMap: (элемент, индекс). */
  function emitElementMethod(
    e: MethodCallNode, obj: string, dot: string, args: string[], ctx: EmitCtx, method: "map" | "filter" | "flatMap",
  ): string {
    const fn = e.args[0];
    const elem = elementType(e);
    const indexed = fnArity(fn) >= 2;
    const launch = method !== "filter" && fnAsync(fn);
    // flatMap с колбэком, возвращающим не массив, в JS равен map; промисы тоже не разворачиваются.
    const returned = fn.kind === "arrowFn" ? fn.returnType : widestType(fn).returnType;
    const flat = method === "flatMap" && !launch && returned.kind === "array";
    const base = method === "filter" ? "filter" : "map";
    const name = indexed ? `${base}Indexed` : base;
    // Не flatMap: у ссылки-аргумента перегрузки Iterable/Sequence неразличимы.
    const tail = `${flat ? `${dot}flatten()` : ""}${dot}toMutableList()`;

    if (fn.kind === "arrowFn" && fn.effects.async && launch) {
      const reassigned = collectReassigned(fn.body);
      const body = emitArrowBodyInline(fn, { ...ctx, directAwait: true });
      if (indexed) {
        const p0 = inlineParam(fn.params[0], reassigned);
        const p1Kw = reassigned.has(fn.params[1].symbolId) ? "var" : "val";
        return `${obj}${dot}mapIndexed { __idx, ${p0.param} -> ${p0.prologue}${p1Kw} ${uId(fn.params[1].name)} = __idx.toDouble(); kilnLaunchDeferred { ${body} } }${dot}toMutableList()`;
      }
      const p0 = fn.params[0] ? inlineParam(fn.params[0], reassigned) : { param: "_", prologue: "" };
      return `${obj}${dot}map { ${p0.param} -> ${p0.prologue}kilnLaunchDeferred { ${body} } }${dot}toMutableList()`;
    }
    if (fn.kind === "arrowFn" && isFullArrow(fn, indexed ? [elem, NUMBER] : [elem])) {
      if (!indexed) return `${obj}${dot}${name}(${args[0]})${tail}`;
      const reassigned = collectReassigned(fn.body);
      const p0 = inlineParam(fn.params[0], reassigned);
      const p1Kw = reassigned.has(fn.params[1].symbolId) ? "var" : "val";
      const body = emitArrowBodyInline(fn, ctx);
      return `${obj}${dot}${name} { __idx, ${p0.param} -> ${p0.prologue}${p1Kw} ${uId(fn.params[1].name)} = __idx.toDouble(); ${body} }${tail}`;
    }
    const passed: CallbackArg[] = [{ code: "__el", type: elem }];
    const params = [`__el: ${emitType(elem)}`];
    if (indexed) {
      passed.push(INDEX_ARG);
      params.unshift("__idx: Int");
    }
    return withCallback(obj, dot, callbackLambda(fn, params, passed, ctx, { launch }),
      (receiver, lambda) => `${receiver}${name}(${lambda})${tail}`);
  }

  /** find*, some, every, forEach: только элемент. */
  function unaryCallback(e: MethodCallNode, args: string[], ctx: EmitCtx): Callback {
    const fn = e.args[0];
    const elem = elementType(e);
    if (fn.kind === "arrowFn" && isFullArrow(fn, [elem])) return { prelude: "", lambda: args[0] };
    return callbackLambda(fn, [`__el: ${emitType(elem)}`], [{ code: "__el", type: elem }], ctx);
  }

  /** find*, some, every, forEach: с индексом — помощник рантайма (у `forEach` — `forEachIndexed`). */
  function emitVisit(
    e: MethodCallNode, obj: string, dot: string, args: string[], ctx: EmitCtx, plain: string, indexed: string,
  ): string {
    const fn = e.args[0];
    if (fnArity(fn) < 2) {
      return withCallback(obj, dot, unaryCallback(e, args, ctx), (receiver, lambda) => `${receiver}${plain}(${lambda})`);
    }
    const elem = elementType(e);
    let callback: Callback;
    if (fn.kind === "arrowFn" && isFullArrow(fn, [elem, NUMBER])) {
      const reassigned = collectReassigned(fn.body);
      const p0 = inlineParam(fn.params[0], reassigned);
      const p1Kw = reassigned.has(fn.params[1].symbolId) ? "var" : "val";
      callback = { prelude: "", lambda: `{ __idx, ${p0.param} -> ${p0.prologue}${p1Kw} ${uId(fn.params[1].name)} = __idx.toDouble(); ${emitArrowBodyInline(fn, ctx)} }` };
    } else {
      callback = callbackLambda(fn, ["__idx: Int", `__el: ${emitType(elem)}`], [{ code: "__el", type: elem }, INDEX_ARG], ctx);
    }
    return withCallback(obj, dot, callback, (receiver, lambda) =>
      indexed === "forEachIndexed" ? `${receiver}${indexed}(${lambda})` : `${indexed}(${receiver.replace(/\??\.$/, "")}, ${lambda})`);
  }

  /** `Array.from({ length }, fn)`: первый аргумент колбэка — всегда отсутствие значения. */
  function emitArrayFrom(e: Extract<LogicExpr, { kind: "call" }>, args: string[], ctx: EmitCtx): string {
    const fn = e.args[1];
    const length = asNumber(e.args[0], args[0]);
    if (fn.kind === "arrowFn" && (fn.params.length < 2 || !needsIntWidening(NUMBER, fn.params[1].type))) {
      const reassigned = collectReassigned(fn.body);
      const idxKw = fn.params[1] && reassigned.has(fn.params[1].symbolId) ? "var" : "val";
      const index = fn.params[1] ? `${idxKw} ${uId(fn.params[1].name)} = __idx.toDouble(); ` : "";
      return `kilnArrayFrom(${length}) { __idx -> ${index}${emitArrowBodyInline(fn, ctx)} }`;
    }
    const callback = callbackLambda(fn, ["__idx: Int"], [{ code: "null", type: { kind: "null" } }, INDEX_ARG], ctx);
    if (!callback.prelude || isPureExpr(e.args[0])) {
      return asValue({ prelude: callback.prelude, lambda: `kilnArrayFrom(${length}) ${callback.lambda}` });
    }
    const size = `__len${++tempCounter}`;
    return `${std("run")} { val ${size} = ${length}; ${callback.prelude}kilnArrayFrom(${size}) ${callback.lambda} }`;
  }

  /** Аргументы-элементы (со spread) одним новым списком: он готов до записи в массив. */
  function itemList(e: MethodCallNode, items: LogicExpr[], ctx: EmitCtx): string {
    const elem = elementType(e);
    if (items.length === 0) return `${std("emptyList")}<${emitType(elem)}>()`;
    const adds = items.map(item => item.kind === "spread"
      ? `addAll(${emitExpr(item.expr, { ...ctx, directAwait: false })})`
      : `add(${coerce(item, elem, emitExpr(item, { ...ctx, directAwait: false }), ctx)})`);
    return `${std("mutableListOf")}<${emitType(elem)}>().apply { ${adds.join("; ")} }`;
  }

  function comparator(e: MethodCallNode, args: string[], ctx: EmitCtx): string {
    const fn = e.args[0];
    const elem = elementType(e);
    const returned = fn.kind === "arrowFn" ? fn.returnType : widestType(fn).returnType;
    // `x - y` над Int даёт Int, хотя TS называет тип стрелки number.
    if (fn.kind === "arrowFn" && fn.body.kind === "expr" && fn.body.expr.type.kind === "int" && isFullArrow(fn, [elem, elem])) {
      const { header, prologue } = lambdaParams(fn, ctx);
      return `{ ${header} ${prologue}kilnIntToNumber(${emitArrowBodyInline(fn, ctx)}) }`;
    }
    if (fn.kind === "arrowFn" && isFullArrow(fn, [elem, elem]) && returned.kind !== "int") return args[0];
    const passed = [{ code: "__a", type: elem }, { code: "__b", type: elem }];
    return asValue(callbackLambda(fn, [`__a: ${emitType(elem)}`, `__b: ${emitType(elem)}`], passed, ctx, { returns: NUMBER }));
  }

  function coerceIntToNumber(expr: LogicExpr, expected: LogicType | undefined, rendered: string): string {
    if (!expected) return rendered;
    const expBase = expected.kind === "nullable" ? expected.inner : expected;
    if (expr.type.kind === "int" && expBase.kind === "number") {
      return `kilnIntToNumber(${rendered})`;
    }
    return rendered;
  }

  /** Присваивания на месте оператора; в остальных местах им нужно значение. */
  const statementWrites = new WeakSet<LogicExpr>();

  /** `a[i] op= v` и `a[i]++`: массив и индекс вычисляются один раз, `body` получает готовую цель. */
  function throughIndex(target: LogicExpr, value: LogicExpr | undefined, ctx: EmitCtx, body: (place: string) => string): string {
    if (target.kind !== "index" || (isPureExpr(target.object) && isPureExpr(target.index) && (!value || isPureExpr(value)))) {
      return body(emitExpr(target, ctx));
    }
    const list = `__list${++tempCounter}`;
    const at = `__at${++tempCounter}`;
    const object = emitExpr(target.object, { ...ctx, directAwait: false });
    const index = emitExpr(target.index, { ...ctx, directAwait: false });
    const position = target.index.type.kind === "int" ? index : `(${index}).toInt()`;
    return `${std("run")} { val ${list} = ${object}; val ${at} = ${position}; ${body(`${list}[${at}]`)} }`;
  }

  /** `new Map(x)` и `new Set(x)`: порядок и повторы — как у записи по одному элементу. */
  function emitCollection(target: "Map" | "Set", typeArgs: string, source: LogicExpr | undefined, ctx: EmitCtx): string {
    const empty = `${std("LinkedHashMap")}<${typeArgs}>()`.replace("LinkedHashMap", `LinkedHash${target}`);
    if (!source) return empty;
    const type = unwrap(source.type);
    if (type.kind === "null") return empty;
    const code = emitExpr(source, { ...ctx, directAwait: false });
    const convert = (value: string): string => {
      if (target === "Map") return type.kind === "map" ? `${std("LinkedHashMap")}<${typeArgs}>(${value})` : `kilnMapOf<${typeArgs}>(${value})`;
      if (type.kind === "map") return `kilnSetOf<${typeArgs}>(${value}.entries.map { ${std("Pair")}(it.key, it.value) })`;
      if (type.kind === "string" || type.kind === "literal" || type.kind === "literalUnion") return `kilnSetOfString(${value})`;
      return `kilnSetOf<${typeArgs}>(${value})`;
    };
    if (source.type.kind !== "nullable") return convert(code);
    const item = `__from${++tempCounter}`;
    return `(${code}?.let { ${item} -> ${convert(item)} } ?: ${empty})`;
  }

  type DictTarget = Extract<LogicExpr, { kind: "index" }>;
  const dictTarget = (target: LogicExpr): DictTarget | undefined =>
    target.kind === "index" && unwrap(target.object.type).kind === "dict" ? target : undefined;

  /**
   * `d[k] op= v`, `d[k]++`, `d[k] ??= v`: словарь и ключ — по одному разу, отсутствующий ключ
   * читается как `undefined` в JS (число — NaN, строка — "undefined").
   */
  function dictCompound(target: DictTarget, ctx: EmitCtx, body: (map: string, key: string) => string): string {
    const map = `__map${++tempCounter}`;
    const key = `__key${++tempCounter}`;
    const object = emitExpr(target.object, { ...ctx, directAwait: false });
    const index = emitExpr(target.index, { ...ctx, directAwait: false });
    return `${std("run")} { val ${map} = ${object}; val ${key} = ${index}; ${body(map, key)} }`;
  }

  /** Старое значение по ключу; у `Int` отсутствие не представить — исключение. */
  const storedValue = (type: LogicType, read: string): string => {
    const base = unwrap(type);
    if (base.kind === "int") return `${read}!!`;
    if (base.kind === "string") return `(${read} ?: "undefined")`;
    return `(${read} ?: ${std("Double")}.NaN)`;
  };

  /** Поле объединения: в sealed-интерфейсе объявлен только дискриминант, остальное — по вариантам. */
  function unionField(e: Extract<LogicExpr, { kind: "member" }>, obj: string): string | undefined {
    const type = unwrap(e.object.type);
    const union = type.kind === "union" ? unionById.get(type.id) : undefined;
    if (!union || e.property === union.discriminant || e.optional || e.object.type.kind === "nullable") return undefined;
    const holders = union.variants.filter(v => recordById.get(v.recordId)?.fields.some(f => f.name === e.property));
    if (holders.length === 0) return undefined;
    const value = `__variant${++tempCounter}`;
    const branches = holders.map(v => `is ${typeName(v.recordId, v.recordName)} -> ${value}.${ktIdent(e.property)}`);
    if (holders.length < union.variants.length) branches.push(`else -> ${std("error")}(${escapeString(`no field ${e.property}`)})`);
    return `when (val ${value} = ${obj}) { ${branches.join("; ")} }`;
  }

  /** A path from a variable which Kotlin reads through a delegate, and so does not smart cast. */
  function isDelegated(e: LogicExpr): boolean {
    if (e.kind === "member" || e.kind === "index") return isDelegated(e.object);
    return e.kind === "ident" && e.symbolId !== undefined && refSymbols.has(e.symbolId);
  }

  /**
   * KILN-49: an expression of the screen is written in composable scope. Where the author chooses
   * twice, a lambda in it would be memoized inside a nested `if` (see `composable-reads.ts`). The
   * outer lambda is not memoized either: the whole expression may stand in a condition of the screen.
   */
  function outsideComposition(e: LogicExpr, code: string): string {
    return choosesTwice(e, 0) && code.replace(/"(?:[^"\\\n]|\\.)*"/g, "").includes("{") ? plainKt(code) : code;
  }

  /** Whether a part of the expression is evaluated under two conditions; `&&`, `||` and `??` are conditions too. */
  function choosesTwice(value: unknown, conditions: number): boolean {
    if (!value || typeof value !== "object") return false;
    if (conditions > 1) return true;
    if (Array.isArray(value)) return value.some(item => choosesTwice(item, conditions));
    const node = value as Record<string, unknown>;
    // The body of a function is not composed.
    if (node.kind === "arrowFn") return false;
    const chosen = node.kind === "conditional" ? ["whenTrue", "whenFalse"]
      : node.kind === "logical" || node.kind === "nullish" ? ["right"] : [];
    return Object.entries(node).some(([key, item]) => key !== "type" && key !== "span" &&
      choosesTwice(item, chosen.includes(key) ? conditions + 1 : conditions));
  }

  function emitExpr(e: LogicExpr, ctx: EmitCtx): string {
    if (e.once) return `${std("remember")} { kilnUi_untrack { ${emitExpr({ ...e, once: undefined }, ctx)} } }`;
    let code = emitExprCode(e, ctx);
    if ("present" in e && e.present && (e.present === "assert" || isDelegated(e)) && !code.endsWith("!!")) code = `${code}!!`;
    return options.fragments ? marked(code, e.span) : code;
  }

  function emitExprCode(e: LogicExpr, ctx: EmitCtx): string {
    switch (e.kind) {
      case "numberLiteral":
        return formatDoubleLiteral(e.value);
      case "stringLiteral":
        return escapeString(e.value);
      case "booleanLiteral":
        return e.value ? "true" : "false";
      case "nullLiteral":
        return "null";
      case "ident": {
        const renamed = e.symbolId !== undefined ? ctx.renames.get(e.symbolId) : undefined;
        const printed = (e.symbolId !== undefined && e.symbolId >= 0) || knownUserNames.has(e.name) ? uId(e.name) : ktIdent(e.name);
        // `function` в Kotlin — не значение: `(::f)` работает и как значение, и как вызываемое.
        const base = renamed ?? (e.topFunction ? `(::${printed})` : printed);
        if (e.narrowedRecordId) {
          if (e.narrowedRecordId === "KilnSettledFulfilled") {
            const declType = e.symbolId !== undefined ? mod.symbols[e.symbolId]?.type : undefined;
            const settledType = e.type.kind === "settledResult" ? e.type : declType?.kind === "settledResult" ? declType : undefined;
            const valTy = settledType ? emitType(settledType.value) : "Any?";
            return `(${base} as KilnSettledFulfilled<${valTy}>)`;
          }
          if (e.narrowedRecordId === "KilnSettledRejected") {
            return `(${base} as KilnSettledRejected)`;
          }
          if (e.narrowedRecordId === "KilnJsonOk") {
            const declType = e.symbolId !== undefined ? mod.symbols[e.symbolId]?.type : undefined;
            const jsonType = e.type.kind === "jsonResult" ? e.type : declType?.kind === "jsonResult" ? declType : undefined;
            const valTy = jsonType ? emitType(jsonType.value) : "Any?";
            return `(${base} as KilnJsonOk<${valTy}>)`;
          }
          if (e.narrowedRecordId === "KilnJsonErr") {
            return `(${base} as KilnJsonErr)`;
          }
          const declared = e.symbolId === undefined ? undefined : mod.symbols[e.symbolId]?.type;
          const union = declared?.kind === "nullable" ? declared.inner : declared;
          if (union?.kind === "union" && union.id === "KilnInvokeResult") {
            const variants: Record<string, string> = {
              KilnInvokeResult__ok: `KilnInvokeResult_ok<${emitType(union.typeArgs[0])}>`,
              KilnInvokeResult__error: `KilnInvokeResult_error<${emitType(union.typeArgs[1])}>`,
              "KilnInvokeResult__bridge-error": "KilnInvokeResult_bridge_error",
            };
            const variant = variants[e.narrowedRecordId];
            if (variant) return `(${base} as ${variant})`;
          }
          const rec = recordById.get(e.narrowedRecordId);
          if (rec) {
            const args = union?.kind === "union" && union.typeArgs.length > 0
              ? `<${union.typeArgs.map(a => emitType(a)).join(", ")}>`
              : "";
            return `(${base} as ${typeName(rec.id, rec.name)}${args})`;
          }
        }
        // Делегированную переменную Kotlin не сужает сам; тип узла уже сужен проверкой TypeScript.
        if (e.symbolId !== undefined && refSymbols.has(e.symbolId) && mod.symbols[e.symbolId]?.type.kind === "nullable" &&
            e.type.kind !== "nullable" && e.type.kind !== "null") return `${base}!!`;
        return base;
      }
      case "unary": {
        const opd = emitExpr(e.operand, ctx);
        if (e.op === "!") return `(!(${opd}))`;
        if (e.op === "-") return e.isIntOp ? `kilnIntNeg(${opd})` : `(-(${opd}))`;
        return `(${opd})`;
      }
      case "binary": {
        const l = emitExpr(e.left, ctx);
        const r = emitExpr(e.right, ctx);
        if (e.isIntOp) {
          switch (e.op) {
            case "+": return `kilnIntAdd(${l}, ${r})`;
            case "-": return `kilnIntSub(${l}, ${r})`;
            case "*": return `kilnIntMul(${l}, ${r})`;
            case "/": return `kilnIntDiv(${l}, ${r})`;
            case "%": return `kilnIntMod(${l}, ${r})`;
            case "===": return `(${l} == ${r})`;
            case "!==": return `(${l} != ${r})`;
            default: return `(${l} ${e.op} ${r})`;
          }
        }
        if ((e.op === "/" || e.op === "%") && e.left.type.kind === "int" && e.right.type.kind === "int") {
          return `(kilnIntToNumber(${l}) ${e.op} kilnIntToNumber(${r}))`;
        }
        if (e.op === "===" || e.op === "!==") {
          const isNullCheck = e.left.kind === "nullLiteral" || e.right.kind === "nullLiteral";
          const samePrim =
            (e.left.type.kind === "number" && e.right.type.kind === "number") ||
            (e.left.type.kind === "string" && e.right.type.kind === "string") ||
            (e.left.type.kind === "boolean" && e.right.type.kind === "boolean") ||
            (e.left.type.kind === "int" && e.right.type.kind === "int");
          if (isNullCheck || samePrim) {
            return e.op === "===" ? `(${l} == ${r})` : `(${l} != ${r})`;
          }
          return e.op === "===" ? `kilnStrictEq(${l}, ${r})` : `kilnStrictNeq(${l}, ${r})`;
        }
        return `(${l} ${e.op} ${r})`;
      }
      case "logical": {
        const l = emitExpr(e.left, ctx);
        const r = emitExpr(e.right, ctx);
        return `(${l} ${e.op} ${r})`;
      }
      case "nullish": {
        const l = emitExpr(e.left, ctx);
        const r = emitExpr(e.right, ctx);
        return `(${l} ?: ${r})`;
      }
      case "conditional": {
        const c = emitExpr(e.condition, ctx);
        const t = emitExpr(e.whenTrue, ctx);
        const f = emitExpr(e.whenFalse, ctx);
        return `(if (${c}) (${t}) else (${f}))`;
      }
      case "assign": {
        const compound = e.op === "=" ? undefined : dictTarget(e.target);
        if (compound) {
          return dictCompound(compound, ctx, (map, key) => {
            const value = emitExpr(e.value, { ...ctx, directAwait: false });
            const next = `__next${++tempCounter}`;
            if (e.op === "??=") {
              return `${map}[${key}] ?: ${std("run")} { val ${next} = ${value}; ${map}[${key}] = ${next}; ${next} }`;
            }
            const old = storedValue(e.target.type, `${map}[${key}]`);
            return `val ${next} = ${old} ${e.op.slice(0, -1)} ${value}; ${map}[${key}] = ${next}; ${next}`;
          });
        }
        // Запись по ключу словаря: чтение `.get(k)` слева от `=` не компилируется.
        const dictKey = e.op === "=" && e.target.kind === "index" && unwrap(e.target.object.type).kind === "dict"
          ? `${emitExpr(e.target.object, ctx)}[${emitExpr(e.target.index, ctx)}]`
          : undefined;
        const val = () => e.op === "=" && unwrap(e.target.type).kind === "function"
          ? coerce(e.value, e.target.type, emitExpr(e.value, ctx), ctx)
          : emitExpr(e.value, ctx);
        const fn = !e.isIntOp || e.op === "=" ? undefined
          : e.op === "+=" ? "kilnIntAdd" : e.op === "-=" ? "kilnIntSub" : e.op === "*=" ? "kilnIntMul" : e.op === "/=" ? "kilnIntDiv" : "kilnIntMod";
        const write = (tgt: string): string => {
          const code = fn ? `${tgt} = ${fn}(${tgt}, ${val()})` : `${tgt} ${e.op} ${val()}`;
          // Присваивание в Kotlin — не выражение.
          return statementWrites.has(e) ? code : `${code}; ${tgt}`;
        };
        if (dictKey !== undefined) return statementWrites.has(e) ? write(dictKey) : `${std("run")} { ${write(dictKey)} }`;
        // Простое составное присваивание Kotlin сам вычисляет индекс один раз.
        if (!fn && statementWrites.has(e)) return write(emitExpr(e.target, ctx));
        const written = throughIndex(e.target, e.value, ctx, write);
        return statementWrites.has(e) || written.startsWith(`${std("run")} {`) ? written : `${std("run")} { ${written} }`;
      }
      case "update": {
        const stored = dictTarget(e.operand);
        if (stored) {
          return dictCompound(stored, ctx, (map, key) => {
            const old = `__old${++tempCounter}`;
            const next = e.isIntOp
              ? `${e.op === "++" ? "kilnIntAdd" : "kilnIntSub"}(${old}, 1)`
              : `${old} ${e.op === "++" ? "+" : "-"} 1.0`;
            const read = storedValue(e.type, `${map}[${key}]`);
            return `val ${old} = ${read}; val __new = ${next}; ${map}[${key}] = __new; ${e.prefix ? "__new" : old}`;
          });
        }
        return throughIndex(e.operand, undefined, ctx, opd => {
          if (e.isIntOp) {
            const fn = e.op === "++" ? "kilnIntAdd" : "kilnIntSub";
            if (e.prefix) return `${std("run")} { ${opd} = ${fn}(${opd}, 1); ${opd} }`;
            return `${std("run")} { val __prev = ${opd}; ${opd} = ${fn}(${opd}, 1); __prev }`;
          }
          if (e.prefix) return `${std("run")} { ${opd} = ${opd} ${e.op === "++" ? "+" : "-"} 1.0; ${opd} }`;
          return `${std("run")} { val __prev = ${opd}; ${opd} = ${opd} ${e.op === "++" ? "+" : "-"} 1.0; __prev }`;
        });
      }
      case "await": {
        if (e.expr.kind === "call") {
          const callStr = emitExpr(e.expr, { ...ctx, directAwait: true });
          if (!e.expr.builtin) {
            const tmp = `__aw_${++tempCounter}`;
            return `${std("run")} { val ${tmp} = ${callStr}; kotlinx.coroutines.yield(); ${tmp} }`;
          }
          return callStr;
        }
        return `${emitExpr(e.expr, ctx)}.await()`;
      }
      case "call": {
        // KILN-15-R1: `apply: (T) -> Any?` у kilnUi_createEffect — голый `return;` внутри
        // такой лямбды обязан эмититься как `return@… null` (иначе «return type mismatch»).
        const isCreateEffect =
          e.callee.kind === "ident" &&
          (e.callee.name === "kilnUi_createEffect" || e.callee.name === "createEffect");
        const keyHook = e.callee.kind === "ident" && e.callee.name === "kilnUi_useKeyHandler";
        const calleeType = unwrap(e.callee.type);
        const args = e.args.map((a, i) => {
          const rendered = emitExpr(a, { ...ctx, directAwait: false, expectAnyReturn: isCreateEffect && i === 1 });
          const expected = keyHook && i === 0 ? keyCallback
            : !e.builtin && calleeType.kind === "function" ? calleeType.params[i]?.type : undefined;
          return expected ? coerce(a, expected, rendered, ctx) : rendered;
        });
        const callStr = (() => {
          if (e.builtin) {
            switch (e.builtin) {
              case "int": return `kilnInt(${args.join(", ")})`;
              case "intAdd": return `kilnIntAdd(${args.join(", ")})`;
              case "intSub": return `kilnIntSub(${args.join(", ")})`;
              case "intMul": return `kilnIntMul(${args.join(", ")})`;
              case "intDiv": return `kilnIntDiv(${args.join(", ")})`;
              case "intMod": return `kilnIntMod(${args.join(", ")})`;
              case "intNeg": return `kilnIntNeg(${args.join(", ")})`;
              case "intToNumber": return `kilnIntToNumber(${args.join(", ")})`;
              case "now": return `kilnNow()`;
              case "nonNull": return `${args[0]}!!`;
              case "monotonicNow": return `kilnMonotonicNow()`;
              case "delay": return `kilnDelay(${args.join(", ")})`;
              case "global.setTimeout":
              case "global.setInterval": {
                const msArg = args.length > 1 ? `, ${args[1]}` : "";
                // Таймер ждёт () -> Unit: всё, кроме стрелки без параметров, — через обёртку.
                const task = e.args[0].kind === "arrowFn" && e.args[0].params.length === 0
                  ? args[0]
                  : asValue(callbackLambda(e.args[0], [], [], ctx));
                const timerName = e.builtin === "global.setTimeout" ? "setTimeout" : "setInterval";
                return options.fragments || ownTimers
                  ? `__kiln_timers.${timerName}(${task}${msArg})`
                  : `kiln${timerName === "setTimeout" ? "SetTimeout" : "SetInterval"}(${task}${msArg})`;
              }
              case "global.clearTimeout":
              case "global.clearInterval":
                return options.fragments || ownTimers
                  ? `__kiln_timers.clear(${args.join(", ")})`
                  : `kilnClearTimer(${args.join(", ")})`;
              case "withAbort": return `kilnWithAbort(${args.join(", ")})`;
              case "withScopeAbort": return `kilnWithScopeAbort(${args.join(", ")})`;
              case "errorMessage": return `kilnErrorMessage(${args.join(", ")})`;
              case "untrack": return `kilnUntrack(${args.join(", ")})`;
              case "flush": return "kilnFlush()";
              case "logFrame": return `kilnLogFrame(${args.join(", ")})`;
              case "Array.from": return e.args.length > 1 ? emitArrayFrom(e, args, ctx) : `(${args[0]}).toMutableList()`;
              case "Number.isNaN": return `kilnNumberIsNaN(${args[0]})`;
              case "Number.isFinite": return `kilnNumberIsFinite(${args[0]})`;
              case "Number.isInteger": return `kilnNumberIsInteger(${args[0]})`;
              case "global.parseInt":
              case "Number.parseInt": return `kilnParseInt(${args.join(", ")})`;
              case "global.parseFloat":
              case "Number.parseFloat": return `kilnParseFloat(${args[0]})`;
              case "Math.floor": return `kilnMathFloor(${args[0]})`;
              case "Math.ceil": return `kilnMathCeil(${args[0]})`;
              case "Math.round": return `kilnMathRound(${args[0]})`;
              case "Math.abs": return `kilnMathAbs(${args[0]})`;
              case "Math.trunc": return `kilnMathTrunc(${args[0]})`;
              case "Math.sign": return `kilnMathSign(${args[0]})`;
              case "Math.sqrt": return `kilnMathSqrt(${args[0]})`;
              case "Math.pow": return `kilnMathPow(${args[0]}, ${args[1]})`;
              case "Math.log": return `kilnMathLog(${args[0]})`;
              case "Math.exp": return `kilnMathExp(${args[0]})`;
              case "Math.clz32": return `kilnMathClz32(${args[0]})`;
              case "Math.min": return `kilnMathMin(${args.join(", ")})`;
              case "Math.max": return `kilnMathMax(${args.join(", ")})`;
              case "global.String": return `kilnToString(${args[0]})`;
              case "global.structuredClone": return emitKtClone(e.cloneShapes!, e.args[0].type, args[0]);
              case "Date.now": return `kilnNow()`;
              case "console.log": return `kilnConsoleLog(${args.map(a => `kilnToString(${a})`).join(", ")})`;
              case "console.error": return `kilnConsoleError(${args.map(a => `kilnToString(${a})`).join(", ")})`;
              case "global.Number": return `kilnNumber(${args[0]})`;
              case "global.encodeURIComponent": return `kilnEncodeURIComponent(${args[0]})`;
              case "global.decodeURIComponent": return `kilnDecodeURIComponent(${args[0]})`;
              case "String.fromCharCode":
                return `kilnStringFromCharCode(${e.args.map((a, i) => a.kind === "spread"
                  ? (a.expr.type.kind === "array" && a.expr.type.element.kind === "int"
                    ? `*(${emitExpr(a.expr, { ...ctx, directAwait: false })}).map { it.toDouble() }.toDoubleArray()`
                    : args[i])
                  : asNumber(a, args[i])).join(", ")})`;
              case "Math.random": return `kilnMathRandom()`;
              case "Math.sin": return `kilnMathSin(${asNumber(e.args[0], args[0])})`;
              case "Math.cos": return `kilnMathCos(${asNumber(e.args[0], args[0])})`;
              case "Object.keys": {
                const a0 = e.args[0];
                const a0Ty = a0 ? (a0.type.kind === "nullable" ? a0.type.inner : a0.type) : undefined;
                if (a0Ty?.kind === "dict") return `(${args[0]}).keys.toMutableList()`;
                if (a0Ty?.kind === "record") {
                  const rec = recordById.get(a0Ty.id);
                  const order = fieldOrder(a0Ty, rec);
                  const keys = `${std("mutableListOf")}<String>(${order.map(k => escapeString(k)).join(", ")})`;
                  return isPureExpr(a0!) ? keys : `${std("run")} { ${args[0]}; ${keys} }`;
                }
                return `${std("mutableListOf")}<String>()`;
              }
              case "Object.values": {
                const a0 = e.args[0];
                const a0Ty = a0 ? (a0.type.kind === "nullable" ? a0.type.inner : a0.type) : undefined;
                if (a0Ty?.kind === "dict") return `(${args[0]}).values.toMutableList()`;
                if (a0Ty?.kind === "record") {
                  const rec = recordById.get(a0Ty.id);
                  const order = fieldOrder(a0Ty, rec);
                  const elemTy = e.type.kind === "array" ? emitType(e.type.element) : "Any?";
                  const tmp = `__ov_${++tempCounter}`;
                  const vals = order.map(k => `${tmp}.${ktIdent(k)}`).join(", ");
                  return `${std("run")} { val ${tmp} = ${args[0]}; ${std("mutableListOf")}<${elemTy}>(${vals}) }`;
                }
                return `${std("mutableListOf")}<Any?>()`;
              }
              case "Object.entries": {
                const a0 = e.args[0];
                const a0Ty = a0 ? (a0.type.kind === "nullable" ? a0.type.inner : a0.type) : undefined;
                if (a0Ty?.kind === "dict") return `(${args[0]}).entries.map { ${std("Pair")}(it.key, it.value) }.toMutableList()`;
                if (a0Ty?.kind === "record") {
                  const rec = recordById.get(a0Ty.id);
                  const order = fieldOrder(a0Ty, rec);
                  const tmp = `__oe_${++tempCounter}`;
                  const pairs = order.map(k => `${std("Pair")}(${escapeString(k)}, ${tmp}.${ktIdent(k)})`).join(", ");
                  return `${std("run")} { val ${tmp} = ${args[0]}; ${std("mutableListOf")}(${pairs}) }`;
                }
                return `${std("mutableListOf")}()`;
              }
              case "Object.fromEntries":
                return `kilnObjectFromEntries(${args[0]})`;
              case "newQueryClient": return "KilnQueryClient()";
              case "queryOptions": case "infiniteQueryOptions": case "mutationOptions":
                return `${e.builtin}(${args[0]})`;
              case "queryMethod": {
                const client = emitExpr(e.callee, { ...ctx, directAwait: false });
                const typeArgs = e.typeArgs.length ? `<${e.typeArgs.map(t => emitType(t)).join(", ")}>` : "";
                return `${client}.${e.method}${typeArgs}(${args.join(", ")})`;
              }
              case "invoke":
                return `kilnInvoke(${args[0]}, { ${emitKtJsonEncoder(e.typeArgs[0], args[1])} }, { __jv -> ${emitKtJsonDecoder(e.typeArgs[1], "__jv", '"$"')} }, { __jv -> ${emitKtJsonDecoder(e.typeArgs[2], "__jv", '"$"')} })`;
              case "fetch": {
                if (e.args.length < 2) return `kilnFetch(${args[0]})`;
                const initExpr = e.args[1];
                const initNullable = initExpr.type.kind === "nullable";
                const initTy = initExpr.type.kind === "nullable" ? initExpr.type.inner : initExpr.type;
                if (initTy.kind === "record" && initTy.id !== "KilnFetchInit") {
                  const tmp = `__fi_${++tempCounter}`;
                  const fieldNames = new Set(initTy.fields.map(f => f.name));
                  const parts: string[] = [];
                  if (fieldNames.has("method")) parts.push(`method = ${tmp}.method`);
                  if (fieldNames.has("headers")) {
                    const hField = initTy.fields.find(f => f.name === "headers")!;
                    const hNullable = hField.type.kind === "nullable";
                    const hTy = hField.type.kind === "nullable" ? hField.type.inner : hField.type;
                    if (hTy.kind === "record") {
                      const hTmp = `__fh_${++tempCounter}`;
                      const pairs = hTy.fields.map(f => `${escapeString(f.name)} to ${hTmp}.${ktIdent(f.name)}`).join(", ");
                      const mapExpr = hNullable
                        ? `${tmp}.headers?.let { ${hTmp} -> ${std("linkedMapOf")}<String, String>(${pairs}) }`
                        : `${std("run")} { val ${hTmp} = ${tmp}.headers; ${std("linkedMapOf")}<String, String>(${pairs}) }`;
                      parts.push(`headers = ${mapExpr}`);
                    } else {
                      parts.push(`headers = ${tmp}.headers`);
                    }
                  }
                  if (fieldNames.has("body")) parts.push(`body = ${tmp}.body`);
                  const convert = initNullable
                    ? `(${args[1]})?.let { ${tmp} -> KilnFetchInit(${parts.join(", ")}) }`
                    : `${std("run")} { val ${tmp} = ${args[1]}; KilnFetchInit(${parts.join(", ")}) }`;
                  return `kilnFetch(${args[0]}, ${convert})`;
                }
                return `kilnFetch(${args.join(", ")})`;
              }
              case "fetchText":
                return `${args[0]}.text()`;
              case "fetchJson":
                return `kilnFetchJson(${args[0]}) { __jv -> ${emitKtJsonDecoder(e.typeArgs[0], "__jv", '"$"')} }`;
              case "jsonDecode": {
                const targetTy = e.typeArgs[0] ?? (e.type.kind === "jsonResult" ? e.type.value : { kind: "unknown" as const });
                return `kilnJsonDecode(${args[0]}) { __jv -> ${emitKtJsonDecoder(targetTy, "__jv", '"$"')} }`;
              }
              case "jsonEncode":
              case "JSON.stringify": {
                // JSON.stringify() сегодня понижается через путь jsonEncode (см. анализатор).
                const targetTy = e.typeArgs[0] ?? e.args[0]?.type ?? { kind: "unknown" as const };
                return emitKtJsonEncoder(targetTy, args[0]);
              }
              case "Promise.all":
              case "Promise.race":
              case "Promise.allSettled": {
                const ktFn =
                  e.builtin === "Promise.all"
                    ? "kilnPromiseAll"
                    : e.builtin === "Promise.race"
                      ? "kilnPromiseRace"
                      : "kilnPromiseAllSettled";
                const arg0 = e.args[0];
                const taskElemType = (() => {
                  if (e.builtin === "Promise.all" && e.type.kind === "promise" && e.type.value.kind === "array") {
                    return emitType(e.type.value.element);
                  }
                  if (e.builtin === "Promise.race" && e.type.kind === "promise") {
                    return emitType(e.type.value);
                  }
                  if (e.builtin === "Promise.allSettled" && e.type.kind === "promise" && e.type.value.kind === "array" && e.type.value.element.kind === "settledResult") {
                    return emitType(e.type.value.element.value);
                  }
                  return "Any?";
                })();
                const elems =
                  arg0?.kind === "arrayLiteral"
                    ? arg0.elements.map(el => el.value)
                    : arg0?.kind === "tupleLiteral"
                      ? arg0.elements
                      : null;
                if (elems) {
                  const hasStoredDeferred = elems.some(el => el.kind !== "call");
                  if (hasStoredDeferred) {
                    const defFn = `${ktFn}Deferred`;
                    const defArgs = elems.map(el =>
                      el.kind === "call"
                        ? `kilnLaunchDeferred { ${emitExpr(el, { ...ctx, directAwait: true })} }`
                        : emitExpr(el, { ...ctx, directAwait: false }),
                    );
                    return `${defFn}(${std("listOf")}<kotlinx.coroutines.Deferred<${taskElemType}>>(${defArgs.join(", ")}))`;
                  }
                  const taskLambdas = elems.map(el => `{ ${emitExpr(el, { ...ctx, directAwait: true })} }`);
                  return `${ktFn}(${std("listOf")}<suspend () -> ${taskElemType}>(${taskLambdas.join(", ")}))`;
                }
                if (arg0?.kind === "methodCall" && arg0.receiverKind === "array" && arg0.method === "map" && arg0.args[0]?.kind === "arrowFn") {
                  const arrStr = emitExpr(arg0.object, { ...ctx, directAwait: false });
                  const fnArg = arg0.args[0];
                  const bodyStr = emitArrowBodyInline(fnArg, { ...ctx, directAwait: true });
                  if (fnArg.params.length === 2) {
                    const p0 = uId(fnArg.params[0].name);
                    const p1 = uId(fnArg.params[1].name);
                    return `${ktFn}(${arrStr}.mapIndexed<_, suspend () -> ${taskElemType}> { __idx, ${p0} -> val ${p1} = __idx.toDouble(); { ${bodyStr} } })`;
                  }
                  const p0 = fnArg.params[0] ? uId(fnArg.params[0].name) : "_";
                  return `${ktFn}(${arrStr}.map<_, suspend () -> ${taskElemType}> { ${p0} -> { ${bodyStr} } })`;
                }
                if (arg0?.type.kind === "array" && arg0.type.element.kind === "promise") {
                  return `${ktFn}Deferred(${args[0]})`;
                }
                return `${ktFn}(${args[0]})`;
              }
            }
          }
          const declared = e.callee.kind === "ident" && e.callee.topFunction;
          const callee = e.callee.kind === "ident" && declared ? { ...e.callee, topFunction: false } : e.callee;
          const calleeStr = emitExpr(callee, { ...ctx, directAwait: false });
          // A declared function has Kotlin defaults; a function value takes every argument.
          const passed = declared || calleeType.kind !== "function" ? args : withAbsent(args, calleeType);
          // An async function written at the place of its call: without a declared `suspend` type Kotlin
          // takes the lambda for an ordinary one, which may not suspend.
          if ((e.callee.kind === "arrowFn" || e.callee.kind === "conditional") && fnAsync(e.callee)) {
            const temp = `__iife_${++tempCounter}`;
            return `${std("run")} { val ${temp}: ${emitType(suspendType(e.callee))} = ${calleeStr}; ${temp}(${passed.join(", ")}) }`;
          }
          // `label@{ … }()` Kotlin разбирает как метку на вызове, а не на лямбде.
          const target = e.callee.kind === "arrowFn" ? `(${calleeStr})` : calleeStr;
          const types = e.explicitTypes ? `<${e.typeArgs.map(t => emitType(t)).join(", ")}>` : "";
          return `${target}${e.optionalCall ? "?.invoke" : ""}${types}(${passed.join(", ")})`;
        })();

        if (e.type.kind === "promise" && !ctx.directAwait) {
          return `${ctx.suspending ? "kilnLaunchDeferred" : "kilnLaunchDetached"} { ${callStr} }`;
        }
        return callStr;
      }
      case "methodCall": {
        const obj = emitExpr(e.object, { ...ctx, directAwait: false });
        const dot = e.optional ? "?." : ".";
        const args = e.args.map(a => emitExpr(a, { ...ctx, directAwait: false }));

        // KILN-19a: встроенные приёмники — только через таблицу; молчаливый запасной путь запрещён.
        if (e.builtin !== undefined) {
          if (Object.hasOwn(JS_METHOD_TABLE, e.builtin)) {
            const emit = JS_METHOD_TABLE[e.builtin as JsMethodId];
            // `a?.m()`: хелперы рантайма и составные выражения не принимают null — вызов целиком
            // под `?.let`. map/filter/flatMap ставят `?.` по всей цепочке сами.
            if (e.optional && e.builtin !== "Array.map" && e.builtin !== "Array.filter" && e.builtin !== "Array.flatMap") {
              const receiver = `__opt${++tempCounter}`;
              return `${obj}?.let { ${receiver} -> ${emit(e, receiver, ".", args, ctx)} }`;
            }
            return emit(e, obj, dot, args, ctx);
          }
          throw new Error(`KILN-19a: встроенный ${e.builtin} не описан в таблице методов цели compose`);
        }

        // KILN-19a: финальная строка для встроенных получателей — ошибка вместо молчаливого вывода.
        if (e.receiverKind !== "record" && e.receiverKind !== "dict") {
          throw new Error(`KILN-19a: метод ${e.method} встроенного приёмника (${e.receiverKind}) не описан`);
        }
        // Метод записи — поле-функция: аргументы приводятся к типам его параметров.
        const owner = unwrap(e.object.type);
        const field = owner.kind === "record"
          ? recordFields(owner, recordById.get(owner.id)).find(f => f.name === e.method)
          : undefined;
        const method = field ? unwrap(field.type) : undefined;
        const passed = e.args.map((a, i) => {
          const expected = method?.kind === "function" ? method.params[i]?.type : undefined;
          return expected ? coerce(a, expected, args[i], ctx) : args[i];
        });
        const all = method?.kind === "function" ? withAbsent(passed, method) : passed;
        return `${obj}${dot}${ktIdent(e.method)}${e.optionalCall ? "?.invoke" : ""}(${all.join(", ")})`;
      }
      case "member": {
        const obj = emitExpr(e.object, { ...ctx, directAwait: false });
        const dot = e.optional ? "?." : ".";
        if (e.receiverKind === "dict") return `${obj}${dot}get(${escapeString(e.property)})`;
        if (e.receiverKind === "array" && e.property === "length") return `${obj}${dot}size${dot}toDouble()`;
        if (e.receiverKind === "string" && e.property === "length") return `${obj}${dot}length${dot}toDouble()`;
        if ((e.receiverKind === "map" || e.receiverKind === "set") && e.property === "size") return `${obj}${dot}size${dot}toDouble()`;
        if (e.narrowedRecordName) {
          const typeArgs = e.type.kind === "record" && e.type.typeArgs.length ? `<${e.type.typeArgs.map(a => emitType(a)).join(", ")}>` : "";
          return `(${obj}${dot}${ktIdent(e.property)} as ${typeName(e.type.kind === "record" ? e.type.id : "", e.narrowedRecordName)}${typeArgs})`;
        }
        // У пары и тройки нет size; получатель при этом всё равно вычисляется.
        const holder = e.object.type.kind === "nullable" ? e.object.type.inner : e.object.type;
        if (holder.kind === "tuple" && e.property === "length") return `${obj}${dot}let { ${holder.elements.length}.0 }`;
        return unionField(e, obj) ?? `${obj}${dot}${ktIdent(e.property)}`;
      }
      case "index": {
        const obj = emitExpr(e.object, { ...ctx, directAwait: false });
        const objBase = e.object.type.kind === "nullable" ? e.object.type.inner : e.object.type;
        if (objBase.kind === "tuple" && e.index.kind === "numberLiteral") {
          const dot = e.optional || e.object.type.kind === "nullable" ? "?." : ".";
          if (e.index.value === 0) return `${obj}${dot}first`;
          if (e.index.value === 1) return `${obj}${dot}second`;
          if (e.index.value === 2) return `${obj}${dot}third`;
        }
        if (objBase.kind === "dict") {
          const idx = emitExpr(e.index, { ...ctx, directAwait: false });
          const dot = e.optional || e.object.type.kind === "nullable" ? "?." : ".";
          return `${obj}${dot}get(${idx})`;
        }
        // `value["a-b"]`: the only way to read a field whose name is no identifier.
        if (objBase.kind === "record" && e.index.kind === "stringLiteral") {
          const dot = e.optional || e.object.type.kind === "nullable" ? "?." : ".";
          return `${obj}${dot}${ktIdent(e.index.value)}`;
        }
        const idx = emitExpr(e.index, { ...ctx, directAwait: false });
        const idxInt = e.index.type.kind === "int" ? idx : `(${idx}).toInt()`;
        if (objBase.kind === "array" && (e.safe || e.optional)) {
          // Дробный, отрицательный и NaN индекс — «нет элемента», а не округление.
          const read = e.optional || e.object.type.kind === "nullable"
            ? `${obj}?.let { __items -> kilnArrayGetOrNull(__items, ${idx}) }`
            : `kilnArrayGetOrNull(${obj}, ${idx})`;
          return e.safe === "condition" ? `(${read} == true)` : read;
        }
        if (e.optional) return `${obj}?.getOrNull(${idxInt})`;
        return `${obj}[${idxInt}]`;
      }
      case "objectLiteral": {
        const objType = e.type.kind === "nullable" ? e.type.inner : e.type;
        const fields = e.parts.flatMap(p => p.kind === "field" ? [p] : []);
        const spreads = e.parts.flatMap(p => p.kind === "spread" ? [p.value] : []);
        // Один ведущий spread — прежний короткий вывод; всё остальное — по частям слева направо.
        const spread = spreads.length === 1 && e.parts[0].kind === "spread" && spreads[0].type.kind !== "nullable"
          ? spreads[0]
          : undefined;
        // A computed key is only written by the part-by-part form.
        const general = spreads.length > 0 && !spread || e.parts.some(p => p.kind === "entry");
        if (objType.kind === "dict") {
          const valTy = emitType(objType.value);
          if (general) return emitDictParts(valTy, e.parts, ctx);
          if (spread) {
            const base = emitExpr(spread, { ...ctx, directAwait: false });
            const puts = fields.map(f => `put(${escapeString(f.name)}, ${emitExpr(f.value, { ...ctx, directAwait: false })})`);
            return `${std("LinkedHashMap")}<String, ${valTy}>(${base}).apply { ${puts.join("; ")} }`;
          }
          if (fields.length === 0) return `${std("LinkedHashMap")}<String, ${valTy}>()`;
          const pairs = fields.map(f => `${escapeString(f.name)} to ${emitExpr(f.value, { ...ctx, directAwait: false })}`);
          return `${std("linkedMapOf")}<String, ${valTy}>(${pairs.join(", ")})`;
        }
        const rec = builtOf(e.type, e.recordId);
        const sameRecord = spread && (spread.type.kind !== "record" || objType.kind !== "record" || spread.type.id === objType.id);
        // Конструктор другой записи читает значения в порядке полей: годится только для одного значения.
        if (general || (spread && !sameRecord && fields.length > 1)) return emitRecordParts(e, ctx);
        if (spread) {
          const resultType = e.type.kind === "nullable" ? e.type.inner : e.type;
          const baseType = spread.type.kind === "nullable" ? spread.type.inner : spread.type;
          const differentRecord =
            baseType.kind === "record" && resultType.kind === "record" && baseType.id !== resultType.id;
          if (!differentRecord) {
            // Тот же тип записи — прежний путь copy.
            const base = emitExpr(spread, { ...ctx, directAwait: false });
            const overrides = fields.map(f => `${ktIdent(f.name)} = ${emitExpr(f.value, { ...ctx, directAwait: false })}`);
            return `${base}.copy(${overrides.join(", ")})`;
          }
          // KILN-19a/4: тип результата — другая запись; строим конструктор результата
          // по полям, источник вычисляем один раз (до чтения полей).
          const srcTmp = `__spread${++tempCounter}`;
          const src = emitExpr(spread, { ...ctx, directAwait: false });
          const overrideMap = new Map(fields.map(f => [f.name, emitExpr(f.value, { ...ctx, directAwait: false })]));
          // KILN-19a: поле не в литерале — сохраняем значение из источника, если источник его
          // имеет; null ставится только если поля нет ни в источнике, ни в литерале.
                    const srcFields = new Map((baseType.kind === "record" ? recordFields(baseType, recordById.get(baseType.id)) : []).map(sf => [sf.name, sf.type]));
          const args: string[] = [];
          for (const f of rec?.fields ?? []) {
            if (overrideMap.has(f.name)) args.push(`${ktIdent(f.name)} = ${overrideMap.get(f.name)}`);
            else if (srcFields.has(f.name)) args.push(`${ktIdent(f.name)} = ${widened(`${srcTmp}.${ktIdent(f.name)}`, srcFields.get(f.name), f.type)}`);
            else if (f.optional) args.push(`${ktIdent(f.name)} = null`);
            else args.push(`${ktIdent(f.name)} = ${srcTmp}.${ktIdent(f.name)}`);
          }
          return `${std("run")} { val ${srcTmp} = ${src}; ${typeName(e.recordId, e.recordName)}(${args.join(", ")}) }`;
        }
        const fieldMap = new Map(fields.map(f => {
          const rendered = emitExpr(f.value, { ...ctx, directAwait: false });
          return [f.name, coerce(f.value, rec?.fields.find(r => r.name === f.name)?.type, rendered, ctx)];
        }));
        if (rec) {
          const written = fields.map(f => f.name);
          const rank = (name: string): number => written.includes(name) ? written.indexOf(name) : written.length;
          const declared = fields.every(f => isPureExpr(f.value)) ? rec.fields : [...rec.fields].sort((a, b) => rank(a.name) - rank(b.name));
          const args = declared
            .filter(f => fieldMap.has(f.name) || (!f.optional && rec.discriminantField !== f.name))
            .map(f => {
              const v = fieldMap.get(f.name);
              return v !== undefined ? `${ktIdent(f.name)} = ${v}` : `${ktIdent(f.name)} = null`;
            });
          return `${typeName(rec.id, rec.name)}(${args.join(", ")})`;
        }
        const args = fields.map(f => `${ktIdent(f.name)} = ${emitExpr(f.value, { ...ctx, directAwait: false })}`);
        return `${typeName(e.recordId, e.recordName)}(${args.join(", ")})`;
      }
      case "arrayLiteral": {
        const elemType = e.type.kind === "array" ? emitType(e.type.element) : "Any?";
        if (e.elements.length === 0) return `${std("mutableListOf")}<${elemType}>()`;
        const hasSpread = e.elements.some(el => el.spread);
        if (!hasSpread) {
          const slot = e.type.kind === "array" ? e.type.element : undefined;
          const values = e.elements.map(el => coerce(el.value, slot, emitExpr(el.value, { ...ctx, directAwait: false }), ctx));
          return `${std("mutableListOf")}<${elemType}>(${values.join(", ")})`;
        }
        const parts = e.elements.map(el =>
          el.spread ? `addAll(${emitExpr(el.value, { ...ctx, directAwait: false })})` : `add(${emitExpr(el.value, { ...ctx, directAwait: false })})`,
        );
        return `${std("mutableListOf")}<${elemType}>().apply { ${parts.join("; ")} }`;
      }
      case "tupleLiteral": {
        const els = e.elements.map(el => emitExpr(el, { ...ctx, directAwait: false }));
        if (els.length === 2) return `${std("Pair")}(${els[0]}, ${els[1]})`;
        if (els.length === 3) return `${std("Triple")}(${els[0]}, ${els[1]}, ${els[2]})`;
        return `${std("mutableListOf")}<Any?>(${els.join(", ")})`;
      }
      case "spread": {
        const inner = emitExpr(e.expr, { ...ctx, directAwait: false });
        const elemKind = e.expr.type.kind === "array" ? e.expr.type.element.kind : "unknown";
        if (elemKind === "number") return `*(${inner}).toDoubleArray()`;
        if (elemKind === "int") return `*(${inner}).toIntArray()`;
        if (elemKind === "boolean") return `*(${inner}).toBooleanArray()`;
        return `*(${inner}).toTypedArray()`;
      }
      case "template": {
        const parts: string[] = [];
        for (let i = 0; i < e.quasis.length; i++) {
          if (e.quasis[i].length > 0) parts.push(escapeString(e.quasis[i]));
          if (i < e.expressions.length) {
            const ex = e.expressions[i];
            const rendered = emitExpr(ex, { ...ctx, directAwait: false });
            parts.push(ex.type.kind === "string" ? rendered : `kilnToString(${rendered})`);
          }
        }
        return parts.length ? `(${parts.join(" + ")})` : '""';
      }
      case "arrowFn": {
        const { header, prologue } = lambdaParams(e, ctx);
        const isVoid = !ctx.expectAnyReturn && isVoidReturn(e.returnType);
        if (e.body.kind === "expr") {
          if (isVoid) statementWrites.add(e.body.expr);
          const exprCode = emitExpr(e.body.expr, { ...ctx, directAwait: false, suspending: e.effects.async });
          return `{ ${header} ${prologue}${exprCode}${isVoid ? "; Unit" : ""} }`;
        }
        const label = `kilnFn_${++tempCounter}`;
        // KILN-15-R1: для лямбды с ожидаемым `Any?` (createEffect apply) запоминаем метку;
        // вложенным лямбдам флаг не достаётся — там голый `return` остаётся `return@…`.
        const bodyLines = emitBlockStmtsToString(e.body.statements, {
          ...ctx,
          expectedReturnType: e.returnType,
          suspending: e.effects.async,
          returnLabel: label,
          applyLabel: ctx.expectAnyReturn ? label : undefined,
          expectAnyReturn: false,
        }, "    ");
        const tail = isVoid ? (bodyLines ? "\n    Unit" : "    Unit") : "";
        return `${label}@{ ${header}${prologue && ` ${prologue}`}\n${bodyLines}${tail}\n}`;
      }
      case "newMap":
        return emitCollection("Map", `${emitType(e.keyType)}, ${emitType(e.valueType)}`, e.entries, ctx);
      case "newSet":
        return emitCollection("Set", emitType(e.elementType), e.values, ctx);
      case "newAbortController":
        return "KilnAbortController()";
      case "newError":
        return `KilnError(${emitExpr(e.message, { ...ctx, directAwait: false })})`;
    }
  }

  function isVoidReturn(t: LogicType): boolean {
    return t.kind === "void" || (t.kind === "promise" && t.value.kind === "void");
  }

  function emitArrowBodyInline(fn: Extract<LogicExpr, { kind: "arrowFn" }>, outer: EmitCtx): string {
    const ctx: EmitCtx = { ...outer, expectedReturnType: fn.returnType, suspending: fn.effects.async };
    const isVoid = isVoidReturn(fn.returnType);
    if (fn.body.kind === "expr") {
      if (isVoid) statementWrites.add(fn.body.expr);
      const code = emitExpr(fn.body.expr, ctx);
      return isVoid ? `${std("run")} { ${code}; Unit }` : code;
    }
    const label = `kilnFn_${++tempCounter}`;
    const bodyLines = emitBlockStmtsToString(fn.body.statements, { ...ctx, returnLabel: label }, "    ");
    const tail = isVoid ? (bodyLines ? "\n    Unit" : "    Unit") : "";
    return `run ${label}@{\n${bodyLines}${tail}\n}`;
  }

  function emitBlockStmtsToString(stmts: LogicStmt[], ctx: EmitCtx, indent: string): string {
    const saved = lines.length;
    for (const s of stmts) emitStmt(s, ctx, indent);
    const slice = lines.splice(saved);
    return slice.join("\n");
  }

  function emitStmt(stmt: LogicStmt, ctx: EmitCtx, indent: string): void {
    switch (stmt.kind) {
      case "block":
        if (stmt.once) {
          pushLine(`${indent}${std("remember")} { kilnUi_untrack {`, stmt.span);
          for (const s of stmt.statements) emitStmt(s, ctx, indent + "    ");
          pushLine(`${indent}} }`);
        } else if (stmt.transparent) {
          for (const s of stmt.statements) emitStmt(s, ctx, indent);
        } else {
          pushLine(`${indent}${std("run")} {`, stmt.span);
          for (const s of stmt.statements) emitStmt(s, ctx, indent + "    ");
          pushLine(`${indent}}`);
        }
        break;
      case "declare": {
        const ty = emitType(stmt.type);
        refSymbols.add(stmt.symbolId);
        pushLine(`${indent}var ${uId(stmt.name)}: ${ty} by ${stmt.once ? `${std("remember")}<KilnLater<${ty}>> { KilnLater() }` : `KilnLater<${ty}>()`}`, stmt.span);
        break;
      }
      case "varDecl": {
        if (stmt.generic && stmt.init.kind === "arrowFn" && stmt.init.body.kind === "block") {
          const { params, returnType, effects, body, scopeId } = stmt.init;
          emitFunction({ name: stmt.name, symbolId: stmt.symbolId, exported: false, typeParams: stmt.generic, params,
            returnType, effects, scopeId, body: body.statements, span: stmt.span }, { outer: ctx, indent });
          break;
        }
        if (stmt.assign) {
          const assigned = coerce(stmt.init, stmt.type, emitExpr(stmt.init, { ...ctx, directAwait: false }), ctx);
          pushLine(stmt.once ? `${indent}${std("remember")} { ${uId(stmt.name)} = kilnUi_untrack { ${assigned} }; Unit }`
            : `${indent}${uId(stmt.name)} = ${assigned}`, stmt.span);
          break;
        }
        const kw = stmt.mutable ? "var" : "val";
        const ty = emitType(stmt.type);
        const init = coerce(stmt.init, stmt.type, emitExpr(stmt.init, { ...ctx, directAwait: false }), ctx);
        // `let` установки: ссылка переживает перерисовку, и присваивания из обработчиков не теряются.
        if (stmt.once && stmt.symbolId >= 0) refSymbols.add(stmt.symbolId);
        pushLine(stmt.once
          ? `${indent}${kw} ${uId(stmt.name)}: ${ty} by ${std("remember")}<KilnRef<${ty}>> { KilnRef(kilnUi_untrack { ${init} }) }`
          : `${indent}${kw} ${uId(stmt.name)}: ${ty} = ${init}`, stmt.span);
        break;
      }
      case "expr":
        statementWrites.add(stmt.expr);
        {
          const code = emitExpr(stmt.expr, { ...ctx, directAwait: false });
          pushLine(`${indent}${stmt.once ? `${std("remember")} { kilnUi_untrack { ${code}; Unit } }` : code}`, stmt.span);
        }
        break;
      case "return": {
        const retKw = ctx.returnLabel ? `return@${ctx.returnLabel}` : "return";
        if (stmt.value) {
          if (ctx.expectedReturnType && isVoidReturn(ctx.expectedReturnType) && !(ctx.returnLabel && ctx.returnLabel === ctx.applyLabel)) {
            statementWrites.add(stmt.value);
            pushLine(`${indent}${emitExpr(stmt.value, { ...ctx, directAwait: false })}`, stmt.span);
            pushLine(`${indent}${retKw}`, stmt.span);
          } else {
            const valStr = coerce(
              stmt.value,
              ctx.expectedReturnType,
              emitExpr(stmt.value, { ...ctx, directAwait: false }),
              ctx,
            );
            pushLine(`${indent}${retKw} ${valStr}`, stmt.span);
          }
        } else {
          // KILN-15-R1: голый `return;` в лямбде с ожидаемым `Any?` → `return@… null`
          // (только для самой лямбды apply; вложенные лямбды получают обычный `return@…`).
          const kw = ctx.returnLabel && ctx.returnLabel === ctx.applyLabel ? `${retKw} null` : retKw;
          pushLine(`${indent}${kw}`, stmt.span);
        }
        break;
      }
      case "if": {
        const cond = emitExpr(stmt.condition, { ...ctx, directAwait: false });
        pushLine(`${indent}if (${cond}) {`, stmt.span);
        emitStmtBody(stmt.thenBranch, ctx, indent + "    ");
        if (stmt.elseBranch) {
          pushLine(`${indent}} else {`);
          emitStmtBody(stmt.elseBranch, ctx, indent + "    ");
        }
        pushLine(`${indent}}`);
        break;
      }
      case "switch": {
        const targetStr = stmt.unionSwitch
          ? emitExpr(stmt.unionSwitch.targetExpr, { ...ctx, directAwait: false })
          : emitExpr(stmt.discriminant, { ...ctx, directAwait: false });
        // `when` is not a target of `break`: a jump out of the middle of a branch needs a loop of one pass.
        const cases = stmt.cases.map(c => ({ ...c, statements: withoutTailBreaks(c.statements, stmt.label, true) }));
        const exit = cases.some(c => breaksSwitch(c.statements, stmt.label, false))
          ? stmt.label ?? `__switch${++tempCounter}` : undefined;
        const branchCtx: EmitCtx = exit ? { ...ctx, switchExit: exit, inSwitchLoop: true } : ctx;
        const outer = indent;
        if (exit) {
          pushLine(`${outer}${exit}@ do {`, stmt.span);
          indent = `${outer}    `;
        }
        pushLine(`${indent}when (${targetStr}) {`, stmt.span);
        const branches: { header: string; statements: LogicStmt[]; span: typeof stmt.span }[] = [];
        const pendingPatterns: string[] = [];
        let pendingHasDefault = false;
        for (let ci = 0; ci < cases.length; ci++) {
          const c = cases[ci];
          if (c.test === null) {
            pendingHasDefault = true;
          } else if (stmt.unionSwitch && c.variantRecordName) {
            const pat =
              c.variantRecordName === "KilnSettledFulfilled"
                ? "KilnSettledFulfilled<*>"
                : c.variantRecordName === "KilnJsonOk"
                  ? "KilnJsonOk<*>"
                  : typeName(c.variantRecordId ?? "", c.variantRecordName);
            const genericInvoke = pat === "KilnInvokeResult_ok" || pat === "KilnInvokeResult_error";
            pendingPatterns.push(`is ${pat}${genericInvoke ? "<*>" : ""}`);
          } else {
            pendingPatterns.push(emitExpr(c.test, { ...ctx, directAwait: false }));
          }
          // Group consecutive empty cases into a single Kotlin `when` branch
          if (stmt.cases[ci].statements.length === 0 && ci < cases.length - 1) {
            continue;
          }
          branches.push({ header: pendingHasDefault ? "else" : pendingPatterns.join(", "), statements: c.statements, span: c.span });
          pendingPatterns.length = 0;
          pendingHasDefault = false;
        }
        // Kotlin wants `else` last; JS tries every `case` before `default` wherever it is written.
        for (const branch of [...branches].sort((x, y) => Number(x.header === "else") - Number(y.header === "else"))) {
          pushLine(`${indent}    ${branch.header} -> {`, branch.span);
          for (const s of branch.statements) emitStmt(s, branchCtx, indent + "        ");
          pushLine(`${indent}    }`);
        }
        if (!stmt.unionSwitch && stmt.exhaustive && !stmt.cases.some(c => c.test === null)) {
          pushLine(`${indent}    else -> throw ${std("IllegalStateException")}("Exhaustive switch fell through")`);
        }
        pushLine(`${indent}}`);
        if (exit) pushLine(`${outer}} while (false)`);
        break;
      }
      case "while": {
        const cond = emitExpr(stmt.condition, { ...ctx, directAwait: false });
        const loop = loopLabel(stmt);
        const lbl = loop ? `${loop}@ ` : "";
        pushLine(`${indent}${lbl}while (${cond}) {`, stmt.span);
        emitStmtBody(stmt.body, loopContext(ctx, loop), indent + "    ");
        pushLine(`${indent}}`);
        break;
      }
      case "for": {
        const id = ++tempCounter;
        // JS gives `let` of a `for` a scope of its own; Kotlin needs a block when the name is taken around it.
        const outer = indent;
        const inits = !stmt.init ? [] : stmt.init.kind === "block" ? stmt.init.statements : [stmt.init];
        const declared = inits.flatMap(item => item.kind === "varDecl" ? [item] : []);
        const block = declared.some(d => nameTaken(d.symbolId));
        if (block) {
          pushLine(`${outer}${std("run")} {`, stmt.span);
          indent = `${outer}    `;
        }
        const firstFlag = `__first_${id}`;
        if (stmt.init) emitStmt(stmt.init, ctx, indent);
        pushLine(`${indent}var ${firstFlag} = true`, stmt.span);
        const loop = loopLabel(stmt);
        const lbl = loop ? `${loop}@ ` : "";
        pushLine(`${indent}${lbl}while (true) {`, stmt.span);
        if (stmt.update) {
          for (const item of stmt.update) statementWrites.add(item);
          pushLine(`${indent}    if (!${firstFlag}) { ${stmt.update.map(item => emitExpr(item, { ...ctx, directAwait: false })).join("; ")} }`);
        }
        pushLine(`${indent}    ${firstFlag} = false`);
        if (stmt.condition) {
          pushLine(`${indent}    if (!(${emitExpr(stmt.condition, { ...ctx, directAwait: false })})) break`);
        }
        let bodyCtx = ctx;
        // The copy of the iteration goes back to the variable of the loop, however the body is left.
        const copyBack: string[] = [];
        const renames = new Map(ctx.renames);
        for (const d of declared.filter(item => capturedSymbols.has(item.symbolId))) {
          // Per-iteration closure binding matching JS `for (let i = ...)`
          const iterVar = `__iter_${ktSafeSuffix(d.name)}_${id}`;
          pushLine(`${indent}    var ${iterVar}: ${emitType(d.type)} = ${uId(d.name)}`);
          renames.set(d.symbolId, iterVar);
          bodyCtx = { ...ctx, renames };
          if (assigns(stmt.body, d.symbolId)) copyBack.push(`${uId(d.name)} = ${iterVar}`);
        }
        const restore = copyBack.length > 0;
        if (restore) pushLine(`${indent}    try {`);
        emitStmtBody(stmt.body, loopContext(bodyCtx, loop), indent + (restore ? "        " : "    "));
        if (restore) pushLine(`${indent}    } finally { ${copyBack.join("; ")} }`);
        pushLine(`${indent}}`);
        if (block) pushLine(`${outer}}`);
        break;
      }
      case "forOf": {
        const iter = emitExpr(stmt.iterable, { ...ctx, directAwait: false });
        const loop = loopLabel(stmt);
        const lbl = loop ? `${loop}@ ` : "";
        if (stmt.binding.kind === "ident") {
          if (stmt.binding.mutable) {
            const rawVar = `__raw_${ktSafeSuffix(stmt.binding.name)}_${++tempCounter}`;
            pushLine(`${indent}${lbl}for (${rawVar} in ${iter}) {`, stmt.span);
            pushLine(`${indent}    var ${uId(stmt.binding.name)}: ${emitType(stmt.binding.type)} = ${rawVar}`);
          } else {
            pushLine(`${indent}${lbl}for (${uId(stmt.binding.name)} in ${iter}) {`, stmt.span);
          }
        } else {
          const reassigned = collectReassigned(stmt.body);
          const m1 = reassigned.has(stmt.binding.first.symbolId);
          const m2 = reassigned.has(stmt.binding.second.symbolId);
          if (m1 || m2) {
            const raw1 = m1 ? `__raw_${ktSafeSuffix(stmt.binding.first.name)}_${++tempCounter}` : uId(stmt.binding.first.name);
            const raw2 = m2 ? `__raw_${ktSafeSuffix(stmt.binding.second.name)}_${++tempCounter}` : uId(stmt.binding.second.name);
            pushLine(`${indent}${lbl}for ((${raw1}, ${raw2}) in ${iter}) {`, stmt.span);
            if (m1) pushLine(`${indent}    var ${uId(stmt.binding.first.name)}: ${emitType(stmt.binding.first.type)} = ${raw1}`);
            if (m2) pushLine(`${indent}    var ${uId(stmt.binding.second.name)}: ${emitType(stmt.binding.second.type)} = ${raw2}`);
          } else {
            pushLine(
              `${indent}${lbl}for ((${uId(stmt.binding.first.name)}, ${uId(stmt.binding.second.name)}) in ${iter}) {`,
              stmt.span,
            );
          }
        }
        // A mutable binding is a `var` of the body, which may declare the same name again.
        const redeclared = stmt.binding.kind === "ident" && stmt.binding.mutable && declares(stmt.body, stmt.binding.name);
        if (redeclared) pushLine(`${indent}    ${std("run")} {`);
        emitStmtBody(stmt.body, loopContext(ctx, loop), indent + (redeclared ? "        " : "    "));
        if (redeclared) pushLine(`${indent}    }`);
        pushLine(`${indent}}`);
        break;
      }
      case "try": {
        pushLine(`${indent}try {`, stmt.span);
        for (const s of stmt.tryBlock) emitStmt(s, ctx, indent + "    ");
        if (stmt.catchClause) {
          const catchVar = `__kiln_e_${++tempCounter}`;
          pushLine(`${indent}} catch (${catchVar}: Throwable) {`, stmt.catchClause.span);
          pushLine(`${indent}    if (${catchVar} is CancellationException) throw ${catchVar}`);
          if (stmt.catchClause.paramName) {
            const catchReassigned = stmt.catchClause.paramSymbolId !== undefined &&
              collectReassigned(stmt.catchClause.body).has(stmt.catchClause.paramSymbolId);
            const catchKw = catchReassigned ? "var" : "val";
            pushLine(
              `${indent}    ${catchKw} ${uId(stmt.catchClause.paramName)}: Any? = if (${catchVar} is KilnThrownException) ${catchVar}.value else kilnWrapHostError(${catchVar})`,
            );
          }
          for (const s of stmt.catchClause.body) emitStmt(s, ctx, indent + "    ");
        }
        if (stmt.finallyBlock) {
          pushLine(`${indent}} finally {`);
          for (const s of stmt.finallyBlock) emitStmt(s, ctx, indent + "    ");
        }
        pushLine(`${indent}}`);
        break;
      }
      case "throw":
        pushLine(`${indent}throw KilnThrownException(${emitExpr(stmt.value, { ...ctx, directAwait: false })})`, stmt.span);
        break;
      case "break": {
        const target = stmt.label ?? ctx.switchExit;
        pushLine(target ? `${indent}break@${target}` : `${indent}break`, stmt.span);
        break;
      }
      case "continue": {
        // Inside the loop of a `switch` a bare `continue` would leave the switch, not turn the loop.
        const target = stmt.label ?? (ctx.inSwitchLoop ? ctx.loopLabel : undefined);
        pushLine(target ? `${indent}continue@${target}` : `${indent}continue`, stmt.span);
        break;
      }
    }
  }

  /** Whether the block of a body declares the name itself, not in a block inside it. */
  function declares(body: LogicStmt, name: string): boolean {
    return body.kind === "block" && body.statements.some(s => s.kind === "block" && s.transparent
      ? declares(s, name)
      : (s.kind === "varDecl" || s.kind === "declare") && s.name === name);
  }

  /**
   * Whether another declaration of this name is in the function of the symbol or around it: a `var` of Kotlin
   * would clash with it or hide it from the code after the loop.
   */
  function nameTaken(symbolId: number): boolean {
    const own = mod.symbols[symbolId];
    if (!own) return false;
    const parent = (id: number): number | null => mod.scopes[id]?.parentId ?? null;
    const path = (id: number | null): number[] => id === null ? [] : [id, ...path(parent(id))];
    const around = path(own.scopeId);
    const fn = around.find(id => mod.scopes[id].kind === "function") ?? own.scopeId;
    return mod.symbols.some(other => other.id !== symbolId && other.name === own.name &&
      (around.includes(other.scopeId) || path(other.scopeId).includes(fn)));
  }

  /** A loop needs a name of its own when a `continue` for it stands inside the loop of a `switch`. */
  function loopLabel(loop: Extract<LogicStmt, { kind: "while" | "for" | "forOf" }>): string | undefined {
    return loop.label ?? (continuesThroughSwitch([loop.body], false) ? `__loop${++tempCounter}` : undefined);
  }

  const loopContext = (ctx: EmitCtx, label: string | undefined): EmitCtx =>
    ({ ...ctx, loopLabel: label, switchExit: undefined, inSwitchLoop: false });

  function emitStmtBody(stmt: LogicStmt, ctx: EmitCtx, indent: string): void {
    if (stmt.kind === "block") {
      for (const s of stmt.statements) emitStmt(s, ctx, indent);
    } else {
      emitStmt(stmt, ctx, indent);
    }
  }

  // Header
  pushLine(`@file:Suppress("UNUSED_VARIABLE", "UNUSED_PARAMETER", "REDUNDANT_ELSE_IN_WHEN", "USELESS_CAST", "NAME_SHADOWING", "UNREACHABLE_CODE")`);
  pushLine(`package ${packageName}`);
  pushLine("");
  pushLine("import app.kiln.logic.*");
  pushLine("import kotlinx.coroutines.CancellationException");
  pushLine("import kotlinx.coroutines.async");
  pushLine("import kotlinx.coroutines.coroutineScope");
  for (const entry of new Set(options.fragments?.imports ?? [])) pushLine(`import ${entry}`);
  // KILN-32: свои хуки и значения уровня модуля пользуются рантаймом интерфейса.
  if (!options.fragments) {
    const uses = JSON.stringify(mod, (key, value) => key === "symbols" || key === "scopes" ? undefined : value as unknown);
    const reexportsComposable = mod.exports.some(exp => exp.names.some(n => n.fnSignature?.composable));
    if (mod.reactive || reexportsComposable || /"Kiln(Ui(QueryResult|InfiniteQueryResult|Navigator|RouteContext)|ElementRef|KeyEvent)"/.test(uses)) {
      pushLine("import app.kiln.runtime.*");
      pushLine("import androidx.compose.runtime.*");
      if (uses.includes('"useTranslation"')) pushLine(`import ${options.contractsPackage ?? "kiln.generated.contracts"}.*`);
    }
  }
  for (const imp of mod.imports) {
    // KILN-19a/1: .tsx-импорты, которые являются логическими модулями (компонент-лесс файлы),
    // эмитит emitComposeUi (механизм 1) через uiPackage; здесь пропускаем, чтобы не дублировать.
    if (options.skipImportFiles?.has(imp.resolvedFile ?? "")) continue;
    if (imp.kind === "local" && imp.resolvedFile) {
      const pkg = importPackage(imp.resolvedFile);
      pushLine(`import ${pkg}.*`);
      // Types are named with their package where they are used, and are not imported.
      for (const n of imp.names) {
        const isType = n.isTypeOnly || (mod.foreign?.types ?? []).some(t => t.name === n.imported);
        if (n.imported !== n.local && !isType) pushLine(`import ${pkg}.${ktValueName(n.imported)} as ${uId(n.local)}`);
      }
    }
  }
  pushLine("");

  // Sealed interfaces (discriminated unions)
  for (const u of mod.unions) {
    emitUnion(u);
    pushLine("");
  }

  // Data classes (records & union variants)
  for (const r of mod.records) {
    emitRecord(r);
    pushLine("");
  }

  // Top-level vars
  for (const v of mod.vars) {
    const kw = v.mutable ? "var" : "val";
    const ty = emitType(v.type);
    const topCtx: EmitCtx = { renames: new Map(), inCoroutineScope: false };
    const init = coerce(v.init, v.type, emitExpr(v.init, topCtx), topCtx);
    // KILN-19a/6: константы и стрелки верхнего уровня .tsx без export — private, как функции.
    // Временные переменные деструктуризации наружу не видны ни в каком файле.
    // Контекст читают и проверяют компоненты других файлов через свои хуки.
    const context = v.init.kind === "call" && v.init.callee.kind === "ident" && v.init.callee.name === "kilnUi_createContext";
    const visibility = !context && !v.exported && (mod.file.endsWith(".tsx") || v.name.startsWith("__kiln_")) ? "private " : "";
    pushLine(`${visibility}${kw} ${uId(v.name)}: ${ty} = ${init}`, v.span);
  }
  if (mod.vars.length) pushLine("");

  // Top-level functions
  for (const fn of mod.functions) {
    emitFunction(fn);
    pushLine("");
  }

  // Re-exports (forwarding declarations)
  for (const exp of mod.exports) {
    const targetPkg = exp.resolvedFile ? `${importPackage(exp.resolvedFile)}.` : "";
    for (const n of exp.names) {
      if (n.targetKind === "type") {
        const tps = n.typeParams?.length ? emitTypeParams(n.typeParams) : "";
        const tpNames = n.typeParams?.length ? `<${n.typeParams.map(tp => ktTypeParam(tp.name)).join(", ")}>` : "";
        if (targetPkg || n.exported !== n.local) {
          // `import { A as B } …; export { B as C }`: the alias names the type where it is declared.
          const imported = targetPkg ? undefined : mod.imports.flatMap(imp => imp.kind === "local" && imp.resolvedFile
            ? imp.names.filter(name => name.local === n.local).map(name => `${packageOf(imp.resolvedFile!)}.${ktProgramType(name.imported)}`) : [])[0];
          pushLine(`typealias ${ktProgramType(n.exported)}${tps} = ${imported ?? `${targetPkg}${ktProgramType(n.local)}`}${tpNames}`, exp.span);
        }
      } else if (n.targetKind === "function" && n.fnSignature) {
        const imported = targetPkg ? undefined : mod.imports.flatMap(imp => imp.kind === "local" && imp.resolvedFile
          ? imp.names.filter(name => name.local === n.local).map(name => ({ pkg: `${importPackage(imp.resolvedFile!)}.`, name: name.imported })) : [])[0];
        if (!targetPkg && !imported && n.exported === n.local) continue;
        const sig = n.fnSignature;
        const suspendKw = sig.async ? "suspend " : "";
        const tps = emitTypeParams(sig.typeParams);
        const tpSpace = tps ? `${tps} ` : "";
        const params = sig.params
          .map(p => {
            if (p.rest) {
              const elemTy = p.type.kind === "array" ? emitType(p.type.element) : "Any?";
              return `vararg ${ktValueName(p.name)}: ${elemTy}`;
            }
            return `${ktValueName(p.name)}: ${p.optional ? ktNullableType(emitType(p.type), p.type) : emitType(p.type)}${p.optional ? " = null" : ""}`;
          })
          .join(", ");
        const callArgs = sig.params.map(p => (p.rest ? `*${ktValueName(p.name)}` : ktValueName(p.name))).join(", ");
        const retTy = emitType(sig.returnType, true);
        const target = imported ? `${imported.pkg}${ktValueName(imported.name)}` : `${targetPkg}${ktValueName(n.local)}`;
        if (sig.composable) pushLine(sig.returnType.kind === "void" ? "@Composable\n@NonRestartableComposable" : "@Composable");
        pushLine(
          `${suspendKw}fun ${tpSpace}${ktValueName(n.exported)}(${params}): ${retTy} = ${target}(${callArgs})`,
          exp.span,
        );
      } else if (n.targetKind === "var" && n.varType) {
        const imported = targetPkg ? undefined : mod.imports.flatMap(imp => imp.kind === "local" && imp.resolvedFile
          ? imp.names.filter(name => name.local === n.local).map(name => ({ pkg: `${importPackage(imp.resolvedFile!)}.`, name: name.imported })) : [])[0];
        if (!targetPkg && !imported && n.exported === n.local) continue;
        const target = imported ? `${imported.pkg}${ktValueName(imported.name)}` : `${targetPkg}${ktValueName(n.local)}`;
        pushLine(`val ${ktValueName(n.exported)}: ${emitType(n.varType)} get() = ${target}`, exp.span);
      }
    }
    if (exp.names.length) pushLine("");
  }

  function emitUnion(u: LogicUnionDecl): void {
    const tps = emitTypeParams(u.typeParams);
    const firstVariant = u.variants[0] ? recordById.get(u.variants[0].recordId) : undefined;
    const discField = firstVariant?.fields.find(f => f.name === u.discriminant);
    const discType = discField ? emitType(discField.type) : "String";
    pushLine(`sealed interface ${ktProgramType(u.name)}${tps} {`, u.span);
    pushLine(`    val ${ktIdent(u.discriminant)}: ${discType}`);
    pushLine("}");
  }

  function emitRecord(r: LogicRecordDecl): void {
    const parentUnion = r.unionId ? unionById.get(r.unionId) : undefined;
    const effectiveTps = r.typeParams.length > 0 ? r.typeParams : (parentUnion?.typeParams ?? []);
    const tps = emitTypeParams(effectiveTps);
    const parentTpArgs = parentUnion?.typeParams.length
      ? `<${parentUnion.typeParams.map(tp => ktTypeParam(tp.name)).join(", ")}>`
      : "";
    const superClause = r.unionId ? ` : ${typeName(r.unionId, parentUnion?.name ?? r.unionId)}${parentTpArgs}` : "";
    if (r.fields.length === 0) {
      pushLine(`class ${ktProgramType(r.name)}${tps}${superClause} {`, r.span);
      pushLine(`    override fun equals(other: Any?): Boolean = other is ${ktProgramType(r.name)}`);
      pushLine("    override fun hashCode(): Int = 0");
      pushLine("}");
      return;
    }
    pushLine(`data class ${ktProgramType(r.name)}${tps}(`, r.span);
    for (let i = 0; i < r.fields.length; i++) {
      const f = r.fields[i];
      const isDisc = r.discriminantField === f.name;
      const overrideKw = isDisc ? "override " : "";
      const rawTy = emitType(f.type);
      const ty = f.optional ? ktNullableType(rawTy, f.type) : rawTy;
      let def = "";
      if (isDisc && r.discriminantValue !== undefined) {
        if (typeof r.discriminantValue === "string") def = ` = ${escapeString(r.discriminantValue)}`;
        else if (typeof r.discriminantValue === "number") def = ` = ${formatDoubleLiteral(r.discriminantValue)}`;
        else def = ` = ${r.discriminantValue ? "true" : "false"}`;
      } else if (f.optional) {
        def = " = null";
      }
      const comma = i < r.fields.length - 1 ? "," : "";
      pushLine(`    ${overrideKw}val ${ktIdent(f.name)}: ${ty}${def}${comma}`);
    }
    pushLine(`)${superClause}`);
  }

  function emitFunction(fn: LogicFunctionDecl, local?: { outer: EmitCtx; indent: string }): void {
    const indent = local?.indent ?? "";
    const suspendKw = fn.effects.async ? "suspend " : "";
    const tps = emitTypeParams(fn.typeParams);
    const tpSpace = tps ? `${tps} ` : "";
    const reassigned = collectReassigned(fn.body);
    const paramPrologue: string[] = [];
    const params = fn.params
      .map(p => {
        if (p.rest) {
          const elemTy = p.type.kind === "array" ? emitType(p.type.element) : "Any?";
          const rawName = `__rest_${ktSafeSuffix(p.name)}`;
          const kw = reassigned.has(p.symbolId) ? "var" : "val";
          paramPrologue.push(`${kw} ${uId(p.name)}: MutableList<${elemTy}> = ${rawName}.toMutableList()`);
          return `vararg ${rawName}: ${elemTy}`;
        }
        if (p.defaultValue) {
          const ty = emitType(p.type);
          const nullTy = ktNullableType(ty, p.type);
          const rawName = `__p_${ktSafeSuffix(p.name)}`;
          const defExpr = emitExpr(p.defaultValue, { renames: local?.outer.renames ?? new Map(), inCoroutineScope: false });
          paramPrologue.push(`var ${uId(p.name)}: ${ty} = ${rawName} ?: (${defExpr})`);
          return `${rawName}: ${nullTy} = null`;
        }
        const ty = p.optional ? ktNullableType(emitType(p.type), p.type) : emitType(p.type);
        const def = p.optional ? " = null" : "";
        if (reassigned.has(p.symbolId)) {
          const rawName = `__p_${ktSafeSuffix(p.name)}`;
          paramPrologue.push(`var ${uId(p.name)}: ${ty} = ${rawName}`);
          return `${rawName}: ${ty}${def}`;
        }
        return `${uId(p.name)}: ${ty}${def}`;
      })
      .join(", ");
    const retType = emitType(fn.returnType, true);
    // KILN-19a/5: функции верхнего уровня .tsx без export — private (рядом с экраном).
    const visibility = !local && mod.file.endsWith(".tsx") && !fn.exported ? "private " : "";
    // Хук без результата был бы пропускаемым composable со своей областью пересборки, а не частью компонента.
    if (fn.composable) pushLine(fn.returnType.kind === "void" ? "@Composable\n@NonRestartableComposable" : "@Composable");
    pushLine(`${indent}${visibility}${suspendKw}fun ${tpSpace}${uId(fn.name)}(${params}): ${retType} {`, fn.span);
    for (const line of paramPrologue) pushLine(`${indent}    ${line}`);
    if (fn.timers) pushLine(`    val __kiln_timers = ${std("rememberKilnTimers")}()`);
    if (!local) ownTimers = Boolean(fn.timers);
    const ctx: EmitCtx = { renames: local?.outer.renames ?? new Map(), inCoroutineScope: false, expectedReturnType: fn.returnType,
      suspending: fn.effects.async };
    for (const s of fn.body) emitStmt(s, ctx, `${indent}    `);
    if (!local) ownTimers = false;
    pushLine(`${indent}}`);
  }

  const fragmentContext: EmitCtx = { renames: new Map(), inCoroutineScope: false };
  options.fragments?.render({
    line: pushLine,
    position: () => lines.length,
    mentions: (name, from) => { const word = new RegExp(`\\b${name}\\b`); return lines.slice(from).some(text => word.test(text)); },
    edit: (at, change) => { lines[at] = change(lines[at]); },
    remove: at => { lines.splice(at, 1); },
    text: from => lines.slice(from),
    mark: () => {
      const written = lines.length, mapped = mappings.length, spans = authoredSpans.length, temps = tempCounter;
      return () => {
        lines.length = written;
        mappings.length = mapped;
        authoredSpans.length = spans;
        tempCounter = temps;
      };
    },
    expression: (expr, expected) => outsideComposition(expr, coerce(expr, expected, emitExpr(expr, fragmentContext), fragmentContext)),
    type: emitType,
    handler: (expr, params, direct = false) => outsideComposition(expr, handlerValue(expr, params, direct, fragmentContext)),
    asyncBranches: expr => asyncBranches(expr, fragmentContext),
    statement: (stmt, indent) => emitStmt(stmt, fragmentContext, indent),
  });

  /** Чужие типы и классы форм записей: файл импортирует те, что называет, каждый один раз. */
  function importUsed(code: string): string {
    const needed = [...[...typeImports].sort(), ...[...new Set(code.match(shapeNames) ?? [])].sort().map(name => `import ${SHAPES_PACKAGE}.${name}`)];
    const output = code.split("\n");
    const added = [...new Set(needed)].filter(line => !output.includes(line));
    if (!added.length) return code;
    const at = output.findLastIndex(line => line.startsWith("import ")) + 1 || 1;
    output.splice(at, 0, ...added);
    for (const mapping of mappings) {
      if (mapping.kotlinLine <= at) continue;
      mapping.kotlinLine += added.length;
      if (mapping.kotlinEndLine !== undefined) mapping.kotlinEndLine += added.length;
    }
    return output.join("\n");
  }

  const code = importUsed(finishCode());
  return {
    fileName,
    packageName,
    code,
    sourceMap: {
      version: 1,
      packageName,
      generatedFile: fileName,
      mappings,
    },
  };
}
