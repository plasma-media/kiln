// KILN-33: тело компонента, слота и хука выполняется один раз — чтение сигнала там ошибка сборки.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { check } from "../src/index.ts";

const repo = fileURLToPath(new URL("../../", import.meta.url));

const state = `import { createContext, createMemo, createSignal, useContext, type Accessor } from "@plasma-media/kiln";
export const [total, setTotal] = createSignal(0);
export const Theme = createContext<Accessor<string>>(() => "dark");
export const Plain = createContext<() => string>(() => "dark");
export const current = () => total() + 1;
export function twice(read: Accessor<number>) { return read() * 2; }
export function title(props: { id: string }) { return props.id + "!"; }
export function format(value: number) { return String(value); }
export function useCounter() {
  const [count, setCount] = createSignal(0);
  return { count, double: () => count() * 2, add: () => setCount(value => value + 1) };
}
`;

/** Строка `body` — тело компонента `Home`; `top` — объявления модуля. */
const screen = (body: string, top = "") => `import { For, Show, createEffect, createMemo, createSignal, merge, omit, onCleanup, untrack, useContext, useInfiniteQuery, useQuery, useRouteParams, type Accessor } from "@plasma-media/kiln";
import { Plain, Theme, current, format, title, total, twice, useCounter } from "../state";
${top}
export default function Home(props: { id: string; initialPage: number; on: () => void; fmt: (value?: number) => string }) {
  const [count, setCount] = createSignal(0);
  const counter = useCounter();
${body}
}
`;

function errors(context: TestContext, source: string, extra: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), "kiln-reactivity-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  mkdirSync(join(root, "node_modules/@plasma-media"), { recursive: true });
  symlinkSync(join(repo, "cli"), join(root, "node_modules/@plasma-media/kiln"), "dir");
  const all = {
    "kiln.config.json": JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }),
    "tsconfig.json": readFileSync(join(repo, "conformance/hooks-project/tsconfig.json"), "utf8"),
    "src/state.ts": state,
    "src/screens/Home.tsx": source,
    ...extra,
  };
  for (const [name, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return check({ config: join(root, "kiln.config.json") }).diagnostics.filter(d => d.level === "error");
}

const bad: [name: string, body: string, message: RegExp, top?: string][] = [
  ["an accessor", `  const x = count();\n  return <span>{x}</span>;`, /^count\(\) is read once/],
  ["a prop", `  const x = props.id;\n  return <span>{x}</span>;`, /^props\.id is read once/],
  ["a destructured prop", `  const { id } = props;\n  return <span>{id}</span>;`, /^props is read once/],
  ["a prop through omit", `  const rest = omit(props, "on");\n  const x = rest.id;\n  return <span>{x}</span>;`, /^rest\.id/],
  ["a prop through merge", `  const all = merge({ extra: 1 }, props);\n  const x = all.id;\n  return <span>{x}</span>;`, /^all\.id/],
  ["a prop through an alias", `  const same = props;\n  const x = same.id;\n  return <span>{x}</span>;`, /^same\.id/],
  ["a context accessor", `  const x = useContext(Theme)();\n  return <span>{x}</span>;`, /^useContext\(Theme\)\(\)/],
  ["a context getter", `  const theme = useContext(Plain);\n  const x = theme();\n  return <span>{x}</span>;`, /^theme\(\)/],
  ["a module signal", `  const x = total();\n  return <span>{x}</span>;`, /^total\(\)/],
  ["a project function", `  const x = current();\n  return <span>{x}</span>;`, /total\(\) \(through current\(\)\)/],
  ["a local function", `  const label = () => props.id;\n  const x = label();\n  return <span>{x}</span>;`, /props\.id \(through label\(\)\)/],
  ["an accessor given to a function", `  const x = twice(count);\n  return <span>{x}</span>;`, /count\(\) \(through twice\(\)\)/],
  ["props given to a function", `  const x = title(props);\n  return <span>{x}</span>;`, /props \(through title\(\)\)/],
  ["a value given to a function", `  const x = format(count());\n  return <span>{x}</span>;`, /^count\(\)/],
  ["a hook result", `  const x = counter.count();\n  return <span>{x}</span>;`, /^counter\.count\(\)/],
  ["a derived hook getter", `  const x = counter.double();\n  return <span>{x}</span>;`, /^counter\.double\(\)/],
  ["an array callback", `  const x = [1, 2].map(item => item + count());\n  return <span>{x[0]}</span>;`, /^count\(\)/],
  ["a query result", `  const query = useQuery({ queryKey: ["a"], queryFn: async () => [1] });\n  const x = query().data;\n  return <span>{String(x)}</span>;`, /^query\(\)/],
  ["a signal in a query key", `  const query = useQuery({ queryKey: ["a", count()], queryFn: async () => 1 });\n  return <span>{query().status}</span>;`, /^count\(\)/],
  ["a signal in enabled", `  const query = useInfiniteQuery({ queryKey: ["a"], initialPageParam: 1, enabled: count() > 0, queryFn: async (page: number) => page, getNextPageParam: () => null });\n  return <span>{query().status}</span>;`, /^count\(\)/],
  ["a condition", `  if (props.id !== "") { setCount(1); }\n  return <div />;`, /^props\.id/],
  ["a root ternary", `  return count() > 0 ? <div /> : <span />;`, /^count\(\)/],
  ["a slot", `  return <For each={[1]} keyed={item => item}>{item => { const x = item(); return <span>{x}</span>; }}</For>;`, /^item\(\) is read once here: a slot of Home/],
  ["a slot returning a value", `  return <For each={[1]} keyed={item => item}>{item => item() + count()}</For>;`, /is read once here: a slot of Home/],
  ["a hook body", `  const x = useLate();\n  return <span>{x}</span>;`, /the hook useLate/,
    `function useLate() { const [n] = createSignal(1); const x = n(); return x; }`],
  ["a hook returning a value", `  const x = useSnapshot();\n  return <span>{x.value}</span>;`, /the hook useSnapshot/,
    `function useSnapshot() { const [n] = createSignal(1); return { value: n() }; }`],
];

for (const [name, body, message, top] of bad) {
  test(`KLOG0027: ${name} read in the setup`, context => {
    const found = errors(context, screen(body, top));
    assert.ok(found.some(d => d.code === "KLOG0027" && message.test(d.message) && /createMemo/.test(d.message) && /untrack/.test(d.message)),
      JSON.stringify(found.map(d => [d.code, d.line, d.message])));
  });
}

const good: [name: string, body: string][] = [
  ["markup", `  return <span>{[props.id, String(count()), String(current()), String(counter.double())].join(" ")}</span>;`],
  ["createMemo and functions", `  const a = createMemo(() => count() + current());\n  const b = () => props.id;\n  return <span>{[b(), String(a())].join(" ")}</span>;`],
  ["createEffect and onCleanup", `  createEffect(() => count() + counter.count(), value => setCount(value));\n  onCleanup(() => setCount(count()));\n  return <div />;`],
  ["a handler and a timer", `  setTimeout(() => setCount(count() + 1), 10);\n  return <button onClick={() => { setCount(current()); props.on(); }} />;`],
  ["untrack", `  const x = untrack(() => count() + Number(props.id));\n  return <span>{x}</span>;`],
  ["an initial value", `  const [a] = createSignal(props.id);\n  const [b] = createSignal(count() + 1);\n  return <span>{[a(), String(b())].join(" ")}</span>;`],
  ["an initial prop", `  const page = props.initialPage;\n  return <span>{page}</span>;`],
  ["a callback call", `  props.on();\n  return <div />;`],
  ["a call of a function prop which takes a parameter", `  const x = props.fmt();\n  return <span>{x}</span>;`],
  ["a plain context", `  const theme = useContext(Theme);\n  return <span>{theme()}</span>;`],
  ["query options from props and the route", `  const params = useRouteParams();\n  const query = useQuery({ queryKey: ["a", props.id, params().id ?? ""], enabled: props.id !== "", queryFn: async () => title({ id: props.id }) });\n  return <span>{query().status}</span>;`],
  ["a function given to a hook", `  return <span>{String(counter.count())}</span>;`],
  ["children as the root", `  return <>{count()}</>;`],
];

for (const [name, body] of good) {
  test(`KLOG0027: ${name} is not a problem`, context => {
    const found = errors(context, screen(body));
    assert.deepEqual(found.map(d => [d.code, d.line, d.message]), []);
  });
}
