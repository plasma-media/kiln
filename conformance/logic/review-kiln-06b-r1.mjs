import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { SourceMap } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { analyzeLogicSources } from "@plasma-media/kiln-core/logic";
import { resolveKotlinStackTrace } from "@plasma-media/kiln-target-compose/emit/source-map";
import { emitJsModule } from "@plasma-media/kiln-target-web/emit/logic";
import { emitKotlinModule } from "@plasma-media/kiln-target-compose/emit/logic";

const kiln = 'import { delay, withAbort, errorMessage, int, jsonDecode } from "@plasma-media/kiln";';
const task = `async function task(log: string[], label: string, ms: number): Promise<string> {
  log.push(label + ":start");
  try { await delay(ms); log.push(label + ":late"); return label; }
  finally { log.push(label + ":finally"); }
}`;
const fail = `async function fail(): Promise<string> {
  await delay(5); throw new Error("boom");
}`;
const fixtures = {};
function add(id, expected, body, declarations = "", async = false) {
  fixtures[id] = {
    id: "rev_" + id,
    expected,
    source: `${kiln}\n${declarations}\nexport ${async ? "async " : ""}function run(): ${async ? "Promise<string>" : "string"} {
  ${body}
}
`,
  };
}

add("race", "slow:start|fast:start|fast:late|fast:finally|slow:finally|fast", `
  const log: string[] = [];
  const slow = task(log, "slow", 60);
  const fast = task(log, "fast", 5);
  log.push(await Promise.race([slow, fast]));
  await delay(100);
  return log.join("|");`, task, true);
add("saved_error", "boom", `
  const p = fail();
  try { return await p; }
  catch (e) { return errorMessage(e); }`, fail, true);
add("all_error", "slow:start|slow:finally|boom", `
  const log: string[] = [];
  const slow = task(log, "slow", 60);
  try { await Promise.all([slow, fail()]); }
  catch (e) { log.push(errorMessage(e)); }
  await delay(100);
  return log.join("|");`, task + fail, true);
add("settled_error", "rejected,fulfilled", `
  const p = fail();
  const results = await Promise.allSettled([p, good()]);
  return results.map(r => r.status).join(",");`, fail + 'async function good(): Promise<string> { return "ok"; }', true);
add("map_abort", "start|finally", `
  const log: string[] = [];
  const c = new AbortController();
  const p = withAbort(c.signal, async (): Promise<string> => {
    await Promise.all([1].map(async (n): Promise<string> => {
      log.push("start");
      try { await delay(60); log.push("late"); return String(n); }
      finally { log.push("finally"); }
    }));
    return "ok";
  });
  await delay(10);
  c.abort();
  await delay(100);
  if (!c.signal.aborted) return await p;
  return log.join("|");`, "", true);
add("nested_abort", "slow:start|slow:finally", `
  const log: string[] = [];
  const c = new AbortController();
  const p = withAbort(c.signal, async (): Promise<string> => {
    return await layer(log);
  });
  await delay(10);
  c.abort();
  await delay(100);
  if (!c.signal.aborted) return await p;
  return log.join("|");`,
  task + '\nasync function layer(log: string[]): Promise<string> { return await task(log, "slow", 60); }', true);
add("escaped", "slow:start|returned|slow:late|slow:finally", `
  const log: string[] = [];
  await start(log);
  log.push("returned");
  await delay(100);
  return log.join("|");`,
  task + '\nasync function start(log: string[]): Promise<void> { const p = task(log, "slow", 20); }', true);
add("delay_zero", "start|caller|resume", `
  const log: string[] = [];
  const p = step(log);
  log.push("caller");
  await p;
  return log.join("|");`, `async function step(log: string[]): Promise<void> {
  log.push("start");
  await delay(0);
  log.push("resume");
}`, true);
add("names", "1|2", 'const $_ = 1; const __d_ = 2; return String($_) + "|" + String(__d_);');
add("format", "1e+23|1e-323|3e-323",
  'return [String(1e23), String(1e-323), String(3e-323)].join("|");');
add("strings", "a,b||abcx|äi̇|-1|-16|7", `
  return ["abc".split("", 2).join(","), "".split("", 2).join(","), "x".padStart(4, "abcdef"),
    "Äİ".toLowerCase(), String("Ä".localeCompare("ä")),
    String(Number.parseInt("  -0x10junk")), String(Number.parseInt("111", 2))].join("|");`);
add("uint32", "0|11", `
  return String("abc".split("", 4294967296).length) + "|" + String(Number.parseInt("11", 18446744073709551616));`);
add("arr", "2,2,3,3|3", 'const a = [2,3].flatMap(x => [x,x]); return a.join(",") + "|" + String(a.at(-1));');
add("default", "d|null", `
  const a: Row = { x: undefined };
  const b: Row = { x: null };
  const { x: x1 = "d" } = a;
  const { x: x2 = "d" } = b;
  return String(x1) + "|" + String(x2);`, 'type Row = { x?: string | null };');
add("label", "1", `
  let total = 0;
  outer: for (const i of [1,2]) {
    for (const j of [1,2]) { total += j; break outer; }
  }
  return String(total);`);
add("json", "9007199254740992|false|false|false", `
  const good = jsonDecode<Row>('{"x":9007199254740993,"extra":true}');
  const missing = jsonDecode<Row>('{}');
  const wrong = jsonDecode<Row>('{"x":"1"}');
  const huge = jsonDecode<Row>('{"x":1e309}');
  return (good.ok ? String(good.value.x) : good.error) + "|" + [missing.ok, wrong.ok, huge.ok].join("|");`,
  'type Row = { x: number };');
add("int", "IntOverflow: 2147483648|IntOverflow: -2147483649|IntOverflow: 2147483648", `
  const log: string[] = [];
  const high = int(2147483647);
  const low = int(-2147483648);
  const one = int(1);
  try { const s: number = high + one; log.push(String(s)); } catch (e) { log.push(errorMessage(e)); }
  try { const s: number = low - one; log.push(String(s)); } catch (e) { log.push(errorMessage(e)); }
  try { const s: number = int(1073741824) * int(2); log.push(String(s)); } catch (e) { log.push(errorMessage(e)); }
  return log.join("|");`);

const [mode, ...ids] = process.argv.slice(2);
const selected = (ids.length ? ids : Object.keys(fixtures)).map(id => {
  if (!fixtures[id]) throw new Error("Unknown probe " + id);
  return fixtures[id];
});
if (mode === "--diagnostics") {
  const cases = {
    regexp: 'export function run(): boolean { const emoji = "😀"; return /x/.test(emoji); }',
    then: 'export async function run(): Promise<number> { return await Promise.all([run()]).then(x => x.length); }',
    global_shadow: 'export function run(): number { const window = {Date: 3}; return window.Date; }',
    regexp_shadow: 'export function run(): number { const RegExp = (n: number): number => n + 1; return RegExp(2); }',
    finally_return: 'export function run(x: number): number { switch(x) { case 0: try { return 1; } finally { } default: return 2; } }',
  };
  for (const [id, source] of Object.entries(cases)) {
    const { diagnostics, tsDiagnostics } = analyzeLogicSources({ [id + ".ts"]: source });
    console.log(id, JSON.stringify({ diagnostics, tsDiagnostics }));
  }
} else if (mode === "--r1-maps") {
  const source = 'export function run(): number {\n  throw new Error("probe");\n}';
  const analysis = analyzeLogicSources({ "a/calc.ts": source, "b/calc.ts": source });
  const emitted = analysis.ir.modules.map(mod => emitKotlinModule(mod));
  const stack = emitted.map(({ packageName, fileName, code }) => {
    const line = code.split("\n").findIndex(s => s.includes("throw")) + 1;
    return `at ${packageName}.CalcLogicKt.run(${fileName}:${line})`;
  }).join("\n");
  console.log(resolveKotlinStackTrace(stack, emitted.map(kt => kt.sourceMap)));
} else if (mode === "--map") {
  const source = `import { delay, withAbort } from "@plasma-media/kiln";
export async function run(s: AbortSignal): Promise<void> {
  await delay(1);
  await withAbort(s, async (): Promise<void> => {
    await delay(2);
  });
}`;
  const file = "map_review.ts";
  const analysis = analyzeLogicSources({ [file]: source });
  const js = emitJsModule(analysis.ir.modules[0], { sourcePath: file, sourceContent: source });
  const map = new SourceMap(js.sourceMap);
  for (const [line, code] of js.code.split("\n").entries()) {
    const column = code.indexOf("if (__kiln_signal)");
    if (column === -1) continue;
    const entry = map.findEntry(line, column);
    console.log(line + 1, entry.originalLine + 1, entry.originalColumn + 1);
  }
} else if (mode === "--append") {
  console.log("\nPOSITIVE_FIXTURES.push(..." + JSON.stringify(selected, null, 2) + ");");
} else {
  const directory = mkdtempSync(join(tmpdir(), "kiln-06b-r1-"));
  const runtimeImport = fileURLToPath(new URL("../../targets/web/runtime/src/logic.ts", import.meta.url));
  try {
    for (const fixture of selected) {
      const name = fixture.id + ".ts";
      const analysis = analyzeLogicSources({ [name]: fixture.source });
      const diagnostics = [...analysis.tsDiagnostics, ...analysis.diagnostics];
      if (diagnostics.length) {
        console.log(fixture.id, JSON.stringify(diagnostics));
        process.exitCode = 1;
        continue;
      }
      const mod = analysis.ir.modules[0];
      const js = emitJsModule(mod, { runtimeImport, sourcePath: name, sourceContent: fixture.source });
      if (mode === "--emit") {
        console.log(js.code, JSON.stringify(js.sourceMap), emitKotlinModule(mod).code);
        continue;
      }
      const file = join(directory, js.fileName);
      writeFileSync(file, js.code);
      const actual = await (await import(pathToFileURL(file))).run();
      console.log(fixture.id, JSON.stringify(actual));
      if (actual !== fixture.expected) process.exitCode = 1;
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
