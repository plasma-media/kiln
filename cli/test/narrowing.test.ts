// KILN-37: a read which TypeScript narrowed either compiles for Kotlin or is a Kiln error with a hint.
// That the accepted forms run alike is held by the fixtures `37_*` and the screen `Narrow` of kiln34.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const repo = resolve(import.meta.dirname, "../..");

function compile(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-narrow-"));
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
  const errors = build({ config: join(root, "kiln.config.json"), target: "compose", out }).diagnostics.filter(item => item.level === "error");
  const kotlin = () => readdirSync(out, { recursive: true }).map(String).filter(file => /MLogic\.kt$/.test(file))
    .map(file => readFileSync(join(out, file), "utf8")).join("\n");
  return { errors, kotlin };
}

const SCREEN = `import { run } from "./m";\nexport function A() { return <p>{run()}</p>; }\n`;
const HEAD = `interface E { s: string; n: number | null }
type H = { f: E | null };
const e: E = { s: "a", n: 1 };
`;

/** The value may be replaced between the check and the read: JavaScript goes on, `!!` would throw. */
const CHANGED: Record<string, string> = {
  "a variable written by a closure": `export function run(): string { let v: E | null = e; const clear = () => { v = null; }; if (v !== null) { clear(); return v.s; } return ""; }`,
  "a field of such a variable": `export function run(): string { let h: H = { f: e }; const clear = () => { h = { f: null }; }; if (h.f !== null) { clear(); return h.f.s; } return ""; }`,
  "a variable of the module": `let v: E | null = e;\nfunction clear(): void { v = null; }\nexport function run(): string { if (v !== null) { clear(); return v.s; } return ""; }`,
  "an element of an array": `export function run(): string { const xs: (E | null)[] = [e]; const clear = () => { xs[0] = null; }; if (xs[0] !== null) { clear(); return xs[0].s; } return ""; }`,
  "an element after a mutating method": `export function run(): string { const xs: (E | null)[] = [e, null]; if (xs[0] !== null) { xs.reverse(); return xs[0].s; } return ""; }`,
  "a read in a loop which replaces the value": `export function run(): string { let v: E | null = e; const clear = () => { v = null; }; let o = ""; if (v !== null) { for (let i = 0; i < 2; i += 1) { o += v.s; clear(); } } return o; }`,
  "a callback of a builtin in between": `export function run(): string { let v: E | null = e; const clear = () => { v = null; }; if (v !== null) { [1].forEach(() => clear()); return v.s; } return ""; }`,
  "a number in a template": `export function run(): string { let h: { n: number | null } = { n: 1 }; const clear = () => { h = { n: null }; }; if (h.n !== null) { clear(); return \`\${h.n}\`; } return ""; }`,
  "an await in a closure which reads an outer variable": `export function run(): string { let v: E | null = e; const read = async () => { if (v === null) return ""; await Promise.all([]); return v.s; }; v = null; return ""; }`,
};

for (const [name, source] of Object.entries(CHANGED)) {
  test(`KILN-37: ${name} is a build error with a hint`, context => {
    const { errors } = compile(context, { "m.ts": HEAD + source, "A.tsx": SCREEN });
    assert.deepEqual([...new Set(errors.map(item => item.code))], ["KLOG0015"], JSON.stringify(errors));
    assert.match(errors[0].message, /copy it into a const before the check\. Hint: const value = /);
  });
}

test("KILN-37: a field of the props may change across an await", context => {
  const { errors } = compile(context, { "A.tsx": `import { createSignal, delay } from "@plasma-media/kiln";
function B(props: { item: { s: string } | null }) {
  const [out, setOut] = createSignal("");
  return <button onClick={async () => {
    if (props.item !== null) { await delay(0); setOut(props.item.s); }
  }}><span>{out()}</span></button>;
}
export function A() { return <B item={{ s: "a" }} />; }
` });
  assert.deepEqual(errors.map(item => item.code), ["KLOG0015"], JSON.stringify(errors));
});

test("KILN-37: a variant of a union reached through the props wants a const", context => {
  const { errors } = compile(context, { "A.tsx": `import { createMemo } from "@plasma-media/kiln";
type Step = { kind: "mark"; s: string } | { kind: "idle" };
function B(props: { step: Step }) {
  const text = createMemo(() => props.step.kind === "mark" ? props.step.s : "");
  return <p>{text()}</p>;
}
export function A() { return <B step={{ kind: "idle" }} />; }
` });
  assert.deepEqual(errors.map(item => item.code), ["KLOG0015"], JSON.stringify(errors));
});

test("KILN-37: where Kotlin narrows itself the code has no assertion", context => {
  const { errors, kotlin } = compile(context, { "A.tsx": SCREEN, "m.ts": `${HEAD}
function a(h: H): string { if (h.f === null) return ""; return h.f.s; }
function b(h: H): string { return h.f !== null ? h.f.s : ""; }
function c(h: H): string { if (h.f !== null && h.f.n !== null) return String(h.f.n + 1); return ""; }
function d(v: E | null): string { if (v === null) return ""; return v.s; }
export function run(): string { const h: H = { f: e }; return a(h) + b(h) + c(h) + d(e); }` });
  assert.deepEqual(errors, []);
  assert.doesNotMatch(kotlin(), /!!/);
});
