import type {
  LogicExpr,
  LogicFunctionDecl,
  LogicModule,
  LogicStmt,
} from "./ir.ts";
import { buildSourceMapV3, offsetToLineCol, type LineMapping, type SourceMapV3 } from "./source-map.ts";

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
  let tempCounter = 0;

  function pushLine(text: string, span?: { file: string; start: number }): void {
    const genLine = lines.length;
    lines.push(text);
    if (span) {
      const { line, column } = offsetToLineCol(mod.lineStarts, span.start);
      const indentLen = text.length - text.trimStart().length;
      mappings.push({
        genLine,
        genCol: indentLen,
        sourceIndex: 0,
        srcLine: line - 1,
        srcCol: column - 1,
      });
    }
  }

  function helper(name: string): string {
    usedHelpers.add(name);
    return name;
  }

  function escapeTemplateQuasi(s: string): string {
    return s.replaceAll("\\", "\\\\").replaceAll("`", "\\`").replaceAll("${", "\\${");
  }

  function emitExpr(e: LogicExpr): string {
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
        return `(await ${emitExpr(e.expr)})`;
      case "call": {
        const args = e.args.map(a => emitExpr(a));
        if (e.builtin) {
          switch (e.builtin) {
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
            case "delay":
            case "withAbort":
            case "withScopeAbort":
            case "errorMessage":
              return `${helper(e.builtin)}(${args.join(", ")})`;
            case "arrayFrom": return `Array.from(${args.join(", ")})`;
            case "numberIsNaN": return `Number.isNaN(${args[0]})`;
            case "numberIsFinite": return `Number.isFinite(${args[0]})`;
            case "numberIsInteger": return `Number.isInteger(${args[0]})`;
            case "mathFloor": return `Math.floor(${args[0]})`;
            case "mathCeil": return `Math.ceil(${args[0]})`;
            case "mathRound": return `Math.round(${args[0]})`;
            case "mathAbs": return `Math.abs(${args[0]})`;
            case "mathTrunc": return `Math.trunc(${args[0]})`;
            case "mathMin": return `Math.min(${args.join(", ")})`;
            case "mathMax": return `Math.max(${args.join(", ")})`;
            case "stringFrom": return `String(${args[0]})`;
            case "promiseAll": return `${helper("kilnPromiseAll")}(${args[0]})`;
            case "promiseRace": return `${helper("kilnPromiseRace")}(${args[0]})`;
            case "promiseAllSettled": return `${helper("kilnPromiseAllSettled")}(${args[0]})`;
          }
        }
        return `${emitExpr(e.callee)}(${args.join(", ")})`;
      }
      case "methodCall": {
        const obj = emitExpr(e.object);
        const dot = e.optional ? "?." : ".";
        const args = e.args.map(a => emitExpr(a));
        if (e.receiverKind === "array" && e.method === "sort") {
          return `${helper("kilnArraySort")}(${obj}, ${args[0]})`;
        }
        if (e.receiverKind === "array" && e.method === "find") {
          return `(${obj}${dot}find(${args[0]}) ?? null)`;
        }
        if (e.receiverKind === "array" && e.method === "pop") {
          return `(${obj}${dot}pop() ?? null)`;
        }
        if (e.receiverKind === "map" && e.method === "get") {
          return `(${obj}${dot}get(${args[0]}) ?? null)`;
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
        return `({ ${parts.join(", ")} })`;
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
        const params = e.params
          .map(p => (p.rest ? `...${p.name}` : p.defaultValue ? `${p.name} = ${emitExpr(p.defaultValue)}` : p.name))
          .join(", ");
        if (e.body.kind === "expr") {
          return `(${asyncKw}(${params}) => (${emitExpr(e.body.expr)}))`;
        }
        const saved = lines.length;
        for (const s of e.body.statements) emitStmt(s, "  ");
        const bodySlice = lines.splice(saved);
        return `(${asyncKw}(${params}) => {\n${bodySlice.join("\n")}\n})`;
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
        pushLine(`${indent}{`, stmt.span);
        for (const s of stmt.statements) emitStmt(s, indent + "  ");
        pushLine(`${indent}}`);
        break;
      case "varDecl": {
        const kw = stmt.mutable ? "let" : "const";
        const initExpr = emitExpr(stmt.init);
        const wrapped =
          stmt.init.kind === "call" && stmt.init.type.kind === "promise"
            ? `${helper("kilnDeferred")}(${initExpr})`
            : initExpr;
        pushLine(`${indent}${kw} ${stmt.name} = ${wrapped};`, stmt.span);
        break;
      }
      case "expr":
        pushLine(`${indent}${emitExpr(stmt.expr)};`, stmt.span);
        break;
      case "return":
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
    const params = fn.params
      .map(p => (p.rest ? `...${p.name}` : p.defaultValue ? `${p.name} = ${emitExpr(p.defaultValue)}` : p.name))
      .join(", ");
    pushLine(`${exp}${asyncKw}function ${fn.name}(${params}) {`, fn.span);
    for (const s of fn.body) emitStmt(s, "  ");
    pushLine("}");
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
