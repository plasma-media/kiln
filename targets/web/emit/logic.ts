import { posix } from "node:path";
import { outputName } from "@plasma-media/kiln-core/ir";
import type {
  LogicExpr,
  LogicFunctionDecl,
  LogicModule,
  LogicStmt,
} from "@plasma-media/kiln-core/logic";

type MethodCallNode = Extract<LogicExpr, { kind: "methodCall" }>;
import { buildSourceMapV3, isPureExpr, offsetToLineCol, fieldOrder, recordFields, type JsCallId, type LogicType, type JsMethodId, type LineMapping, type SourceMapV3 } from "@plasma-media/kiln-core/logic";

export interface JsEmitResult {
  fileName: string;
  code: string;
  sourceMap: SourceMapV3;
}

export function jsFileNameForModule(file: string): string {
  return outputName(file).replace(/\.(?:[cm]?ts|tsx)$/, ".mjs");
}

/** Импорты и переэкспорты копии исходника `.tsx` без компонентов: те же переходы между выходами. */
/** Куда веб кладёт модуль, скопированный из исходника: `.tsx` и модули с хуками (KILN-32). */
const copied = (file: string, reactive?: ReadonlySet<string>) => file.endsWith(".tsx") || Boolean(reactive?.has(file));

export function copiedSourceEdits(mod: LogicModule, source: string, reactive?: ReadonlySet<string>):
    { start: number; end: number; text: string }[] {
  // Правки свёртки уже могли переписать оператор целиком: тогда путь меняется в их тексте.
  const edits = (mod.sourceEdits ?? []).map(edit => ({ ...edit }));
  const from = `dom/ui/${outputName(mod.file)}`;
  const references = [
    ...mod.imports.filter(item => item.kind === "local"),
    ...mod.exports.filter(item => item.specifier),
  ];
  for (const { specifier, resolvedFile, span } of references) {
    if (!specifier || !resolvedFile) continue;
    const target = copied(resolvedFile, reactive) ? `dom/ui/${outputName(resolvedFile)}`
      : `dom/logic/${jsFileNameForModule(resolvedFile)}`;
    const authored = posix.join(posix.dirname(from), specifier);
    if (specifier.startsWith(".") && (authored === target || `${authored}.tsx` === target)) continue;
    let path = posix.relative(posix.dirname(from), target);
    if (!path.startsWith(".")) path = `./${path}`;
    const rewritten = edits.find(edit => edit.start <= span.start && edit.end >= span.end);
    if (rewritten) {
      rewritten.text = rewritten.text.replace(JSON.stringify(specifier), JSON.stringify(path));
      continue;
    }
    const statement = source.slice(span.start, span.end);
    const quote = Math.max(statement.lastIndexOf(`"${specifier}"`), statement.lastIndexOf(`'${specifier}'`));
    if (quote >= 0) edits.push({ start: span.start + quote, end: span.start + quote + specifier.length + 2, text: JSON.stringify(path) });
  }
  return edits;
}

/**
 * Что писать в `from` вместо `specifier`. Авторский текст остаётся, когда он и в выводе ведёт
 * к нужному файлу; псевдоним `paths` и переход в другую папку заменяются путём между выходами.
 */
export function moduleSpecifier(from: string, specifier: string, target: string | null, reactive?: ReadonlySet<string>): string {
  const spec = specifier.replace(/\.(?:[cm]?ts|tsx)$/, ".mjs");
  const authored = spec.endsWith(".mjs") ? spec : `${spec}.mjs`;
  if (!target) return authored;
  const source = `dom/logic/${jsFileNameForModule(from)}`;
  const file = copied(target, reactive) ? `dom/ui/${outputName(target)}` : `dom/logic/${jsFileNameForModule(target)}`;
  if (specifier.startsWith(".") && posix.join(posix.dirname(source), authored) === file) return authored;
  const path = posix.relative(posix.dirname(source), file);
  return path.startsWith(".") ? path : `./${path}`;
}

export function emitJsModule(
  mod: LogicModule,
  options: {
    runtimeImport?: string;
    /** Where `untrack` and `flush` come from; `solid-js` of the application. */
    solidImport?: string;
    fileName?: string;
    sourcePath?: string;
    sourceContent?: string;
    reactive?: ReadonlySet<string>;
  } = {},
): JsEmitResult {
  const runtimeImport = options.runtimeImport ?? "@plasma-media/kiln-runtime-web";
  const fileName = options.fileName ?? jsFileNameForModule(mod.file);
  const sourcePath = options.sourcePath ?? mod.file;

  const lines: string[] = [];
  const mappings: LineMapping[] = [];
  const usedHelpers = new Set<string>();
  const usedSolid = new Set<string>();
  const solid = (name: "untrack" | "flush"): string => imported(usedSolid, name);
  // Every name the module imports for itself is taken under an alias: `__kiln` is closed to
  // the author (KLOG0029), so no name of theirs can hide it.
  function imported(into: Set<string>, name: string): string {
    into.add(name);
    return `__kiln_${name}`;
  }
  // A global is not imported: it is taken aside only where the module has the name for itself.
  const bound = new Set([...mod.symbols.map(s => s.name), ...mod.functions.map(f => f.name), ...mod.vars.map(v => v.name),
    ...mod.imports.flatMap(i => i.names.map(n => n.local))]);
  const takenGlobals = new Set<string>();
  const global = (name: string): string => bound.has(name) ? imported(takenGlobals, name) : name;
  const recordById = new Map(mod.records.map(r => [r.id, r]));
  const mayBeOmitted = (holder: LogicType, property: string): boolean => {
    const type = holder.kind === "nullable" ? holder.inner : holder;
    if (type.kind === "record") {
      return recordFields(type, recordById.get(type.id)).some(f => f.name === property && f.optional);
    }
    return type.kind === "union" && mod.unions.some(u => u.id === type.id &&
      u.variants.some(v => recordById.get(v.recordId)?.fields.some(f => f.name === property && f.optional)));
  };
  const unionById = new Map(mod.unions.map(u => [u.id, u]));
  const fnInfoByName = new Map(
    mod.functions.map(f => [f.name, { paramCount: f.params.length, hasRest: f.params.some(p => p.rest) }]),
  );
  let tempCounter = 0;
  let mlCounter = 0;
  const mlBlocks = new Map<number, LineMapping[]>();
  let inAsyncFn = false;

  function emitJsJsonDecoder(t: import("@plasma-media/kiln-core/logic").LogicType, vExpr: string, pathExpr: string): string {
    switch (t.kind) {
      case "string":
        return `${helper("kilnJsonExpectString")}(${vExpr}, ${pathExpr})`;
      case "number":
        return `${helper("kilnJsonExpectNumber")}(${vExpr}, ${pathExpr})`;
      case "int":
        return `${helper("kilnJsonExpectInt")}(${vExpr}, ${pathExpr})`;
      case "boolean":
        return `${helper("kilnJsonExpectBoolean")}(${vExpr}, ${pathExpr})`;
      case "null":
        return `(${vExpr} === null ? null : (() => { throw new ${helper("KilnJsonValidationError")}(\`expected_null:\${${pathExpr}}\`); })())`;
      case "literal":
        return `${helper("kilnJsonExpectLiteral")}(${vExpr}, ${JSON.stringify(t.value)}, ${pathExpr})`;
      case "literalUnion": {
        const tmp = `__jlu_${++tempCounter}`;
        const checkFn = t.base === "string" ? helper("kilnJsonExpectString") : t.base === "number" ? helper("kilnJsonExpectNumber") : helper("kilnJsonExpectBoolean");
        const allowed = JSON.stringify(t.values);
        return `((${tmp}) => { if (!${allowed}.includes(${tmp})) throw new ${helper("KilnJsonValidationError")}(\`expected_literal:\${${pathExpr}}\`); return ${tmp}; })(${checkFn}(${vExpr}, ${pathExpr}))`;
      }
      case "nullable": {
        const tmp = `__jn_${++tempCounter}`;
        return `((${tmp}) => (${tmp} === null ? null : ${emitJsJsonDecoder(t.inner, tmp, pathExpr)}))(${vExpr})`;
      }
      case "array": {
        const elVar = `__je_${++tempCounter}`;
        const pVar = `__jp_${++tempCounter}`;
        return `${helper("kilnJsonExpectArray")}(${vExpr}, ${pathExpr}, (${elVar}, ${pVar}) => ${emitJsJsonDecoder(t.element, elVar, pVar)})`;
      }
      case "dict": {
        const elVar = `__jd_${++tempCounter}`;
        const pVar = `__jp_${++tempCounter}`;
        return `${helper("kilnJsonExpectDict")}(${vExpr}, ${pathExpr}, (${elVar}, ${pVar}) => ${emitJsJsonDecoder(t.value, elVar, pVar)})`;
      }
      case "record": {
        const rec = recordById.get(t.id);
        const order = fieldOrder(t, rec);
        const fieldMap = new Map(recordFields(t, rec).map(f => [f.name, f]));
        const objVar = `__jo_${++tempCounter}`;
        const props = order.map(name => {
          const f = fieldMap.get(name)!;
          const fPath = `(${pathExpr} + ${JSON.stringify("." + name)})`;
          if (f.optional) {
            const innerTy = f.type.kind === "nullable" ? f.type.inner : f.type;
            const fTmp = `__jf_${++tempCounter}`;
            return `${JSON.stringify(name)}: ((${fTmp}) => (${fTmp} === undefined || ${fTmp} === null ? null : ${emitJsJsonDecoder(innerTy, fTmp, fPath)}))(${objVar}[${JSON.stringify(name)}])`;
          }
          const rawField = `${helper("kilnJsonExpectField")}(${objVar}, ${JSON.stringify(name)}, ${fPath})`;
          return `${JSON.stringify(name)}: ${emitJsJsonDecoder(f.type, rawField, fPath)}`;
        });
        return `((${objVar}) => ({ ${props.join(", ")} }))(${helper("kilnJsonExpectObject")}(${vExpr}, ${pathExpr}))`;
      }
      case "union": {
        const u = unionById.get(t.id);
        if (!u) return `(() => { throw new ${helper("KilnJsonValidationError")}(\`unknown_variant:\${${pathExpr}}\`); })()`;
        const objVar = `__ju_${++tempCounter}`;
        const tagVar = `__jt_${++tempCounter}`;
        const discPath = `(${pathExpr} + ${JSON.stringify("." + u.discriminant)})`;
        const firstTag = u.variants[0]?.tagValue;
        const expectTag =
          typeof firstTag === "string"
            ? helper("kilnJsonExpectString")
            : typeof firstTag === "number"
              ? helper("kilnJsonExpectNumber")
              : helper("kilnJsonExpectBoolean");
        const branches = u.variants
          .map(v => {
            const rec = recordById.get(v.recordId);
            const recTy: import("@plasma-media/kiln-core/logic").LogicType = { kind: "record", id: v.recordId, name: v.recordName, typeArgs: t.typeArgs, fields: rec?.fields ?? [] };
            return `if (${tagVar} === ${JSON.stringify(v.tagValue)}) return ${emitJsJsonDecoder(recTy, objVar, pathExpr)};`;
          })
          .join(" ");
        return `((${objVar}) => { const ${tagVar} = ${expectTag}(${helper("kilnJsonExpectField")}(${objVar}, ${JSON.stringify(u.discriminant)}, ${discPath}), ${discPath}); ${branches} throw new ${helper("KilnJsonValidationError")}(\`unknown_variant:\${${discPath}}\`); })(${helper("kilnJsonExpectObject")}(${vExpr}, ${pathExpr}))`;
      }
      default:
        return `(() => { throw new ${helper("KilnJsonValidationError")}(\`unsupported_type:\${${pathExpr}}\`); })()`;
    }
  }

  function pushLine(text: string, span?: { file: string; start: number }): void {
    const parts = text.split("\n");
    for (let i = 0; i < parts.length; i++) {
      let lineText = parts[i];
      const genLine = lines.length;
      const markerMatch = /^\u0000KML:(\d+)\u0000/.exec(lineText);
      if (markerMatch) {
        const blockId = Number(markerMatch[1]);
        lineText = lineText.slice(markerMatch[0].length);
        const blockMappings = mlBlocks.get(blockId);
        if (blockMappings) {
          mlBlocks.delete(blockId);
          for (const m of blockMappings) {
            mappings.push({
              ...m,
              genLine: genLine + m.genLine,
            });
          }
        }
      }
      lines.push(lineText);
      if (i === 0 && span) {
        const { line, column } = offsetToLineCol(mod.lineStarts, span.start);
        const indentLen = lineText.length - lineText.trimStart().length;
        mappings.push({
          genLine,
          genCol: indentLen,
          sourceIndex: 0,
          srcLine: line - 1,
          srcCol: column - 1,
        });
      }
    }
  }

  function helper(name: string): string {
    return imported(usedHelpers, name);
  }

  /**
   * KILN-19a: таблица вывода методов встроенных приёмников.
   * Record<JsMethodId, …> — добавление имени в каталог уронит typecheck,
   * пока цель не опишет вывод. Спецкейсы — механический перенос прежних
   * условий; остальные методы — прежний общий путь `${obj}.${method}(…)`.
   */
  type MethodEmit = (e: MethodCallNode, obj: string, dot: string, args: string[]) => string;
  const genericMethod: MethodEmit = (e, obj, dot, args) => `${obj}${dot}${e.method}(${args.join(", ")})`;
  const isAsyncCallback = (fnArg: LogicExpr): boolean =>
    fnArg.kind === "arrowFn"
      ? fnArg.effects.async && !fnArg.params.some(p => p.rest)
      : fnArg.type.kind === "function" && (fnArg.type.async || fnArg.type.returnType.kind === "promise");
  /** Обёртка асинхронного колбэка: сигнал идёт сразу после собственных параметров функции. */
  const launchWrapper = (fnArg: LogicExpr, code: string): string => {
    const paramCount =
      fnArg.kind === "arrowFn"
        ? fnArg.params.length
        : fnArg.type.kind === "function"
          ? fnArg.type.params.length
          : 1;
    const ks = `__ks_${++tempCounter}`;
    const parentSig = inAsyncFn ? "__kiln_signal" : "null";
    const names = ["__el", "__idx", "__arr"].slice(0, paramCount);
    return `(${names.join(", ")}) => ${helper("kilnLaunch")}(${parentSig}, (${ks}) => (${code})(${[...names, ks].join(", ")}))`;
  };
  // У ветвей условного выражения своё число параметров — обёртка у каждой ветви своя.
  const launchConditional = (fnArg: Extract<LogicExpr, { kind: "conditional" }>): string => {
    const branch = (value: LogicExpr): string => {
      if (value.kind === "conditional") return launchConditional(value);
      if (value.kind === "arrowFn" || value.kind === "ident") return `(${launchWrapper(value, emitExpr(value))})`;
      return `((__cb) => ${launchWrapper(value, "__cb")})(${emitExpr(value)})`;
    };
    return `(${emitExpr(fnArg.condition)} ? ${branch(fnArg.whenTrue)} : ${branch(fnArg.whenFalse)})`;
  };
  const asyncCallbackMethod: MethodEmit = (e, obj, dot, args) => {
    const fnArg = e.args[0];
    if (!fnArg || !isAsyncCallback(fnArg)) return genericMethod(e, obj, dot, args);
    return `${obj}${dot}${e.method}(${launchWrapper(fnArg, args[0])})`;
  };
  const JS_METHOD_TABLE: Record<JsMethodId, MethodEmit> = {
    "Number.toFixed": (e, obj, dot, args) => `${helper("kilnToFixed")}(${[obj, ...args].join(", ")})`,
    // Скобки: `12.toString()` не разбирается.
    "Number.toString": (e, obj, dot) => `(${obj})${dot}toString()`,
    "Array.map": asyncCallbackMethod,
    "Array.flatMap": asyncCallbackMethod,
    "Array.sort": (e, obj, dot, args) => `${helper("kilnArraySort")}(${obj}, ${args[0]})`,
    "Array.toSorted": (e, obj, dot, args) => `${helper("kilnArrayToSorted")}(${obj}, ${args[0]})`,
    "Array.find": (e, obj, dot, args) => `(${obj}${dot}${e.method}(${args.join(", ")}) ?? null)`,
    "Array.findLast": (e, obj, dot, args) => `(${obj}${dot}${e.method}(${args.join(", ")}) ?? null)`,
    "Array.at": (e, obj, dot, args) => `(${obj}${dot}${e.method}(${args.join(", ")}) ?? null)`,
    "Array.pop": (e, obj, dot) => `(${obj}${dot}pop() ?? null)`,
    "Map.get": (e, obj, dot, args) => `(${obj}${dot}get(${args[0]}) ?? null)`,
    "Map.entries": (e, obj, dot) => `${global("Array")}.from(${obj}${dot}entries())`,
    "String.at": (e, obj, dot, args) => `(${obj}${dot}at(${args[0]}) ?? null)`,
    "String.localeCompare": (e, obj, dot, args) => `${helper("kilnLocaleCompare")}(${obj}, ${args[0]})`,
    "AbortSignal.throwIfAborted": (e, obj, dot) => `${helper("kilnThrowIfAborted")}(${obj})`,
    "Array.shift": (e, obj, dot) => `(${obj}${dot}shift() ?? null)`,
    "Array.splice": genericMethod,
    "Array.unshift": genericMethod,
    "Array.reverse": genericMethod,
    "Array.flat": genericMethod,
    "Array.fill": genericMethod,
    "Array.push": genericMethod,
    "Array.slice": genericMethod,
    "Array.concat": genericMethod,
    "Array.join": genericMethod,
    "Array.indexOf": genericMethod,
    "Array.lastIndexOf": genericMethod,
    "Array.includes": genericMethod,
    "Array.filter": genericMethod,
    "Array.reduce": genericMethod,
    "Array.findIndex": genericMethod,
    "Array.findLastIndex": genericMethod,
    "Array.toReversed": genericMethod,
    "Array.some": genericMethod,
    "Array.every": genericMethod,
    "Array.forEach": genericMethod,
    "Map.set": genericMethod,
    "Map.has": genericMethod,
    "Map.delete": genericMethod,
    "Map.clear": genericMethod,
    "Map.keys": genericMethod,
    "Map.values": genericMethod,
    "Set.add": genericMethod,
    "Set.has": genericMethod,
    "Set.delete": genericMethod,
    "Set.clear": genericMethod,
    "Set.values": genericMethod,
    "String.trim": genericMethod,
    "String.trimStart": genericMethod,
    "String.trimEnd": genericMethod,
    "String.toLowerCase": genericMethod,
    "String.toUpperCase": genericMethod,
    "String.startsWith": genericMethod,
    "String.endsWith": genericMethod,
    "String.includes": genericMethod,
    "String.indexOf": genericMethod,
    "String.lastIndexOf": genericMethod,
    "String.slice": genericMethod,
    "String.substring": genericMethod,
    "String.split": genericMethod,
    "String.replace": genericMethod,
    "String.replaceAll": genericMethod,
    "String.padStart": genericMethod,
    "String.padEnd": genericMethod,
    "String.repeat": genericMethod,
    "String.charAt": genericMethod,
    "String.charCodeAt": genericMethod,
    "AbortController.abort": genericMethod,
  };

  const OPTIONAL_UNSAFE = new Set<JsMethodId>([
    "Number.toFixed", "Array.sort", "Array.toSorted", "Map.entries", "String.localeCompare", "AbortSignal.throwIfAborted",
  ]);

  /**
   * KILN-19a: карта обработанных ключей каталога (global/static/constructor).
   * Добавление имени в каталог уронит typecheck, пока цель его не опишет.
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

  function escapeTemplateQuasi(s: string): string {
    return s.replaceAll("\\", "\\\\").replaceAll("`", "\\`").replaceAll("${", "\\${")
      // Сырой CR внутри шаблона JS читает как LF, а одиночный суррогат не переживает запись в UTF-8.
      .replaceAll("\r", "\\r").replace(/\p{Surrogate}/gu, c => "\\u" + c.charCodeAt(0).toString(16));
  }

  /** `a[i] op= v` и `a[i]++` у Int: цель стоит в выводе дважды, поэтому массив и индекс — в параметрах. */
  function throughIndex(target: LogicExpr, value: string, body: (place: string, old: string, value: string) => string): string {
    if (target.kind !== "index" || (isPureExpr(target.object) && isPureExpr(target.index))) {
      const place = emitTarget(target);
      return body(place, place, value);
    }
    // Значения стоят аргументами, а не внутри стрелки: в них может быть `await`.
    const absent = target.object.type.kind === "dict" ? helper("kilnNonNull") : "";
    const read = `...((__list, __at) => [__list, __at, ${absent}(__list[__at])])(${emitExpr(target.object)}, ${emitExpr(target.index)})`;
    return `((__list, __at, __old, __value) => ${body("__list[__at]", "__old", "__value")})(${read}${value ? `, ${value}` : ""})`;
  }

  /** Цель записи: у `d[k]` нет `?? null`, иначе JS не разбирается. */
  function emitTarget(e: LogicExpr): string {
    return e.kind === "index" ? `${emitExpr(e.object)}[${emitExpr(e.index)}]` : emitExpr(e);
  }

  function emitExpr(e: LogicExpr, directAwait = false): string {
    switch (e.kind) {
      case "numberLiteral":
        if (Number.isNaN(e.value)) return global("NaN");
        if (e.value === Number.POSITIVE_INFINITY) return global("Infinity");
        if (e.value === Number.NEGATIVE_INFINITY) return `-${global("Infinity")}`;
        if (Object.is(e.value, -0)) return "(-0)";
        return String(e.value);
      case "stringLiteral":
        return JSON.stringify(e.value);
      case "booleanLiteral":
        return e.value ? "true" : "false";
      case "nullLiteral":
        return "null";
      case "ident":
        return e.name;
      case "unary": {
        const opd = emitExpr(e.operand);
        if (e.op === "-" && e.isIntOp) return `${helper("intNeg")}(${opd})`;
        return `(${e.op}${opd})`;
      }
      case "binary": {
        const l = emitExpr(e.left);
        const r = emitExpr(e.right);
        if (e.isIntOp) {
          switch (e.op) {
            case "+": return `${helper("intAdd")}(${l}, ${r})`;
            case "-": return `${helper("intSub")}(${l}, ${r})`;
            case "*": return `${helper("intMul")}(${l}, ${r})`;
            case "/": return `${helper("intDiv")}(${l}, ${r})`;
            case "%": return `${helper("intMod")}(${l}, ${r})`;
            default: return `(${l} ${e.op} ${r})`;
          }
        }
        return `(${l} ${e.op} ${r})`;
      }
      case "logical":
        return `(${emitExpr(e.left)} ${e.op} ${emitExpr(e.right)})`;
      case "nullish":
        return `(${emitExpr(e.left)} ?? ${emitExpr(e.right)})`;
      case "conditional":
        return `(${emitExpr(e.condition)} ? ${emitExpr(e.whenTrue)} : ${emitExpr(e.whenFalse)})`;
      case "assign": {
        const val = emitExpr(e.value);
        if (e.isIntOp && e.op !== "=") {
          const fn = e.op === "+=" ? "intAdd" : e.op === "-=" ? "intSub" : e.op === "*=" ? "intMul" : e.op === "/=" ? "intDiv" : "intMod";
          return throughIndex(e.target, val, (place, old, value) => `(${place} = ${helper(fn)}(${old}, ${value}))`);
        }
        return `(${emitTarget(e.target)} ${e.op} ${val})`;
      }
      case "update": {
        if (e.isIntOp) {
          const fn = e.op === "++" ? "intAdd" : "intSub";
          return throughIndex(e.operand, "", (place, old) => e.prefix
            ? `(${place} = ${helper(fn)}(${old}, ${helper("int")}(1)))`
            : `((__prev) => (${place} = ${helper(fn)}(${old === place ? place : "__prev"}, ${helper("int")}(1)), __prev))(${old})`);
        }
        const opd = emitTarget(e.operand);
        return e.prefix ? `(${e.op}${opd})` : `(${opd}${e.op})`;
      }
      case "await":
        if (inAsyncFn) {
          return `${helper("kilnCheckAbort")}(await ${emitExpr(e.expr, e.expr.kind === "call")}, __kiln_signal)`;
        }
        return `(await ${emitExpr(e.expr, e.expr.kind === "call")})`;
      case "call": {
        const args = e.args.map(a => emitExpr(a, false));
        const emitCallWithSignal = (sigExpr: string | null): string => {
          if (e.builtin) {
            switch (e.builtin) {
              case "delay":
                if (sigExpr && args.length === 1) {
                  return `${helper("delay")}(${args[0]}, ${sigExpr})`;
                }
                return `${helper("delay")}(${args.join(", ")})`;
              case "global.setTimeout":
              case "global.setInterval": {
                const timerName = e.builtin === "global.setTimeout" ? "setTimeout" : "setInterval";
                return `${global(timerName)}(${args[0]}, ${args.length > 1 ? `${helper("kilnTimerMs")}(${args[1]})` : "0"})`;
              }
              case "global.clearTimeout":
              case "global.clearInterval":
                return `${global("clearTimeout")}(${args.join(", ")})`;
              case "nonNull":
                return `${helper("kilnNonNull")}(${args[0]})`;
              case "int":
              case "intAdd":
              case "intSub":
              case "intMul":
              case "intDiv":
              case "intMod":
              case "intNeg":
              case "intToNumber":
              case "now":
              case "monotonicNow":
              case "withAbort":
              case "withScopeAbort":
              case "errorMessage":
                return `${helper(e.builtin)}(${args.join(", ")})`;
              case "untrack":
              case "flush":
                return `${solid(e.builtin)}(${args.join(", ")})`;
              case "logFrame":
                return `${helper("logFrame")}(${args.join(", ")})`;
              case "Array.from":
                return args.length > 1
                  ? `${helper("kilnArrayFrom")}(${args[0]}, ${args[1]})`
                  : `${global("Array")}.from(${args[0]})`;
              case "Number.isNaN": return `${global("Number")}.isNaN(${args[0]})`;
              case "Number.isFinite": return `${global("Number")}.isFinite(${args[0]})`;
              case "Number.isInteger": return `${global("Number")}.isInteger(${args[0]})`;
              case "global.parseInt":
              case "Number.parseInt": return `${global("Number")}.parseInt(${args.join(", ")})`;
              case "global.parseFloat":
              case "Number.parseFloat": return `${global("Number")}.parseFloat(${args[0]})`;
              case "Math.floor": return `${global("Math")}.floor(${args[0]})`;
              case "Math.ceil": return `${global("Math")}.ceil(${args[0]})`;
              case "Math.round": return `${global("Math")}.round(${args[0]})`;
              case "Math.abs": return `${global("Math")}.abs(${args[0]})`;
              case "Math.trunc": return `${global("Math")}.trunc(${args[0]})`;
              case "Math.sign": return `${global("Math")}.sign(${args[0]})`;
              case "Math.sqrt": return `${global("Math")}.sqrt(${args[0]})`;
              case "Math.pow": return `${global("Math")}.pow(${args[0]}, ${args[1]})`;
              case "Math.log": return `${global("Math")}.log(${args[0]})`;
              case "Math.exp": return `${global("Math")}.exp(${args[0]})`;
              case "Math.clz32": return `${global("Math")}.clz32(${args[0]})`;
              case "Math.min": return `${global("Math")}.min(${args.join(", ")})`;
              case "Math.max": return `${global("Math")}.max(${args.join(", ")})`;
              case "global.String": return `${global("String")}(${args[0]})`;
              case "global.structuredClone": return `${global("structuredClone")}(${args[0]})`;
              case "Date.now": return `${helper("now")}()`;
              case "console.log":
              case "console.error":
                // Одной строкой: `%s` в первом аргументе не подставляется, как и в Compose.
                return `${global("console")}.${e.builtin.slice("console.".length)}([${args.map(a => `${global("String")}(${a})`).join(", ")}].join(" "))`;
              case "global.Number": return `${global("Number")}(${args[0]})`;
              case "global.encodeURIComponent": return `${helper("kilnEncodeURIComponent")}(${args[0]})`;
              case "global.decodeURIComponent": return `${helper("kilnDecodeURIComponent")}(${args[0]})`;
              case "String.fromCharCode": return `${global("String")}.fromCharCode(${args.join(", ")})`;
              case "Math.random": return `${global("Math")}.random()`;
              case "Math.sin": return `${global("Math")}.sin(${args[0]})`;
              case "Math.cos": return `${global("Math")}.cos(${args[0]})`;
              case "Object.keys": return `${global("Object")}.keys(${args[0]})`;
              case "Object.values": return `${global("Object")}.values(${args[0]})`;
              case "Object.entries": return `${global("Object")}.entries(${args[0]})`;
              case "Object.fromEntries": return `${global("Object")}.fromEntries(${args[0]})`;
              case "newQueryClient": return `new ${helper("KilnQueryClient")}()`;
              case "queryOptions": case "infiniteQueryOptions": case "mutationOptions":
                return args[0];
              case "queryMethod": {
                const client = emitExpr(e.callee);
                switch (e.method) {
                  case "close": return `${client}.close()`;
                  case "getQueryData": return `(${client}.getQueryData(${args[0]}) ?? null)`;
                  case "executeMutation":
                    return `${helper("kilnExecuteMutation")}(${client}, ${args.join(", ")}, ${sigExpr ?? "null"})`;
                  case "fetchQuery": case "prefetchQuery": case "fetchInfiniteQuery": case "prefetchInfiniteQuery": case "fetchNextPage": {
                    const op = e.method === "fetchNextPage"
                      ? `${helper("kilnFetchNextPage")}(__client, __options)`
                      : `__client.${e.method}(__options)`;
                    return `((__client, __options) => ${helper("kilnRunQuery")}(__client, __options.queryKey, () => ${op}, ${sigExpr ?? "null"}))(${client}, ${args[0]})`;
                  }
                  default: return `${client}.${e.method}(${args.join(", ")})`;
                }
              }
              case "invoke":
                return `${helper("kilnInvoke")}(${args[0]}, () => ${helper("kilnJsonEncode")}(${args[1]}), (__jv) => ${emitJsJsonDecoder(e.typeArgs[1], "__jv", '"$"')}, (__jv) => ${emitJsJsonDecoder(e.typeArgs[2], "__jv", '"$"')}, ${sigExpr ?? "null"})`;
              case "fetch":
                return `${helper("kilnFetch")}(${args[0]}, ${args[1] ?? "null"}, ${sigExpr ?? "null"})`;
              case "fetchText":
                return `${args[0]}.text()`;
              case "fetchJson":
                return `${helper("kilnFetchJson")}(${args[0]}, (__jv) => ${emitJsJsonDecoder(e.typeArgs[0], "__jv", '"$"')})`;
              case "jsonDecode": {
                const targetTy = e.typeArgs[0] ?? (e.type.kind === "jsonResult" ? e.type.value : { kind: "unknown" as const });
                return `${helper("kilnJsonDecode")}(${args[0]}, (__jv) => ${emitJsJsonDecoder(targetTy, "__jv", '"$"')})`;
              }
              case "jsonEncode":
              case "JSON.stringify":
                // JSON.stringify() сегодня понижается через путь jsonEncode (см. анализатор).
                return `${helper("kilnJsonEncode")}(${args[0]})`;
              case "Promise.all": return `${helper("kilnPromiseAll")}(${args[0]})`;
              case "Promise.race": return `${helper("kilnPromiseRace")}(${args[0]})`;
              case "Promise.allSettled": return `${helper("kilnPromiseAllSettled")}(${args[0]})`;
            }
          }
          if (sigExpr && e.type.kind === "promise") {
            const calleeInfo = e.callee.kind === "ident" ? fnInfoByName.get(e.callee.name) : undefined;
            if (!calleeInfo?.hasRest && e.omitted !== "rest" && !e.args.some(a => a.kind === "spread")) {
              const padded = [...args];
              if (calleeInfo) {
                while (padded.length < calleeInfo.paramCount) padded.push("null");
              } else {
                // Чужая функция: пропущенные параметры — `undefined`, чтобы сработали и умолчания
                // исходника, который веб копирует как есть.
                for (let i = 0; i < (e.omitted ?? 0); i++) padded.push("undefined");
              }
              padded.push(sigExpr);
              return `${emitExpr(e.callee)}(${padded.join(", ")})`;
            }
          }
          return `${emitExpr(e.callee)}${e.optionalCall ? "?." : ""}(${args.join(", ")})`;
        };

        const isCombinator =
          e.builtin === "Promise.all" || e.builtin === "Promise.race" || e.builtin === "Promise.allSettled";
        if (e.type.kind === "promise" && !directAwait && !isCombinator) {
          const sigVar = `__ks_${++tempCounter}`;
          const parentSig = inAsyncFn ? "__kiln_signal" : "null";
          return `${helper("kilnLaunch")}(${parentSig}, (${sigVar}) => ${emitCallWithSignal(sigVar)})`;
        }
        return emitCallWithSignal(inAsyncFn ? "__kiln_signal" : null);
      }
      case "methodCall": {
        const obj = emitExpr(e.object);
        const dot = e.optional ? "?." : ".";
        const args = e.args.map(a => emitExpr(a));
        // KILN-19a: встроенные приёмники — только через таблицу; молчаливый запасной путь запрещён.
        if (e.builtin !== undefined) {
          if (Object.hasOwn(JS_METHOD_TABLE, e.builtin)) {
            const emit = JS_METHOD_TABLE[e.builtin as JsMethodId];
            // Асинхронный колбэк-выражение вызывается из обёртки на каждом элементе, а вычислить
            // его надо один раз.
            const fnArg = e.args[0];
            if ((e.builtin === "Array.map" || e.builtin === "Array.flatMap") &&
                fnArg.kind === "conditional" && isAsyncCallback(fnArg)) {
              return `${obj}${dot}${e.method}(${launchConditional(fnArg)})`;
            }
            if ((e.builtin === "Array.map" || e.builtin === "Array.flatMap") &&
                fnArg.kind !== "arrowFn" && fnArg.kind !== "ident" && isAsyncCallback(fnArg)) {
              return `((__obj, __cb) => ${emit(e, "__obj", dot, ["__cb"])})(${obj}, ${args[0]})`;
            }
            // Хелперы и Array.from не принимают пустой приёмник `a?.m()`.
            if (e.optional && OPTIONAL_UNSAFE.has(e.builtin as JsMethodId)) {
              return `((__obj) => __obj == null ? null : ${emit(e, "__obj", ".", args)})(${obj})`;
            }
            return emit(e, obj, dot, args);
          }
          throw new Error(`KILN-19a: встроенный ${e.builtin} не описан в таблице методов цели web`);
        }
        // KILN-19a: финальная строка для встроенных получателей — ошибка вместо молчаливого вывода.
        if (e.receiverKind !== "record" && e.receiverKind !== "dict") {
          throw new Error(`KILN-19a: метод ${e.method} встроенного приёмника (${e.receiverKind}) не описан`);
        }
        return `${obj}${dot}${e.method}${e.optionalCall ? "?." : ""}(${args.join(", ")})`;
      }
      case "member": {
        const obj = emitExpr(e.object);
        const dot = e.optional ? "?." : ".";
        // An optional field which a literal leaves out is `undefined`; the profile knows only `null`.
        if (e.optional || e.receiverKind === "dict" || mayBeOmitted(e.object.type, e.property)) return `(${obj}${dot}${e.property} ?? null)`;
        return `${obj}${dot}${e.property}`;
      }
      case "index": {
        const obj = emitExpr(e.object);
        const idx = emitExpr(e.index);
        const objBase = e.object.type.kind === "nullable" ? e.object.type.inner : e.object.type;
        if (e.optional || e.safe || objBase.kind === "dict") return `(${obj}${e.optional ? "?." : ""}[${idx}] ?? null)`;
        return `${obj}[${idx}]`;
      }
      case "objectLiteral": {
        const parts = e.parts.map(p => p.kind === "spread"
          ? `...${emitExpr(p.value)}`
          : p.kind === "entry" ? `[${emitExpr(p.key)}]: ${emitExpr(p.value)}`
          : `${JSON.stringify(p.name)}: ${emitExpr(p.value)}`);
        const value = `({ ${parts.join(", ")} })`;
        const option = e.recordId === "KilnQueryOptions" ? "kilnQueryOptions"
          : e.recordId === "KilnInfiniteOptions" ? "kilnInfiniteQueryOptions"
          : e.recordId === "KilnMutationOptions" ? "kilnMutationOptions" : undefined;
        return option ? `${helper(option)}(${value})` : value;
      }
      case "arrayLiteral": {
        const parts = e.elements.map(el => (el.spread ? `...${emitExpr(el.value)}` : emitExpr(el.value)));
        return `[${parts.join(", ")}]`;
      }
      case "tupleLiteral": {
        return `[${e.elements.map(el => emitExpr(el)).join(", ")}]`;
      }
      case "spread": {
        return `...${emitExpr(e.expr)}`;
      }
      case "template": {
        let out = "`";
        for (let i = 0; i < e.quasis.length; i++) {
          out += escapeTemplateQuasi(e.quasis[i]);
          if (i < e.expressions.length) {
            out += `\${${emitExpr(e.expressions[i])}}`;
          }
        }
        return out + "`";
      }
      case "arrowFn":
        return emitFunctionValue(e);
      case "newMap":
        return `new ${global("Map")}(${e.entries ? emitExpr(e.entries) : ""})`;
      case "newSet":
        return `new ${global("Set")}(${e.values ? emitExpr(e.values) : ""})`;
      case "newAbortController":
        return `new ${global("AbortController")}()`;
      case "newError":
        return `new ${global("Error")}(${emitExpr(e.message)})`;
    }
  }

  /** An arrow, or with a name the `function` declaration it was written as. */
  function emitFunctionValue(e: Extract<LogicExpr, { kind: "arrowFn" }>, name?: string): string {
    const asyncKw = e.effects.async ? "async " : "";
    const hasRest = e.params.some(p => p.rest);
    const prologue: string[] = [];
    const paramList = e.params.map(p => {
      if (p.rest) return `...${p.name}`;
      if (p.defaultValue) {
        prologue.push(`${p.name} = (${p.name} ?? (${emitExpr(p.defaultValue)}));`);
        return `${p.name} = null`;
      }
      if (p.optional) return `${p.name} = null`;
      return p.name;
    });
    if (e.effects.async && !hasRest) {
      paramList.push("__kiln_signal = null");
    }
    const params = paramList.join(", ");
    // A declared function keeps its form: its name is raised to the top of the block, as in the source.
    const open = name ? `${asyncKw}function ${name}(${params})` : `${asyncKw}(${params})`;
    const prevAsync = inAsyncFn;
    inAsyncFn = e.effects.async && !hasRest;
    try {
      if (e.body.kind === "expr" && prologue.length === 0 && !name) {
        return `(${asyncKw}(${params}) => (${emitExpr(e.body.expr)}))`;
      }
      if (e.body.kind === "expr") {
        return `(${asyncKw}(${params}) => {\n  ${prologue.join("\n  ")}\n  return (${emitExpr(e.body.expr)});\n})`;
      }
      const savedLines = lines.length;
      const savedMappings = mappings.length;
      for (const pl of prologue) pushLine(`  ${pl}`);
      for (const s of e.body.statements) emitStmt(s, "  ");
      const bodySlice = lines.splice(savedLines);
      const bodyMappings = mappings.splice(savedMappings).map(m => ({
        ...m,
        genLine: m.genLine - savedLines,
      }));
      if (bodySlice.length === 0) {
        return name ? `${open} {\n}` : `(${open} => {\n})`;
      }
      const blockId = ++mlCounter;
      mlBlocks.set(blockId, bodyMappings);
      const code = `\n\u0000KML:${blockId}\u0000${bodySlice.join("\n")}\n}`;
      return name ? `${open} {${code}` : `(${open} => {${code})`;
    } finally {
      inAsyncFn = prevAsync;
    }
  }

  function emitStmt(stmt: LogicStmt, indent: string): void {
    switch (stmt.kind) {
      case "block":
        if (stmt.transparent) {
          for (const s of stmt.statements) emitStmt(s, indent);
        } else {
          pushLine(`${indent}{`, stmt.span);
          for (const s of stmt.statements) emitStmt(s, indent + "  ");
          pushLine(`${indent}}`);
        }
        break;
      case "varDecl": {
        if (stmt.declared && stmt.init.kind === "arrowFn") {
          pushLine(`${indent}${emitFunctionValue(stmt.init, stmt.name)}`, stmt.span);
          break;
        }
        const kw = stmt.mutable ? "let" : "const";
        if (inAsyncFn && stmt.init.kind === "await") {
          pushLine(`${indent}${kw} ${stmt.name} = (await ${emitExpr(stmt.init.expr, stmt.init.expr.kind === "call")});`, stmt.span);
          pushLine(`${indent}if (__kiln_signal) ${helper("kilnThrowIfAborted")}(__kiln_signal);`, stmt.init.span);
          break;
        }
        pushLine(`${indent}${kw} ${stmt.name} = ${emitExpr(stmt.init)};`, stmt.span);
        break;
      }
      case "expr":
        if (inAsyncFn && stmt.expr.kind === "await") {
          pushLine(`${indent}await ${emitExpr(stmt.expr.expr, stmt.expr.expr.kind === "call")};`, stmt.span);
          pushLine(`${indent}if (__kiln_signal) ${helper("kilnThrowIfAborted")}(__kiln_signal);`, stmt.expr.span);
          break;
        }
        pushLine(`${indent}${emitExpr(stmt.expr)};`, stmt.span);
        break;
      case "return":
        if (inAsyncFn && stmt.value?.kind === "await") {
          const retVar = `__kiln_ret_${++tempCounter}`;
          pushLine(`${indent}const ${retVar} = (await ${emitExpr(stmt.value.expr, stmt.value.expr.kind === "call")});`, stmt.span);
          pushLine(`${indent}if (__kiln_signal) ${helper("kilnThrowIfAborted")}(__kiln_signal);`, stmt.value.span);
          pushLine(`${indent}return ${retVar};`, stmt.span);
          break;
        }
        pushLine(stmt.value ? `${indent}return ${emitExpr(stmt.value)};` : `${indent}return;`, stmt.span);
        break;
      case "if":
        pushLine(`${indent}if (${emitExpr(stmt.condition)}) {`, stmt.span);
        emitStmtBody(stmt.thenBranch, indent + "  ");
        if (stmt.elseBranch) {
          pushLine(`${indent}} else {`);
          emitStmtBody(stmt.elseBranch, indent + "  ");
        }
        pushLine(`${indent}}`);
        break;
      case "switch":
        pushLine(`${indent}${stmt.label ? `${stmt.label}: ` : ""}switch (${emitExpr(stmt.discriminant)}) {`, stmt.span);
        for (const c of stmt.cases) {
          if (c.test === null) pushLine(`${indent}  default: {`, c.span);
          else pushLine(`${indent}  case ${emitExpr(c.test)}: {`, c.span);
          for (const s of c.statements) emitStmt(s, indent + "    ");
          pushLine(`${indent}  }`);
        }
        pushLine(`${indent}}`);
        break;
      case "while": {
        const lbl = stmt.label ? `${stmt.label}: ` : "";
        pushLine(`${indent}${lbl}while (${emitExpr(stmt.condition)}) {`, stmt.span);
        emitStmtBody(stmt.body, indent + "  ");
        pushLine(`${indent}}`);
        break;
      }
      case "for": {
        const inits = !stmt.init ? [] : stmt.init.kind === "block" ? stmt.init.statements : [stmt.init];
        const declared = inits.flatMap(item => item.kind === "varDecl" ? [item] : []);
        // One list, one keyword: the temporary of a destructuring is never assigned, so `let` fits it too.
        const initStr = declared.length
          ? `${declared.some(d => d.mutable) ? "let" : "const"} ${declared.map(d => `${d.name} = ${emitExpr(d.init)}`).join(", ")}`
          : inits.flatMap(item => item.kind === "expr" ? [emitExpr(item.expr)] : []).join(", ");
        const condStr = stmt.condition ? emitExpr(stmt.condition) : "";
        const updStr = stmt.update?.map(item => emitExpr(item)).join(", ") ?? "";
        const lbl = stmt.label ? `${stmt.label}: ` : "";
        pushLine(`${indent}${lbl}for (${initStr}; ${condStr}; ${updStr}) {`, stmt.span);
        emitStmtBody(stmt.body, indent + "  ");
        pushLine(`${indent}}`);
        break;
      }
      case "forOf": {
        const kw = stmt.binding.mutable ? "let" : "const";
        const bindStr =
          stmt.binding.kind === "ident"
            ? `${kw} ${stmt.binding.name}`
            : `${kw} [${stmt.binding.first.name}, ${stmt.binding.second.name}]`;
        const lbl = stmt.label ? `${stmt.label}: ` : "";
        pushLine(`${indent}${lbl}for (${bindStr} of ${emitExpr(stmt.iterable)}) {`, stmt.span);
        emitStmtBody(stmt.body, indent + "  ");
        pushLine(`${indent}}`);
        break;
      }
      case "try":
        pushLine(`${indent}try {`, stmt.span);
        for (const s of stmt.tryBlock) emitStmt(s, indent + "  ");
        if (stmt.catchClause) {
          const catchVar = stmt.catchClause.paramName ?? `__kiln_e_${++tempCounter}`;
          pushLine(`${indent}} catch (${catchVar}) {`, stmt.catchClause.span);
          pushLine(`${indent}  if (${helper("isKilnAbortError")}(${catchVar})) throw ${catchVar};`);
          for (const s of stmt.catchClause.body) emitStmt(s, indent + "  ");
        }
        if (stmt.finallyBlock) {
          pushLine(`${indent}} finally {`);
          for (const s of stmt.finallyBlock) emitStmt(s, indent + "  ");
        }
        pushLine(`${indent}}`);
        break;
      case "throw":
        pushLine(`${indent}throw ${emitExpr(stmt.value)};`, stmt.span);
        break;
      case "break":
        pushLine(stmt.label ? `${indent}break ${stmt.label};` : `${indent}break;`, stmt.span);
        break;
      case "continue":
        pushLine(stmt.label ? `${indent}continue ${stmt.label};` : `${indent}continue;`, stmt.span);
        break;
    }
  }

  function emitStmtBody(stmt: LogicStmt, indent: string): void {
    if (stmt.kind === "block") {
      for (const s of stmt.statements) emitStmt(s, indent);
    } else {
      emitStmt(stmt, indent);
    }
  }

  // Emit body first so we know which runtime helpers are used
  for (const v of mod.vars) {
    const exp = v.exported ? "export " : "";
    const kw = v.mutable ? "let" : "const";
    pushLine(`${exp}${kw} ${v.name} = ${emitExpr(v.init)};`, v.span);
  }
  if (mod.vars.length) pushLine("");

  for (const fn of mod.functions) {
    emitFunction(fn);
    pushLine("");
  }

  for (const exp of mod.exports) {
    const valueNames = exp.names.filter(n => !n.isTypeOnly);
    if (valueNames.length === 0) continue;
    const specs = valueNames
      .map(n => (n.local === n.exported ? n.exported : `${n.local} as ${n.exported}`))
      .join(", ");
    if (exp.specifier) {
      const targetSpec = moduleSpecifier(mod.file, exp.specifier, exp.resolvedFile, options.reactive);
      pushLine(`export { ${specs} } from ${JSON.stringify(targetSpec)};`, exp.span);
    } else {
      pushLine(`export { ${specs} };`, exp.span);
    }
  }

  function emitFunction(fn: LogicFunctionDecl): void {
    const exp = fn.exported ? "export " : "";
    const asyncKw = fn.effects.async ? "async " : "";
    const hasRest = fn.params.some(p => p.rest);
    const prologue: string[] = [];
    const paramList = fn.params.map(p => {
      if (p.rest) return `...${p.name}`;
      if (p.defaultValue) {
        prologue.push(`  ${p.name} = (${p.name} ?? (${emitExpr(p.defaultValue)}));`);
        return `${p.name} = null`;
      }
      if (p.optional) return `${p.name} = null`;
      return p.name;
    });
    if (fn.effects.async && !hasRest) {
      paramList.push("__kiln_signal = null");
    }
    const params = paramList.join(", ");
    const prevAsync = inAsyncFn;
    inAsyncFn = fn.effects.async && !hasRest;
    try {
      pushLine(`${exp}${asyncKw}function ${fn.name}(${params}) {`, fn.span);
      for (const pl of prologue) pushLine(pl);
      for (const s of fn.body) emitStmt(s, "  ");
      pushLine("}");
    } finally {
      inAsyncFn = prevAsync;
    }
  }

  // Prepend imports and shift line mappings accordingly
  const headerLines: string[] = [];
  const aliased = (names: Set<string>) => [...names].sort().map(name => `${name} as __kiln_${name}`).join(", ");
  if (usedHelpers.size > 0) headerLines.push(`import { ${aliased(usedHelpers)} } from ${JSON.stringify(runtimeImport)};`);
  if (usedSolid.size > 0) headerLines.push(`import { ${aliased(usedSolid)} } from ${JSON.stringify(options.solidImport ?? "solid-js")};`);
  for (const imp of mod.imports) {
    if (imp.kind === "local") {
      const valueNames = imp.names.filter(n => !n.isTypeOnly);
      if (valueNames.length === 0) continue;
      const targetSpec = moduleSpecifier(mod.file, imp.specifier, imp.resolvedFile, options.reactive);
      const specs = valueNames.map(n => (n.imported === n.local ? n.local : `${n.imported} as ${n.local}`)).join(", ");
      headerLines.push(`import { ${specs} } from ${JSON.stringify(targetSpec)};`);
    }
  }
  for (const name of [...takenGlobals].sort()) headerLines.push(`const __kiln_${name} = globalThis.${name};`);
  if (headerLines.length > 0) {
    headerLines.push("");
    const shift = headerLines.length;
    for (const m of mappings) m.genLine += shift;
    lines.unshift(...headerLines);
  }

  const code = lines.join("\n") + "\n";
  const sourceMap = buildSourceMapV3(
    fileName,
    [sourcePath],
    mappings,
    lines.length,
    options.sourceContent !== undefined ? [options.sourceContent] : undefined,
  );

  return { fileName, code, sourceMap };
}
