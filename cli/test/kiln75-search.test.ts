// KILN-75: `useSearch<T>()` is checked against the routes from which the call is reached.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const repo = resolve(import.meta.dirname, "../..");

/** Routes by URL path: the component, which `screens` exports, and the text of its search schema. */
type Routes = Record<string, [string, string]>;

function compile(context: TestContext, screens: string, routes: Routes, files: Record<string, string> = {},
  targets: readonly ("compose" | "dom")[] = ["compose", "dom"]) {
  const root = mkdtempSync(join(tmpdir(), "kiln-75-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (name: string, text: string) => {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  };
  write("tsconfig.json", JSON.stringify({
    compilerOptions: {
      target: "ES2022", lib: ["ES2023", "DOM"], module: "ESNext", moduleResolution: "bundler",
      jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  write("kiln.config.json", JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json",
    ...(Object.keys(routes).length ? { routeRoot: "src/routes" } : {}) }));
  write("src/screens.tsx", `import { For, Show, createMemo, useSearch } from "@plasma-media/kiln";\n${screens}`);
  for (const [path, [component, search]] of Object.entries(routes)) {
    write(`src/routes/${path === "/" ? "index" : path.slice(1)}.ts`,
      `import { createFileRoute } from "@plasma-media/kiln";\nimport { ${component} } from "../screens";\n` +
      `export const Route = createFileRoute("${path}")({ component: ${component}, search: ${search} });\n`);
  }
  for (const [name, text] of Object.entries(files)) write(`src/${name}`, text);
  return targets.map(target => build({ config: join(root, "kiln.config.json"), target, out: join(root, "out-" + target) })
    .diagnostics.filter(item => item.level === "error"));
}

const screen = (name: string, type: string, extra = "") =>
  `export function ${name}() { const search = useSearch${type}(); ${extra} return <div />; }\n`;
const read = (name: string, type: string) =>
  `export function ${name}() { const search = useSearch${type}(); return <div>{search().from ?? ""}</div>; }\n`;

function clean(context: TestContext, screens: string, routes: Routes, files?: Record<string, string>) {
  for (const errors of compile(context, screens, routes, files)) assert.deepEqual(errors, []);
}

function refused(context: TestContext, screens: string, routes: Routes, expected: RegExp[], files?: Record<string, string>) {
  for (const errors of compile(context, screens, routes, files)) {
    // A type which the logic profile does not take, such as `any`, is reported by it as well.
    const found = errors.filter(item => item.code === "KROUTE0005");
    assert.equal(found.length, 1, JSON.stringify(errors));
    for (const pattern of expected) assert.match(found[0].message, pattern);
  }
}

const home: Routes = { "/": ["Home", '{ from: "string?", page: "number", on: "boolean?" }'] };

test("KILN-75: a type which fits its route builds", context => {
  clean(context, read("Home", "<{ from?: string; page: number; on?: boolean }>"), home);
  clean(context, read("Home", "<{ from: string | undefined }>"), home);
});

test("KILN-75: a call without a type shows the call to write", context => {
  refused(context, screen("Home", ""), home, [/needs the type/, /useSearch<\{ from\?: string; on\?: boolean; page: number \}>\(\)/]);
});

for (const [type, why] of [
  ["<any>", /not an object type/], ["<string>", /not an object type/], ["<unknown>", /not an object type/],
  ["<Record<string, string>>", /index signature/], ["<string[]>", /index signature/], ["<() => string>", /function|not an object/],
  ["<{ from?: string } | { page: number }>", /not an object type/], ["<{ from?: \"a\" | \"b\" }>", /any value of its kind/],
  ["<{ from?: \"a\" }>", /any value of its kind/], ["<{ on?: true }>", /any value of its kind/],
  ["<{ from: string | null }>", /any value of its kind/], ["<{ from?: string | number }>", /any value of its kind/],
  ["<{ from?: { a: string } }>", /any value of its kind/], ["<{ from(): string }>", /any value of its kind/],
  ["<{}>", /no fields/],
] as const) {
  test(`KILN-75: ${type} is no type of search parameters`, context => {
    refused(context, screen("Home", type), home, [why, /Hint: write useSearch</]);
  });
}

test("KILN-75: a field which no reaching route declares", context => {
  refused(context, screen("Home", "<{ form?: string }>"), home, [/declares form \(declared here: from, on, page\)/]);
  refused(context, screen("Home", "<{ from?: string }>"), { "/": ["Home", "{}"] }, [/declare no search field/]);
});

test("KILN-75: a field of another kind", context => {
  refused(context, screen("Home", "<{ page?: string }>"), home, [/page is a string here and a number in \//]);
});

test("KILN-75: a required field which a route may not have", context => {
  refused(context, screen("Home", "<{ from: string }>"), home, [/from is required/, /from\?: string/]);
  const two = read("Home", "<{ from?: string }>") + screen("Other", "<{ page: number }>") +
    "export function Both() { return <div><Part /></div>; }\nfunction Part() { const s = useSearch<{ page: number }>(); return <div>{s().page}</div>; }\n";
  refused(context, two.replace('screen("Other"', ""), {
    "/": ["Home", '{ from: "string?" }'], "/b": ["Both", '{ page: "number" }'], "/c": ["Other", "{}"],
  }, [/page is required|declares page/]);
});

test("KILN-75: a project without routes", context => {
  refused(context, screen("Home", "<{ from?: string }>"), {}, [/the project has no routes/]);
});

test("KILN-75: only the routes which reach a call count", context => {
  // `page` is required: `/other` does not declare it and does not reach the child.
  clean(context, `
function Part() { const s = useSearch<{ page: number }>(); return <div>{s().page}</div>; }
function Wrap(props: { children?: import("@plasma-media/kiln/jsx-runtime").JSX.Element }) { return <div>{props.children}</div>; }
export function Home() { return <Wrap><Part /></Wrap>; }
export function Other() { return <Wrap />; }
`, { "/": ["Home", '{ page: "number" }'], "/other": ["Other", "{}"] });
});

test("KILN-75: children, hooks, recursion and modules are followed", context => {
  const base: Routes = { "/": ["Home", '{ page: "number" }'], "/other": ["Other", "{}"] };
  for (const other of [
    "export function Other() { return <div><Part /></div>; }",
    "export function Other() { return <Wrap><Part /></Wrap>; }",
    "export function Other() { return <Tree depth={1} />; }\nfunction Tree(props: { depth: number }) { return <div><Show when={props.depth}><Tree depth={props.depth - 1} /></Show><Part /></div>; }",
    "export function Other() { return <div>{format()}</div>; }\nfunction format() { return usePage(); }",
  ]) {
    refused(context, `
function usePage() { const s = useSearch<{ page: number }>(); return createMemo(() => s().page); }
function Part() { const page = usePage(); return <div>{page()}</div>; }
function Wrap(props: { children?: import("@plasma-media/kiln/jsx-runtime").JSX.Element }) { return <div>{props.children}</div>; }
export function Home() { return <Part />; }
${other}
`, base, [/page is required here, and \/other may not have it|declares page/]);
  }
});

test("KILN-75: what no route reaches, or what is passed as a value, is checked against every route", context => {
  const routes: Routes = { "/": ["Home", '{ page: "number" }'], "/other": ["Other", "{}"] };
  refused(context, `
export function Lonely() { const s = useSearch<{ page: number }>(); return <div>{s().page}</div>; }
export function Home() { return <div />; }
export function Other() { return <div />; }
`, routes, [/\/other may not have it/]);
  refused(context, `
function Part() { const s = useSearch<{ page: number }>(); return <div>{s().page}</div>; }
function Slot(props: { view?: typeof Part }) { return <div>{typeof props.view}</div>; }
export function Home() { return <Slot view={Part} />; }
export function Other() { return <div />; }
`, routes, [/\/other may not have it/]);
});

test("KILN-75: a type of another file, an interface and an intersection", context => {
  const files = { "types.ts": "export interface Paged { page?: number }\nexport type Search = Paged & { from?: string };\n" };
  clean(context, `import type { Search } from "./types";\n${read("Home", "<Search>")}`, home, files);
});

test("KILN-75: odd field names build", context => {
  clean(context, `export function Home() {
  const s = useSearch<{ class?: string; object?: string; "a-b"?: string; __proto__?: string }>();
  return <div>{(s().class ?? "") + (s().object ?? "") + (s()["a-b"] ?? "") + (s().__proto__ ?? "")}</div>;
}`, { "/": ["Home", '{ class: "string?", object: "string?", "a-b": "string?", __proto__: "string?" }'] });
});

test("KILN-75: a list of the keys of a value with optional fields is refused", context => {
  const source = (use: string, top = "") => `${top}export function Home() {
  const s = useSearch<{ from?: string; page: number }>();
  return <div>{${use}}</div>;
}`;
  for (const use of ["Object.keys(s()).join()", "Object.values(s()).length", "Object.entries(s()).length",
    "JSON.stringify(s())", "Object.keys({ ...s() }).join()", "JSON.stringify({ inner: s() })", "JSON.stringify([s()])"]) {
    refused(context, source(use), home, [/absent optional parameters/]);
  }
  refused(context, source("keys(s())", "function keys(value: { from?: string; page: number }) { return Object.keys(value).join(); }\n"),
    home, [/absent optional parameters/]);
  // Without an optional field both targets list the same keys.
  clean(context, `export function Home() {
  const s = useSearch<{ page: number }>();
  return <div>{Object.keys(s()).join()}</div>;
}`, home);
});

test("KILN-75: useSearch is called by its name", context => {
  refused(context, `const hook = useSearch;\nexport function Home() { return <div>{typeof hook}</div>; }`, home,
    [/only be called by its name/]);
});

test("KILN-75: the same places as useRouteParams", context => {
  for (const errors of compile(context, `
export function Home() { const run = () => { useSearch<{ from?: string }>(); }; return <button onClick={run} />; }
`, home)) {
    assert.deepEqual(errors.map(item => item.code), ["KLOG0026"]);
  }
});

test("KILN-75: a value read once in a body is reported as for useRouteParams", context => {
  for (const errors of compile(context, `
export function Home() { const s = useSearch<{ from?: string }>(); const { from } = s(); return <div>{from}</div>; }
`, home)) {
    assert.deepEqual(errors.map(item => item.code), ["KLOG0027"]);
  }
});

test("KILN-75: navigate passes search of several kinds from a screen", context => {
  const source = (search: string) => `import { useNavigate } from "@plasma-media/kiln";
export function Home() {
  const navigate = useNavigate();
  return <button onClick={() => navigate({ to: "/", search: ${search} })} />;
}`;
  clean(context, source('{ from: "a", page: 2, on: true }'), home);
  // A spread is refused: it is never lowered to a search without its keys.
  const [spread] = compile(context, source('{ ...{ from: "a" }, page: 2 }'), home, {}, ["compose"]);
  assert.ok(spread.some(item => item.code === "KROUTE0003"), JSON.stringify(spread));
  for (const errors of compile(context, source("{ page: \"2\" }"), home)) {
    assert.deepEqual(errors.map(item => item.code), ["KROUTE0003"]);
  }
  for (const errors of compile(context, source('{ page: 1, __proto__: "a" }'),
    { "/": ["Home", '{ page: "number", __proto__: "string?" }'] })) {
    assert.ok(errors.some(item => item.code === "KROUTE0003" && /prototype/.test(item.message)), JSON.stringify(errors));
  }
});

test("KILN-75: a default export of a name does not widen the routes", context => {
  clean(context, `
function Part() { const s = useSearch<{ page: number }>(); return <div>{s().page}</div>; }
export default Part;
export function Home() { return <Part />; }
export function Other() { return <div />; }
`, { "/": ["Home", '{ page: "number" }'], "/other": ["Other", "{}"] });
});

test("KILN-75: reads in a class, initialFocus, a query key and a prop of a child build", context => {
  clean(context, `
type Search = { from?: string };
function Child(props: { given: Search }) { return <div>{props.given.from ?? ""}</div>; }
export function Home() {
  const s = useSearch<Search>();
  const q = useQuery({ queryKey: ["a", s().from ?? ""], queryFn: async () => 1 });
  return <FocusGroup id="g" targets={["a"]} initialFocus={s().from ?? "a"}>
    <button id="a" class={{ [styles.on]: s().from === "x" }} />
    <Child given={s()} />
    <Child given={{ ...s() }} />
    <span>{q().data === undefined ? s().from ?? "" : ""}</span>
  </FocusGroup>;
}
import styles from "./screens.module.css";
import { FocusGroup, useQuery } from "@plasma-media/kiln";
`, { "/": ["Home", '{ from: "string?" }'] }, { "screens.module.css": ".on { opacity: 0.5; }\n" });
});
