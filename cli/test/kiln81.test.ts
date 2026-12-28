// KILN-81: имя автора не сталкивается с тем, что Kiln печатает сам.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { analyzeLogicSources } from "@plasma-media/kiln-core/logic";
import { emitKotlinModule } from "@plasma-media/kiln-target-compose/emit/logic";
import { emitJsModule } from "@plasma-media/kiln-target-web/emit/logic";
import { build } from "../src/index.ts";
import { POSITIVE_FIXTURES } from "../../conformance/logic/fixtures-positive.ts";

const ALIASES = `import { int as a, intDiv as b, intMod as c, intNeg as d, intToNumber as e, delay as f, now as g,
  monotonicNow as h, errorMessage as i, logFrame as j, untrack as k, flush as l, withAbort as m, withScopeAbort as n }
  from "@plasma-media/kiln";
export async function aliases(): Promise<string> {
  const x = a(7); await f(0); const control = new AbortController();
  await m(control.signal, async () => 1); await n(async signal => signal.aborted);
  j("a", "b"); l();
  return String(e(b(x, a(2)))) + String(e(c(x, a(2)))) + String(e(d(x))) + String(g() + h()) + i(new Error("e")) + String(k(() => 1));
}
`;

/** Функции рантайма и `solid-js`, которые называет исходник веб-генератора логики. */
async function importable(): Promise<string[]> {
  const runtime = await import("../../targets/web/runtime/src/index.ts") as Record<string, unknown>;
  const emitter = readFileSync(resolve(import.meta.dirname, "../../targets/web/emit/logic.ts"), "utf8");
  return [...Object.keys(runtime), "untrack", "flush"].filter(name => emitter.includes(`"${name}"`));
}

const importedBy = (code: string) => [...code.matchAll(/(\w+) as __kiln_\1\b/g)].map(match => match[1]);

test("KILN-81: локальное и верхнее имя любой функции рантайма не ломает веб-модуль", async context => {
  const names = await importable();
  assert.ok(names.length > 40, names.join());
  // Для каждой функции — настоящий модуль общих сценариев, который её импортирует и её имени не пишет.
  const corpus: Record<string, string> = {};
  for (const fixture of POSITIVE_FIXTURES) Object.assign(corpus, fixture.extraFiles, { [`${fixture.id}.ts`]: fixture.source });
  // Имена, которые сценарии берут из Kiln как есть, — ещё раз, под псевдонимами.
  corpus["kiln81_aliases.ts"] = ALIASES;
  const base = analyzeLogicSources(corpus);
  assert.deepEqual([base.tsDiagnostics, base.diagnostics], [[], []]);
  const emitted = base.ir.modules.map(mod => ({ file: mod.file, imports: new Set(importedBy(emitJsModule(mod).code)) }));
  const files: Record<string, string> = { ...corpus };
  const added: [string, string][] = [];
  const missing: string[] = [];
  names.forEach((name, index) => {
    const word = new RegExp(`\\b${name}\\b`);
    const found = emitted.find(mod => mod.imports.has(name) && !word.test(corpus[mod.file].replace(/\b\w+ as \w+/g, "")));
    if (!found) return void missing.push(name);
    files[`kiln81_top${index}.ts`] = `${corpus[found.file]}\nexport const ${name} = 1;\n`;
    files[`kiln81_local${index}.ts`] = `${corpus[found.file]}\nexport function kiln81Local(): number { const ${name} = 1; return ${name}; }\n`;
    added.push([name, `kiln81_top${index}.ts`], [name, `kiln81_local${index}.ts`]);
  });
  assert.deepEqual(missing, []);
  const result = analyzeLogicSources(files);
  assert.deepEqual([result.tsDiagnostics, result.diagnostics], [[], []]);
  const root = mkdtempSync(join(tmpdir(), "kiln-81-names-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, file] of added) {
    const code = emitJsModule(result.ir.modules.find(mod => mod.file === file)!).code;
    assert.ok(importedBy(code).includes(name), `${file}: ${name} is not imported`);
    const out = join(root, file.replace(/ts$/, "mjs"));
    writeFileSync(out, code);
    const check = spawnSync(process.execPath, ["--check", out], { encoding: "utf8" });
    assert.equal(check.status, 0, `${name} in ${file}: ${check.stderr}`);
  }
});

function project(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-81-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const all = {
    "kiln.config.json": `{ "sourceRoot": "src" }`,
    "tsconfig.json": `{ "compilerOptions": { "target": "es2022", "module": "esnext", "moduleResolution": "bundler", "strict": true, "noEmit": true, "jsx": "preserve", "jsxImportSource": "@plasma-media/kiln" }, "include": ["src/**/*"] }`,
    ...files,
  };
  for (const [name, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  mkdirSync(join(root, "node_modules/@plasma-media"), { recursive: true });
  return { root, config: join(root, "kiln.config.json") };
}

test("KILN-81: имя с __kiln — диагностика с именем и местом на обеих целях", context => {
  const { root, config } = project(context, {
    "src/m.ts": "export function f(__kiln_signal: number): number {\n  const { a: __kilnA } = { a: 1 };\n  return __kiln_signal + __kilnA;\n}\n",
    "src/A.tsx": `import { f } from "./m";\nexport function A() { const __kiln_timers = f(1); return <div aria-label={String(__kiln_timers)} />; }\n`,
  });
  for (const target of ["compose", "dom"] as const) {
    const found = build({ config, target, out: join(root, target) }).diagnostics.filter(item => item.code === "KLOG0029")
      .map(item => [item.file, item.line, item.column, item.message.split(" ")[1]]);
    assert.deepEqual(found.sort(), [["A.tsx", 2, 29, "__kiln_timers"], ["m.ts", 1, 19, "__kiln_signal"], ["m.ts", 2, 14, "__kilnA"]], target);
  }
});

const fixture = resolve(import.meta.dirname, "../../fixtures/item81/kiln.config.json");

test("KILN-81: имена служебных функций в экране — веб не перекрывает ими свои импорты", context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-81-ui-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(build({ config: fixture, target: "dom", out: root }).diagnostics, []);
  const screen = readFileSync(join(root, "dom/ui/screens/Main.tsx"), "utf8");
  assert.match(screen, /createKilnTimers as __kiln_createKilnTimers/);
  assert.match(screen, /onCleanup as __kiln_onCleanup/);
  assert.match(screen, /= __kiln_createKilnTimers\(\);\s+__kiln_onCleanup\(/);
  assert.match(screen, /now\(\) \+ __kiln_now\(\) - __kiln_now\(\)/);
  // Свой `Number` компонента не заслоняет глобальный в проверке ширины.
  assert.match(screen, /globalThis\.Number\.isFinite/);
});

test("KILN-81: Kotlin переименовывает только kiln*, свои вызовы пишет с пакетом лишь у занятых имён", context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-81-kt-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(build({ config: fixture, target: "compose", out: root }).diagnostics, []);
  const code = readFileSync(join(root, "compose/kiln/generated/logic/m_model/m_names/NamesLogic.kt"), "utf8");
  for (const line of ["fun kilnNow__d2(", "val kilnInt__d2", "val now: Double = kilnNow()", "val run: () -> String", "fun listOf("]) {
    assert.ok(code.includes(line), `${line}\n${code}`);
  }
});

test("KILN-81: занятое имя функции Kotlin — генератор пишет свою с пакетом, свободное — как прежде", () => {
  const kotlin = (source: string) => emitKotlinModule(analyzeLogicSources({ "a.ts": source }).ir.modules[0]).code;
  const body = "export function f(): number { const xs: number[] = []; xs.push(1); return xs.length; }\n";
  assert.doesNotMatch(kotlin(body), /kotlin\.(?:run|collections)/);
  const taken = kotlin(`${body}export function mutableListOf(): number { return 1; }\nexport function run_(): number { const run = 1; return run; }\n`);
  assert.match(taken, /= kotlin\.collections\.mutableListOf</);
  assert.match(taken, /kotlin\.run \{ xs\.add/);
});
