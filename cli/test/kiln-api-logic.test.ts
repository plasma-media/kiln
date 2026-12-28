// KILN-36/1: a function of the Kiln API in a `.ts` module either works or is a build error — never a name without an import.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const repo = resolve(import.meta.dirname, "../..");

function compile(context: TestContext, files: Record<string, string>, target: "compose" | "dom") {
  const root = mkdtempSync(join(tmpdir(), "kiln-api-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "tsconfig.json"), JSON.stringify({
    compilerOptions: { target: "ES2022", lib: ["ES2023", "DOM"], module: "ESNext", moduleResolution: "bundler",
      jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] } },
    include: ["src"],
  }));
  writeFileSync(join(root, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, "src", name), text);
  const out = join(root, "out");
  const result = build({ config: join(root, "kiln.config.json"), target, out });
  const errors = result.diagnostics.filter(item => item.level === "error");
  const output = (suffix: RegExp) => errors.length ? "" : readdirSync(out, { recursive: true }).map(String)
    .filter(file => suffix.test(file)).map(file => readFileSync(join(out, file), "utf8")).join("\n");
  return { errors, output };
}

const SCREEN = `import { note } from "./m";\nexport function A() { return <p>{note(2)}</p>; }\n`;

/** Every value the API exports, with a call which type-checks. A new export fails the list test until it is here. */
const CALLS: Record<string, string> = {
  VirtualList: "VirtualList({ items: [1], keyed: i => i, children: () => null })", FocusGroup: "FocusGroup({})",
  Show: "Show({ when: true })", Switch: "Switch({})", Match: "Match({ when: true })",
  For: "For({ each: [1], children: () => null })", Loading: "Loading({})", Errored: 'Errored({ fallback: "x" })',
  createSignal: "createSignal(1)", createContext: "createContext(1)", useContext: "useContext(createContext(1))",
  createMemo: "createMemo(() => 1)", untrack: "untrack(() => 1)", flush: "flush()",
  createEffect: "createEffect(() => 1, () => {})", onCleanup: "onCleanup(() => {})",
  omit: 'omit({ a: 1, b: 2 }, "a")', merge: "merge({ a: 1 }, { b: 2 })",
  useQueryClient: "useQueryClient()", useQuery: 'useQuery({ queryKey: ["a"], queryFn: async () => 1 })',
  useInfiniteQuery: 'useInfiniteQuery({ queryKey: ["a"], initialPageParam: 0, queryFn: async (p: number) => p, getNextPageParam: () => null })',
  useTranslation: 'useTranslation("a")', createFileRoute: 'createFileRoute("/a")({ component: null })',
  useNavigate: "useNavigate()", useGoBack: "useGoBack()", useBackHandler: "useBackHandler(() => true)",
  useKeyHandler: "useKeyHandler(() => true)",
  useRouteParams: "useRouteParams()", useRouteContext: "useRouteContext()", useSearch: "useSearch<{ from?: string }>()", logFrame: 'logFrame("a", "b")',
  usePlatform: "usePlatform()", useTvMode: "useTvMode()", useWindowClass: "useWindowClass()", setTvMode: "setTvMode(true)",
  int: "int(1)", intAdd: "intAdd(int(1), int(2))", intSub: "intSub(int(1), int(2))", intMul: "intMul(int(1), int(2))",
  intDiv: "intDiv(int(1), int(2))", intMod: "intMod(int(1), int(2))", intNeg: "intNeg(int(1))",
  intToNumber: "intToNumber(int(1))", now: "now()", monotonicNow: "monotonicNow()", delay: "delay(1)",
  withAbort: "withAbort(new AbortController().signal, async () => 1)", withScopeAbort: "withScopeAbort(async () => 1)",
  errorMessage: "errorMessage(1)", jsonDecode: 'jsonDecode<number>("1")', jsonEncode: "jsonEncode(1)",
  invoke: 'invoke<number, number, string>("c", 1)', fetch: 'fetch("u")',
  queryOptions: 'queryOptions({ queryKey: ["a"], queryFn: async () => 1 })',
  infiniteQueryOptions: 'infiniteQueryOptions({ queryKey: ["a"], initialPageParam: 0, queryFn: async ({ pageParam }: { pageParam: number }) => pageParam, getNextPageParam: () => null })',
  mutationOptions: "mutationOptions({ mutationFn: async (v: number) => v })", QueryClient: "new QueryClient()",
};

/** Called in a plain `.ts` function these work on both targets; every other export is an error there. */
const WORKS = new Set(["untrack", "flush", "logFrame", "int", "intAdd", "intSub", "intMul", "intDiv", "intMod", "intNeg",
  "intToNumber", "now", "monotonicNow", "delay", "withAbort", "withScopeAbort", "errorMessage", "jsonDecode", "jsonEncode",
  "invoke", "fetch", "queryOptions", "infiniteQueryOptions", "mutationOptions", "QueryClient"]);

test("KILN-36: the list covers every value of the API", () => {
  const source = readFileSync(join(repo, "core/api/index.d.ts"), "utf8");
  const exported = [...source.matchAll(/^export (?:declare )?(?:function|class|const) (\w+)/gm)].map(match => match[1]);
  assert.deepEqual(Object.keys(CALLS).sort(), [...new Set(exported)].sort());
});

const imports = (name: string) => `import { ${name}${/^int[A-Z]/.test(name) ? ", int" : ""}${name === "useContext" ? ", createContext" : ""} } from "@plasma-media/kiln";\n`;

/** A name of the API written as a call or a value in the output must be bound by it. */
function checkBound(name: string, output: (suffix: RegExp) => string) {
  const js = output(/logic[\\/]m\.mjs$/), kotlin = output(/MLogic\.kt$/);
  const bare = new RegExp(`(?<![.\\w$:])${name}\\s*[(<]|::${name}\\b`);
  // The logic runtime declares these three under the names of the API.
  if (!["queryOptions", "infiniteQueryOptions", "mutationOptions"].includes(name)) assert.doesNotMatch(kotlin, bare, `${name} is printed bare in Kotlin:\n${kotlin}`);
  if (new RegExp(`(?<![.\\w$])${name}\\s*\\(`).test(js)) {
    assert.match(js, new RegExp(`import \\{[^}]*(?<![\\w$])${name}(?![\\w$])[^}]*\\} from`), `${name} has no import:\n${js}`);
  }
}

for (const [name, call] of Object.entries(CALLS)) {
  test(`KILN-36: ${name}() in a .ts function works or is an error`, context => {
    const source = `${imports(name)}export function probe(): void { ${call}; }\nexport function note(n: number): string { probe(); return "1"; }\n`;
    for (const target of ["compose", "dom"] as const) {
      const { errors, output } = compile(context, { "m.ts": source, "A.tsx": SCREEN }, target);
      if (WORKS.has(name)) assert.deepEqual(errors, []);
      else {
        assert.ok(errors.length, `${name}: ${target} built`);
        assert.ok(errors.every(item => item.line > 0 && item.column > 0), JSON.stringify(errors));
      }
      checkBound(name, output);
    }
  });

  // `const x = flush` would print `::flush`: nothing imports such a name, on any target.
  test(`KILN-36: ${name} as a value is an error`, context => {
    for (const source of [
      `${imports(name)}export function note(n: number): string { const x = ${name}; return String(x === x); }\n`,
      `${imports(name)}export function note(n: number): string { const x = { ${name} }; return String(x === x); }\n`,
    ]) {
      for (const target of ["compose", "dom"] as const) {
        const { errors } = compile(context, { "m.ts": source, "A.tsx": SCREEN }, target);
        assert.ok(errors.length, `${name}: ${target} built\n${source}`);
      }
    }
  });
}

test("KILN-36: untrack, flush and logFrame are imported and renamed in the output", context => {
  const source = 'import { flush as f, logFrame, untrack } from "@plasma-media/kiln";\n' +
    'export function note(n: number): string { f(); logFrame("a", "b"); return String(untrack(() => n)); }\n';
  const web = compile(context, { "m.ts": source, "A.tsx": SCREEN }, "dom").output(/logic[\\/]m\.mjs$/);
  assert.match(web, /import \{ flush as __kiln_flush, untrack as __kiln_untrack \} from "solid-js";/);
  assert.match(web, /import \{ logFrame as __kiln_logFrame \} from "@plasma-media\/kiln-runtime-web";/);
  const kotlin = compile(context, { "m.ts": source, "A.tsx": SCREEN }, "compose").output(/MLogic\.kt$/);
  for (const call of ["kilnFlush()", 'kilnLogFrame("a", "b")', "kilnUntrack({"]) assert.ok(kotlin.includes(call), kotlin);
  assert.doesNotMatch(kotlin, /app\.kiln\.runtime|androidx/, "logic must not depend on the interface");
});

// `$` marks the error.
const ERRORS: [string, string, RegExp, Record<string, string>?][] = [
  ["omit points at the spread", 'import { omit } from "@plasma-media/kiln";\nexport function note(n: number): string { const o = $omit({ a: 1, b: 2 }, "a"); return String(o.b); }', /spread|\.\.\./],
  ["merge points at the spread", 'import { merge } from "@plasma-media/kiln";\nexport function note(n: number): string { const o = $merge({ a: 1 }, { b: 2 }); return String(o.b); }', /\.\.\./],
  ["a renamed value", 'import { flush as f } from "@plasma-media/kiln";\nexport function note(n: number): string { const x = $f; return String(x === x); }', /flush/],
  ["a re-export", 'export { $flush } from "@plasma-media/kiln";\nexport function note(n: number): string { return "1"; }', /flush/],
  ["an export of an import", 'import { flush } from "@plasma-media/kiln";\nexport { $flush };\nexport function note(n: number): string { return "1"; }', /flush/],
  ["a star re-export", '$export * from "@plasma-media/kiln";\nexport function note(n: number): string { return "1"; }', /\*/],
  ["a namespace import", 'import * as $k from "@plasma-media/kiln";\nexport function note(n: number): string { k.flush(); return "1"; }', /import \{/],
  ["a value at the top of a module", 'import { now } from "@plasma-media/kiln";\nconst clock = $now;\nexport function note(n: number): string { return String(clock === clock); }', /now/],
  ["a built-in as a callback", 'import { int } from "@plasma-media/kiln";\nexport function note(n: number): string { return String([1, 2].map($int).length); }', /int/],
  ["an async callback of untrack", 'import { untrack } from "@plasma-media/kiln";\nexport async function load(): Promise<void> { await $untrack(async () => 1); }\nexport function note(n: number): string { return "1"; }', /async/],
  ["merge in a handler of a component", 'export function note(n: number): string { return "1"; }', /\.\.\./, {
    "A.tsx": `import { merge } from "@plasma-media/kiln";\nimport { note } from "./m";\nexport function A() {\n  return <button onClick={() => { const o = $merge({ a: 1 }, { b: 2 }); note(o.b); }}>{note(1)}</button>;\n}\n`,
  }],
  ["omit in a function of a .tsx module", 'export function note(n: number): string { return "1"; }', /\.\.\./, {
    "A.tsx": `import { omit } from "@plasma-media/kiln";\nfunction rest(): number { return $omit({ a: 1, b: 2 }, "a").b; }\nexport function A() { return <p>{rest()}</p>; }\n`,
  }],
];

for (const [name, marked, message, screen] of ERRORS) {
  test(`KILN-36: ${name}`, context => {
    const file = screen ? "A.tsx" : "m.ts";
    const text = screen ? screen["A.tsx"] : marked;
    const before = text.slice(0, text.indexOf("$")).split("\n");
    const clean = (value: string) => value.replace("$omit", "omit").replace("$merge", "merge").replace(/\$(?!\{)/g, "");
    const files = { "m.ts": clean(marked), "A.tsx": screen ? clean(screen["A.tsx"]) : SCREEN };
    for (const target of ["compose", "dom"] as const) {
      const { errors } = compile(context, files, target);
      const found = errors.find(item => message.test(item.message) && item.file.endsWith(file));
      assert.ok(found, `${target}: ${JSON.stringify(errors)}`);
      assert.deepEqual([found.line, found.column], [before.length, before.at(-1)!.length + 1], found.message);
    }
  });
}
