// KILN-35/2: the properties of a component are separate getters on Android, there is no `props` object.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const repo = resolve(import.meta.dirname, "../..");
const HEAD = `import { createContext, createMemo, merge, omit, useContext } from "@plasma-media/kiln";
type P = { id: string; onPick?: (id: string) => void; children?: string };
function title(p: P): string { return p.id; }
function useShown(p: P) { return createMemo(() => p.id); }
function useLazy(id: () => string) { return createMemo(() => id()); }
const Ctx = createContext<P>();
function Below() { const value = useContext(Ctx); return <p>{value.id}</p>; }
function Card(p: P) { return <p>{p.id}</p>; }
`;

function compile(context: TestContext, body: string) {
  const root = mkdtempSync(join(tmpdir(), "kiln-props-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "tsconfig.json"), JSON.stringify({
    compilerOptions: { target: "ES2022", lib: ["ES2023", "DOM"], module: "ESNext", moduleResolution: "bundler",
      jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] } },
    include: ["src"],
  }));
  writeFileSync(join(root, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }));
  writeFileSync(join(root, "src/A.tsx"), `${HEAD}export function A(props: P) {\n${body}\n}\n`);
  const result = build({ config: join(root, "kiln.config.json"), target: "compose", out: join(root, "out") });
  const errors = result.diagnostics.filter(item => item.level === "error");
  const kotlin = () => readdirSync(join(root, "out/compose"), { recursive: true }).map(String).filter(file => file.endsWith(".kt"))
    .map(file => readFileSync(join(root, "out/compose", file), "utf8")).join("\n");
  return { errors, kotlin };
}

// `$` marks the place of the value; the error points there.
const WHOLE: [string, string][] = [
  ["argument of a function", "return <p>{title($props)}</p>;"],
  ["spread into an object", "const get = () => ({ ...$props });\nreturn <p>{get().id}</p>;"],
  ["element of an array", "const get = () => [$props];\nreturn <p>{get()[0].id}</p>;"],
  ["result of a function", "const get = () => $props;\nreturn <p>{get().id}</p>;"],
  ["shorthand field", "const get = () => ({ $props });\nreturn <p>{get().props.id}</p>;"],
  ["argument of a hook", "const shown = useShown($props);\nreturn <p>{shown()}</p>;"],
  ["value of a context", "return <Ctx value={$props}><Below /></Ctx>;"],
  ["value of a property", "return <Ctx value={true ? $props : $props}><Below /></Ctx>;"],
  ["copy in a handler", "return <button onClick={() => { const p = $props; p.onPick?.(p.id); }}>{props.id}</button>;"],
  ["destructuring in a handler", "return <button onClick={() => { const { id } = $props; props.onPick?.(id); }}>{props.id}</button>;"],
  ["reassignable copy", "let p = $props;\nreturn <p>{p.id}</p>;"],
  ["indexed read", "return <p>{$props[\"id\"]}</p>;"],
  ["an omit result", "const rest = omit(props, \"onPick\");\nreturn <p>{title($rest)}</p>;"],
  ["a merge result", "const full = merge({ children: \"-\" }, props);\nreturn <p>{title($full)}</p>;"],
  ["an alias", "const p = props;\nreturn <p>{title($p)}</p>;"],
  // Solid lists the properties which were passed, a native target only knows the declared ones.
  ["the list of names", "return <p>{String(Object.keys($props).length)}</p>;"],
];

for (const [name, marked] of WHOLE) {
  test(`KILN-35: props as a whole value is KLOG0014 — ${name}`, context => {
    const before = marked.slice(0, marked.indexOf("$")).split("\n");
    const line = HEAD.split("\n").length + before.length;
    const column = before.at(-1)!.length + 1;
    const { errors } = compile(context, marked.replaceAll("$", ""));
    assert.deepEqual([...new Set(errors.map(item => item.code))], ["KLOG0014"], JSON.stringify(errors));
    const found = errors.find(item => /used as a whole value/.test(item.message));
    assert.ok(found, JSON.stringify(errors));
    assert.deepEqual([found.line, found.column], [line, column], found.message);
  });
}

for (const [name, source] of [["omit", "omit(props, \"onPick\")"], ["an alias", "props"]]) {
  test(`KILN-35: children read through ${name} is KLOG0014`, context => {
    const { errors } = compile(context, `const p = ${source};\nreturn <div>{p.children}</div>;`);
    assert.deepEqual([...new Set(errors.map(item => item.code))], ["KLOG0014"], JSON.stringify(errors));
    assert.match(errors[0].message, /props\.children/);
  });
}

test("KILN-35: an alias of props reads the live getters", context => {
  const { errors, kotlin } = compile(context, `const p = props;
const q = (p as P);
const rest = omit(q, "children");
return <button onClick={() => p.onPick?.(q.id)}>{rest.id}</button>;`);
  assert.deepEqual(errors, []);
  const code = kotlin().slice(kotlin().indexOf("fun Screen_A("));
  assert.doesNotMatch(code, /\b(val (p|q|rest)\b|props\b|[pq]\.(id|onPick))/);
  assert.match(code, /__kiln_prop_onPick\(\)\?\.invoke\(__kiln_prop_id\(\)\)/);
});

test("KILN-35: an alias spreads into a component, fields and getters pass as before", context => {
  const { errors, kotlin } = compile(context, `const p = props;
const shown = useLazy(() => props.id);
return <div>
  <Card {...p} />
  <Card id={props.id} />
  <Ctx value={{ id: props.id }}><Below /></Ctx>
  <p>{shown() + title({ id: props.id })}</p>
</div>;`);
  assert.deepEqual(errors, []);
  assert.doesNotMatch(kotlin(), /[^.\w]props\b/);
});
