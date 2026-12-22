import type {
  LogicExpr,
  LogicFunctionDecl,
  LogicModule,
  LogicStmt,
} from "@plasma-media/kiln-core/logic";
import { buildSourceMapV3, offsetToLineCol, type LineMapping, type SourceMapV3 } from "@plasma-media/kiln-core/logic";

export interface JsEmitResult {
  fileName: string;
  code: string;
  sourceMap: SourceMapV3;
}

export function jsFileNameForModule(file: string): string {
  return file.replace(/\.(?:[cm]?ts|tsx)$/, ".mjs");
}

export function emitJsModule(
  mod: LogicModule,
  options: {
    runtimeImport?: string;
    fileName?: string;
    sourcePath?: string;
    sourceContent?: string;
  } = {},
): JsEmitResult {
  const runtimeImport = options.runtimeImport ?? "@plasma-media/kiln-runtime-web";
  const fileName = options.fileName ?? jsFileNameForModule(mod.file);
  const sourcePath = options.sourcePath ?? mod.file;

  const lines: string[] = [];
  const mappings: LineMapping[] = [];
  const usedHelpers = new Set<string>();
  const recordById = new Map(mod.records.map(r => [r.id, r]));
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
        const order = rec?.declFieldOrder ?? t.fields.map(f => f.name);
        const fieldMap = new Map((rec?.fields ?? t.fields).map(f => [f.name, f]));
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
    usedHelpers.add(name);
    return name;
  }

  function escapeTemplateQuasi(s: string): string {
    return s.replaceAll("\\", "\\\\").replaceAll("`", "\\`").replaceAll("${", "\\${");
  }

  function emitExpr(e: LogicExpr, directAwait = false): string {
    switch (e.kind) {
      case "numberLiteral":
        if (Number.isNaN(e.value)) return "NaN";
        if (e.value === Number.POSITIVE_INFINITY) return "Infinity";
        if (e.value === Number.NEGATIVE_INFINITY) return "-Infinity";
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
        const tgt = emitExpr(e.target);
        const val = emitExpr(e.value);
        if (e.isIntOp && e.op !== "=") {
          const fn = e.op === "+=" ? "intAdd" : e.op === "-=" ? "intSub" : e.op === "*=" ? "intMul" : e.op === "/=" ? "intDiv" : "intMod";
          return `(${tgt} = ${helper(fn)}(${tgt}, ${val}))`;
        }
        return `(${tgt} ${e.op} ${val})`;
      }
      case "update": {
        const opd = emitExpr(e.operand);
        if (e.isIntOp) {
          const fn = e.op === "++" ? "intAdd" : "intSub";
          if (e.prefix) return `(${opd} = ${helper(fn)}(${opd}, ${helper("int")}(1)))`;
          return `((__prev) => (${opd} = ${helper(fn)}(${opd}, ${helper("int")}(1)), __prev))(${opd})`;
        }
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
              case "setTimeout":
              case "setInterval":
                return `${e.builtin}(${args[0]}, ${args.length > 1 ? `${helper("kilnTimerMs")}(${args[1]})` : "0"})`;
              case "clearTimeout":
              case "clearInterval":
                return `clearTimeout(${args.join(", ")})`;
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
              case "arrayFrom": return `Array.from(${args.join(", ")})`;
              case "numberIsNaN": return `Number.isNaN(${args[0]})`;
              case "numberIsFinite": return `Number.isFinite(${args[0]})`;
              case "numberIsInteger": return `Number.isInteger(${args[0]})`;
              case "parseInt": return `Number.parseInt(${args.join(", ")})`;
              case "parseFloat": return `Number.parseFloat(${args[0]})`;
              case "mathFloor": return `Math.floor(${args[0]})`;
              case "mathCeil": return `Math.ceil(${args[0]})`;
              case "mathRound": return `Math.round(${args[0]})`;
              case "mathAbs": return `Math.abs(${args[0]})`;
              case "mathTrunc": return `Math.trunc(${args[0]})`;
              case "mathSign": return `Math.sign(${args[0]})`;
              case "mathSqrt": return `Math.sqrt(${args[0]})`;
              case "mathPow": return `Math.pow(${args[0]}, ${args[1]})`;
              case "mathLog": return `Math.log(${args[0]})`;
              case "mathExp": return `Math.exp(${args[0]})`;
              case "mathClz32": return `Math.clz32(${args[0]})`;
              case "mathMin": return `Math.min(${args.join(", ")})`;
              case "mathMax": return `Math.max(${args.join(", ")})`;
              case "stringFrom": return `String(${args[0]})`;
              case "objectKeys": return `Object.keys(${args[0]})`;
              case "objectValues": return `Object.values(${args[0]})`;
              case "objectEntries": return `Object.entries(${args[0]})`;
              case "objectFromEntries": return `Object.fromEntries(${args[0]})`;
              case "newQueryClient": return `new ${helper("KilnQueryClient")}()`;
              case "queryOptions": case "infiniteQueryOptions": case "mutationOptions":
                return args[0];
              case "queryMethod": {
                const client = emitExpr(e.callee);
                switch (e.method) {
                  case "close": return `${client}.clear()`;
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
                return `${helper("kilnJsonEncode")}(${args[0]})`;
              case "promiseAll": return `${helper("kilnPromiseAll")}(${args[0]})`;
              case "promiseRace": return `${helper("kilnPromiseRace")}(${args[0]})`;
              case "promiseAllSettled": return `${helper("kilnPromiseAllSettled")}(${args[0]})`;
            }
          }
          if (sigExpr && e.type.kind === "promise") {
            const calleeInfo = e.callee.kind === "ident" ? fnInfoByName.get(e.callee.name) : undefined;
            if (!calleeInfo?.hasRest && !e.args.some(a => a.kind === "spread")) {
              const padded = [...args];
              if (calleeInfo) {
                while (padded.length < calleeInfo.paramCount) padded.push("null");
              }
              padded.push(sigExpr);
              return `${emitExpr(e.callee)}(${padded.join(", ")})`;
            }
          }
          return `${emitExpr(e.callee)}(${args.join(", ")})`;
        };

        const isCombinator =
          e.builtin === "promiseAll" || e.builtin === "promiseRace" || e.builtin === "promiseAllSettled";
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
        if (e.receiverKind === "array" && (e.method === "map" || e.method === "flatMap")) {
          const fnArg = e.args[0];
          const isAsyncCallback =
            (fnArg?.kind === "arrowFn" && fnArg.effects.async && !fnArg.params.some(p => p.rest)) ||
            (fnArg && fnArg.kind !== "arrowFn" && fnArg.type.kind === "function" && (fnArg.type.async || fnArg.type.returnType.kind === "promise"));
          if (isAsyncCallback) {
            const paramCount =
              fnArg.kind === "arrowFn"
                ? fnArg.params.length
                : fnArg.type.kind === "function"
                  ? fnArg.type.params.length
                  : 1;
            const ks = `__ks_${++tempCounter}`;
            const parentSig = inAsyncFn ? "__kiln_signal" : "null";
            const cbParams =
              paramCount === 0
                ? ""
                : paramCount === 1
                  ? "__el"
                  : paramCount === 2
                    ? "__el, __idx"
                    : "__el, __idx, __arr";
            const passArgs =
              paramCount === 0
                ? ks
                : paramCount === 1
                  ? `__el, ${ks}`
                  : paramCount === 2
                    ? `__el, __idx, ${ks}`
                    : `__el, __idx, __arr, ${ks}`;
            return `${obj}${dot}${e.method}((${cbParams}) => ${helper("kilnLaunch")}(${parentSig}, (${ks}) => (${args[0]})(${passArgs})))`;
          }
        }
        if (e.receiverKind === "array" && e.method === "sort") {
          return `${helper("kilnArraySort")}(${obj}, ${args[0]})`;
        }
        if (e.receiverKind === "array" && e.method === "toSorted") {
          return `${helper("kilnArrayToSorted")}(${obj}, ${args[0]})`;
        }
        if (e.receiverKind === "array" && (e.method === "find" || e.method === "findLast" || e.method === "at")) {
          return `(${obj}${dot}${e.method}(${args.join(", ")}) ?? null)`;
        }
        if (e.receiverKind === "array" && e.method === "pop") {
          return `(${obj}${dot}pop() ?? null)`;
        }
        if (e.receiverKind === "map" && e.method === "get") {
          return `(${obj}${dot}get(${args[0]}) ?? null)`;
        }
        if (e.receiverKind === "map" && e.method === "entries") {
          return `Array.from(${obj}${dot}entries())`;
        }
        if (e.receiverKind === "string" && e.method === "at") {
          return `(${obj}${dot}at(${args[0]}) ?? null)`;
        }
        if (e.receiverKind === "string" && e.method === "localeCompare") {
          return `${helper("kilnLocaleCompare")}(${obj}, ${args[0]})`;
        }
        if (e.receiverKind === "abortSignal" && e.method === "throwIfAborted") {
          return `${helper("kilnThrowIfAborted")}(${obj})`;
        }
        return `${obj}${dot}${e.method}(${args.join(", ")})`;
      }
      case "member": {
        const obj = emitExpr(e.object);
        const dot = e.optional ? "?." : ".";
        if (e.optional || e.receiverKind === "dict") return `(${obj}${dot}${e.property} ?? null)`;
        return `${obj}${dot}${e.property}`;
      }
      case "index": {
        const obj = emitExpr(e.object);
        const idx = emitExpr(e.index);
        const objBase = e.object.type.kind === "nullable" ? e.object.type.inner : e.object.type;
        if (e.optional || objBase.kind === "dict") return `(${obj}${e.optional ? "?." : ""}[${idx}] ?? null)`;
        return `${obj}[${idx}]`;
      }
      case "objectLiteral": {
        const parts: string[] = [];
        if (e.spread) parts.push(`...${emitExpr(e.spread)}`);
        for (const f of e.fields) {
          parts.push(`${JSON.stringify(f.name)}: ${emitExpr(f.value)}`);
        }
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
      case "arrowFn": {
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
        const prevAsync = inAsyncFn;
        inAsyncFn = e.effects.async && !hasRest;
        try {
          if (e.body.kind === "expr" && prologue.length === 0) {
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
            return `(${asyncKw}(${params}) => {\n})`;
          }
          const blockId = ++mlCounter;
          mlBlocks.set(blockId, bodyMappings);
          return `(${asyncKw}(${params}) => {\n\u0000KML:${blockId}\u0000${bodySlice.join("\n")}\n})`;
        } finally {
          inAsyncFn = prevAsync;
        }
      }
      case "newMap":
        return e.entries ? `new Map(${emitExpr(e.entries)})` : "new Map()";
      case "newSet":
        return e.values ? `new Set(${emitExpr(e.values)})` : "new Set()";
      case "newAbortController":
        return "new AbortController()";
      case "newError":
        return `new Error(${emitExpr(e.message)})`;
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
        pushLine(`${indent}switch (${emitExpr(stmt.discriminant)}) {`, stmt.span);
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
        const initStr = stmt.init
          ? stmt.init.kind === "varDecl"
            ? `${stmt.init.mutable ? "let" : "const"} ${stmt.init.name} = ${emitExpr(stmt.init.init)}`
            : stmt.init.kind === "expr"
              ? emitExpr(stmt.init.expr)
              : ""
          : "";
        const condStr = stmt.condition ? emitExpr(stmt.condition) : "";
        const updStr = stmt.update ? emitExpr(stmt.update) : "";
        const lbl = stmt.label ? `${stmt.label}: ` : "";
        pushLine(`${indent}${lbl}for (${initStr}; ${condStr}; ${updStr}) {`, stmt.span);
        emitStmtBody(stmt.body, indent + "  ");
        pushLine(`${indent}}`);
        break;
      }
      case "forOf": {
        const kw = stmt.binding.kind === "ident" && stmt.binding.mutable ? "let" : "const";
        const bindStr =
          stmt.binding.kind === "ident"
            ? `${kw} ${stmt.binding.name}`
            : `const [${stmt.binding.first.name}, ${stmt.binding.second.name}]`;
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
      const spec = exp.specifier.replace(/\.(?:[cm]?ts|tsx)$/, ".mjs");
      const targetSpec = spec.endsWith(".mjs") ? spec : `${spec}.mjs`;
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
  if (usedHelpers.size > 0) {
    const sorted = [...usedHelpers].sort();
    headerLines.push(`import { ${sorted.join(", ")} } from ${JSON.stringify(runtimeImport)};`);
  }
  for (const imp of mod.imports) {
    if (imp.kind === "local") {
      const valueNames = imp.names.filter(n => !n.isTypeOnly);
      if (valueNames.length === 0) continue;
      const spec = imp.specifier.replace(/\.(?:[cm]?ts|tsx)$/, ".mjs");
      const targetSpec = spec.endsWith(".mjs") ? spec : `${spec}.mjs`;
      const specs = valueNames.map(n => (n.imported === n.local ? n.local : `${n.imported} as ${n.local}`)).join(", ");
      headerLines.push(`import { ${specs} } from ${JSON.stringify(targetSpec)};`);
    }
  }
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
