// KILN-41/1: every export of core/api/index.d.ts called from a custom hook in `.ts` and `.tsx`
// either builds cleanly on both targets with every Kotlin symbol bound, or fails with a Kiln diagnostic.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const repo = resolve(import.meta.dirname, "../..");

function compile(context: TestContext, files: Record<string, string>, target: "compose" | "dom") {
  const root = mkdtempSync(join(tmpdir(), "kiln-41-hook-api-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "src"));
  mkdirSync(join(root, "strings/en"), { recursive: true });
  writeFileSync(join(root, "strings/en/app.json"), JSON.stringify({ hello: "Hello" }));
  writeFileSync(join(root, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", lib: ["ES2023", "DOM"], module: "ESNext", moduleResolution: "bundler",
      jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(root, "kiln.config.json"), JSON.stringify({
    sourceRoot: "src", tsconfig: "tsconfig.json", translations: { root: "strings", locales: ["en"] },
  }));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, "src", name), text);
  const out = join(root, "out");
  const result = build({ config: join(root, "kiln.config.json"), target, out });
  const errors = result.diagnostics.filter(d => d.level === "error");
  const output = (suffix: RegExp) => errors.length ? "" : readdirSync(out, { recursive: true }).map(String)
    .filter(f => suffix.test(f)).map(f => readFileSync(join(out, f), "utf8")).join("\n");
  return { errors, output };
}

/** Every value exported by core/api/index.d.ts with a type-checked call inside a hook body. */
const CALLS: Record<string, { setup?: string; call: string; error?: string }> = {
  VirtualList: { call: "VirtualList({ items: [1], keyed: i => i, children: () => null })" },
  FocusGroup: { call: "FocusGroup({})" },
  Show: { call: "Show({ when: true })" },
  Switch: { call: "Switch({})" },
  Match: { call: "Match({ when: true })" },
  For: { call: "For({ each: [1], children: () => null })" },
  Loading: { call: "Loading({})" },
  Errored: { call: 'Errored({ fallback: "x" })' },
  createSignal: { call: "const [s] = createSignal(1); return untrack(() => String(s()));" },
  createContext: { call: "createContext(1); return '1';" },
  useContext: { setup: "const Ctx = createContext(1);\n", call: "return String(useContext(Ctx));" },
  createMemo: { call: "const m = createMemo(() => 1); return untrack(() => String(m()));" },
  untrack: { call: "return String(untrack(() => 1));" },
  flush: { call: "flush(); return '1';" },
  createEffect: { call: "createEffect(() => 1, () => {}); return '1';" },
  onCleanup: { call: "onCleanup(() => {}); return '1';" },
  omit: { call: 'omit({ a: 1, b: 2 }, "a"); return "1";' },
  merge: { call: "merge({ a: 1 }, { b: 2 }); return '1';" },
  useQueryClient: { call: "const qc = useQueryClient(); return String(qc !== null);" },
  useQuery: { call: 'const q = useQuery<number>({ queryKey: ["a"], queryFn: async () => 1 }); return untrack(() => String(q().status));' },
  useInfiniteQuery: { call: 'const q = useInfiniteQuery<number, number>({ queryKey: ["a"], initialPageParam: 0, queryFn: async (p: number) => p, getNextPageParam: () => null }); return untrack(() => String(q().status));' },
  useTranslation: { call: 'const { t } = useTranslation("app"); return t("hello");' },
  createFileRoute: { call: 'createFileRoute("/a")({ component: null }); return "1";' },
  useNavigate: { call: "const nav = useNavigate(); return String(nav !== null);" },
  useGoBack: { call: "const back = useGoBack(); return String(back !== null);" },
  useBackHandler: { call: "useBackHandler(() => true); return '1';" },
  useKeyHandler: { call: "useKeyHandler(() => true); return '1';" },
  useRouteParams: { call: "const p = useRouteParams(); return String(p !== null);" },
  useSearch: { call: "const s = useSearch<{ from?: string }>(); return String(s !== null);", error: "KROUTE0005" },
  useRouteContext: { call: "const c = useRouteContext(); return String(c !== null);" },
  logFrame: { call: 'logFrame("a", "b"); return "1";' },
  usePlatform: { call: 'return usePlatform() === "android" ? "a" : "w";' },
  useTvMode: { call: "const tv = useTvMode(); return untrack(() => String(tv()));" },
  useWindowClass: { call: "const wc = useWindowClass(); return untrack(() => wc());" },
  setTvMode: { call: "setTvMode(true); return '1';" },
  int: { call: "return String(intToNumber(int(1)));" },
  intAdd: { call: "return String(intToNumber(intAdd(int(1), int(2))));" },
  intSub: { call: "return String(intToNumber(intSub(int(1), int(2))));" },
  intMul: { call: "return String(intToNumber(intMul(int(1), int(2))));" },
  intDiv: { call: "return String(intToNumber(intDiv(int(1), int(2))));" },
  intMod: { call: "return String(intToNumber(intMod(int(1), int(2))));" },
  intNeg: { call: "return String(intToNumber(intNeg(int(1))));" },
  intToNumber: { call: "return String(intToNumber(int(1)));" },
  now: { call: "return String(now());" },
  monotonicNow: { call: "return String(monotonicNow());" },
  delay: { call: "const d = async () => { await delay(1); }; return String(d !== null);" },
  withAbort: { call: "const d = async () => withAbort(new AbortController().signal, async () => 1); return String(d !== null);" },
  withScopeAbort: { call: "const d = async () => withScopeAbort(async () => 1); return String(d !== null);" },
  errorMessage: { call: "return errorMessage(1);" },
  jsonDecode: { call: 'const r = jsonDecode<number>("1"); return String(r.ok);' },
  jsonEncode: { call: "return jsonEncode(1);" },
  invoke: { call: 'const d = async () => invoke<number, number, string>("c", 1); return String(d !== null);' },
  fetch: { call: 'const d = async () => fetch("u"); return String(d !== null);' },
  queryOptions: { call: 'const o = queryOptions({ queryKey: ["a"], queryFn: async () => 1 }); return String(o !== null);' },
  infiniteQueryOptions: { call: 'const o = infiniteQueryOptions({ queryKey: ["a"], initialPageParam: 0, queryFn: async ({ pageParam }: { pageParam: number }) => pageParam, getNextPageParam: () => null }); return String(o !== null);' },
  mutationOptions: { call: "const o = mutationOptions({ mutationFn: async (v: number) => v }); return String(o !== null);" },
  QueryClient: { call: "const qc = new QueryClient(); return String(qc !== null);" },
};

/** Exports a custom hook is allowed to call (hooks + logic builtins + setTvMode). */
const ALLOWED_IN_HOOK = new Set([
  "createSignal", "useContext", "createMemo", "untrack", "flush", "createEffect", "onCleanup",
  "useQueryClient", "useQuery", "useInfiniteQuery", "useTranslation",
  "useNavigate", "useGoBack", "useBackHandler", "useKeyHandler", "useRouteParams", "useSearch", "useRouteContext",
  "logFrame", "usePlatform", "useTvMode", "useWindowClass", "setTvMode",
  "int", "intAdd", "intSub", "intMul", "intDiv", "intMod", "intNeg", "intToNumber",
  "now", "monotonicNow", "delay", "withAbort", "withScopeAbort", "errorMessage",
  "jsonDecode", "jsonEncode", "invoke", "fetch",
  "queryOptions", "infiniteQueryOptions", "mutationOptions", "QueryClient",
]);

test("KILN-41/1: list covers every export of core/api/index.d.ts", () => {
  const source = readFileSync(join(repo, "core/api/index.d.ts"), "utf8");
  const exported = [...source.matchAll(/^export (?:declare )?(?:function|class|const) (\w+)/gm)].map(m => m[1]);
  assert.deepEqual(Object.keys(CALLS).sort(), [...new Set(exported)].sort());
});

function extraImports(name: string): string {
  const names = new Set([name]);
  if (/^int[A-Z]/.test(name) || name === "int") { names.add("int"); names.add("intToNumber"); }
  if (name === "useContext") names.add("createContext");
  if (["createSignal", "createMemo", "useQuery", "useInfiniteQuery", "useTvMode", "useWindowClass"].includes(name)) names.add("untrack");
  // Make the function a hook even when testing a pure logic builtin.
  if (!["createSignal", "useContext", "createMemo", "createEffect", "onCleanup",
    "useQueryClient", "useQuery", "useInfiniteQuery", "useTranslation",
    "useNavigate", "useGoBack", "useBackHandler", "useKeyHandler", "useRouteParams", "useSearch", "useRouteContext",
    "usePlatform", "useTvMode", "useWindowClass"].includes(name)) {
    names.add("createSignal");
  }
  return `import { ${[...names].join(", ")} } from "@plasma-media/kiln";\n`;
}

for (const ext of ["ts", "tsx"] as const) {
  for (const [name, spec] of Object.entries(CALLS)) {
    if (!ALLOWED_IN_HOOK.has(name)) continue;
    test(`KILN-41/1: ${name}() in a .${ext} hook builds cleanly with no unresolved Kotlin symbol`, context => {
      const hookMarker = ["createSignal", "useContext", "createMemo", "createEffect", "onCleanup",
        "useQueryClient", "useQuery", "useInfiniteQuery", "useTranslation",
        "useNavigate", "useGoBack", "useBackHandler", "useKeyHandler", "useRouteParams", "useSearch", "useRouteContext",
        "usePlatform", "useTvMode", "useWindowClass"].includes(name)
        ? "" : "const [_h] = createSignal(0); ";
      const hookSource = `${extraImports(name)}${spec.setup ?? ""}export function useProbe(): string {\n  ${hookMarker}${spec.call}\n}\n`;
      const screenSource = `import { useProbe } from "./useProbe";\nexport function Home() { const v = useProbe(); return <div>{v}</div>; }\n`;
      for (const target of ["compose", "dom"] as const) {
        const { errors, output } = compile(context, { [`useProbe.${ext}`]: hookSource, "Home.tsx": screenSource }, target);
        // The project here has no routes, which `useSearch` needs; a build with routes is in kiln75-search.test.ts.
        assert.deepEqual(errors.map(error => error.code), spec.error ? [spec.error] : [], `${name} in .${ext} (${target}): ${JSON.stringify(errors)}`);
        if (target === "compose" && !spec.error) {
          const kt = output(/\.kt$/);
          assert.doesNotMatch(kt, /\bkilnUi_usePlatform\b/, `unfolded kilnUi_usePlatform in Kotlin:\n${kt}`);
        }
      }
    });
  }
}
