// KILN-32: свои хуки, значения уровня модуля, контекст — где их вызов разрешён и что печатается.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { build, check } from "../src/index.ts";

const repo = fileURLToPath(new URL("../../", import.meta.url));

function project(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-hooks-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  mkdirSync(join(root, "node_modules/@plasma-media"), { recursive: true });
  symlinkSync(join(repo, "cli"), join(root, "node_modules/@plasma-media/kiln"), "dir");
  const all = {
    "kiln.config.json": JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }),
    "tsconfig.json": readFileSync(join(repo, "conformance/hooks-project/tsconfig.json"), "utf8"),
    ...files,
  };
  for (const [name, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return { root, config: join(root, "kiln.config.json"), out: join(root, "out") };
}

const hooks = `import { createEffect, createSignal, useQuery } from "@plasma-media/kiln";
export function useCounter() {
  const [count, setCount] = createSignal(0);
  return { count, add: () => setCount(count() + 1) };
}
`;
const screen = (body: string, top = "") => `import { Box, Show, createEffect, createSignal, useQuery } from "@plasma-media/kiln";
import { useCounter } from "../hooks";
${top}
export default function Home() {
  const [flag, setFlag] = createSignal(false);
${body}
}
`;

const errorsOf = (context: TestContext, source: string, extra: Record<string, string> = {}) => {
  const { config } = project(context, { "src/hooks.ts": hooks, "src/screens/Home.tsx": source, ...extra });
  return check({ config }).diagnostics.filter(d => d.level === "error");
};

const forbidden: [string, string, RegExp, string?][] = [
  ["a handler", `  return <Button onClick={() => { useCounter(); }} />;`, /in a callback or an event handler/],
  ["a memo", `  return <Box id={createSignal(1)[0]() > 0 ? "a" : "b"} />;`, /inside JSX/],
  ["a condition", `  if (flag()) { useCounter(); }\n  return <Box />;`, /in a condition/],
  ["a ternary", `  const c = flag() ? useCounter() : null;\n  return <Box />;`, /in a condition/],
  ["the right of &&", `  const c = flag() && useCounter().count() > 0;\n  return <Box />;`, /in a condition/],
  ["a loop", `  for (let i = 0; i < 2; i++) { useCounter(); }\n  return <Box />;`, /in a loop/],
  ["after an early return", `  if (flag()) return <Box />;\n  const c = useCounter();\n  return <Box />;`, /after an early return/],
  ["try", `  try { useCounter(); } catch (e) {}\n  return <Box />;`, /inside try/],
  ["an effect", `  createEffect(() => useCounter(), () => {});\n  return <Box />;`, /in a callback/],
  ["an async function", `  return <Box />;`, /in an async function/, `async function late() { useCounter(); }`],
  ["a query handler of the screen", `  return <Button onClick={() => { useQuery({ queryKey: ["a"], queryFn: async () => 1 }); }} />;`, /in a callback/],
  ["a value", `  const run = [useCounter];\n  return <Box />;`, /can only be called/],
  ["the module", `  return <Box />;`, /at the top level of a module/, `const early = useCounter();`],
];

for (const [name, body, message, top] of forbidden) {
  test(`KLOG0026: a hook call in ${name} is a build error with the reason`, context => {
    const errors = errorsOf(context, screen(body, top));
    const found = errors.filter(d => d.code === "KLOG0026");
    assert.ok(found.length >= 1 && found.some(d => message.test(d.message)), JSON.stringify(errors.map(d => [d.code, d.line, d.message])));
  });
}

test("a hook calls hooks, reading hooks stay where they were, onCleanup may be conditional", context => {
  const errors = errorsOf(context, `import { Box, Show, onCleanup, useTvMode } from "@plasma-media/kiln";
import { useBoth } from "../both";
export default function Home() {
  const both = useBoth(true);
  return <Box id={useTvMode()() ? "tv" : "other"}><Show when={both.count() > 0}><Box /></Show></Box>;
}
`, { "src/both.ts": `import { onCleanup } from "@plasma-media/kiln";
import { useCounter } from "./hooks";
export const useBoth = (keep: boolean) => {
  const counter = useCounter();
  if (keep) onCleanup(() => {});
  return counter;
};
` });
  assert.deepEqual(errors, []);
});

test("the reason names the chain: a function is a hook because of what it calls", context => {
  const errors = errorsOf(context, screen(`  return <Button onClick={() => { wrapper(); }} />;`,
    `function wrapper() { return useCounter(); }`));
  assert.match(errors[0].message, /Hook wrapper\(\) \(it calls the hook useCounter\(\)\) can not be called in a callback/);
});

test("on the web a hook module is its own source, imported by the path of the output", context => {
  const { config, out } = project(context, {
    "src/hooks.ts": hooks,
    "src/screens/Home.tsx": screen(`  const counter = useCounter();\n  return <Box id={String(counter.count())} />;`),
  });
  assert.deepEqual(build({ config, target: "dom", out }).diagnostics.filter(d => d.level === "error"), []);
  assert.match(readFileSync(join(out, "dom/ui/hooks.ts"), "utf8"), /from "solid-js"/);
  assert.match(readFileSync(join(out, "dom/ui/screens/Home.tsx"), "utf8"), /from "\.\.\/hooks\.ts"/);
});

test("KILN-30: a signal of a module of another platform does not keep the module", context => {
  const { config, out } = project(context, {
    "src/tv.ts": `import { createMemo, createSignal } from "@plasma-media/kiln";
const [name, setName] = createSignal("tv-only-state");
export const label = createMemo(() => name());
`,
    "src/screens/Home.tsx": `import { Box, usePlatform } from "@plasma-media/kiln";
import { label } from "../tv";
export default function Home() {
  return <Box id={usePlatform() === "tizen" ? label() : "web"} />;
}
`,
  });
  assert.deepEqual(build({ config, target: "dom", platform: "tizen", out }).diagnostics.filter(d => d.level === "error"), []);
  assert.match(readFileSync(join(out, "dom/ui/tv.ts"), "utf8"), /tv-only-state/);
  rmSync(out, { recursive: true });
  assert.deepEqual(build({ config, target: "dom", platform: "web", out }).diagnostics.filter(d => d.level === "error"), []);
  assert.equal(existsSync(join(out, "dom/ui/tv.ts")), false);
  assert.doesNotMatch(readFileSync(join(out, "dom/ui/screens/Home.tsx"), "utf8"), /\.\.\/tv/);
});

test("createEffect at the top level of a module is a build error which says why", context => {
  const errors = errorsOf(context, screen(`  return <Box />;`, `createEffect(() => 1, () => {});`));
  assert.ok(errors.some(d => d.code === "KLOG0026" && /never disposes such an effect/.test(d.message)), JSON.stringify(errors));
});

const theme = `import { createContext } from "@plasma-media/kiln";
export const Required = createContext<string>();
export const Optional = createContext<string>("d");
`;
const contextScreen = (body: string) => `import { Box, For, useContext } from "@plasma-media/kiln";
import { Optional, Required } from "../theme";
export default function Home() {
  const flag = true;
${body}
}
`;
const contextCases: [string, string, RegExp][] = [
  ["a context without a default in a condition", `  if (flag) { const v = useContext(Required); }\n  return <Box />;`, /in a condition/],
  ["a context without a default in a slot", `  return <For each={["a"]}>{item => { const v = useContext(Required); return <Box id={v + item} />; }}</For>;`, /in a slot of a component/],
  ["a context not named directly", `  const ctx = Required;\n  const v = useContext(ctx);\n  return <Box />;`, /needs a context named directly/],
  ["createContext in a component", `  const c = createContext<string>();\n  return <Box />;`, /creates a new context on every call/],
];
for (const [name, body, message] of contextCases) {
  test(`KLOG0026: ${name}`, context => {
    const source = contextScreen(body).replace("For, useContext", "For, createContext, useContext");
    const errors = errorsOf(context, source, { "src/theme.ts": theme });
    assert.ok(errors.some(d => d.code === "KLOG0026" && message.test(d.message)), JSON.stringify(errors.map(d => [d.code, d.message])));
  });
}

test("a context with a default may be read in a condition and inside markup", context => {
  const source = contextScreen(`  if (flag) { const v = useContext(Optional); }\n  return <Box id={useContext(Optional)} />;`);
  assert.deepEqual(errorsOf(context, source, { "src/theme.ts": theme }), []);
});

test("useQuery of a value which is not query options is a build error", context => {
  const errors = errorsOf(context, `import { Box, useQuery } from "@plasma-media/kiln";
export default function Home() {
  const options = { queryKey: ["a"], queryFn: async () => 1, label: "extra" };
  const q = useQuery(options);
  return <Box id={q().status} />;
}
`);
  assert.ok(errors.some(d => d.code === "KLOG0014" && /useQuery\(\) of this value/.test(d.message)), JSON.stringify(errors.map(d => [d.code, d.message])));
});

test("a ternary inside Text is its text on Android, as on the web", context => {
  const { config, out } = project(context, {
    "src/screens/Home.tsx": `import { Box, Text, createSignal } from "@plasma-media/kiln";
export default function Home() {
  const [on] = createSignal(true);
  return <Box><Text>{on() ? String(1) : String(2)}</Text></Box>;
}
`,
  });
  assert.deepEqual(build({ config, target: "compose", out }).diagnostics.filter(d => d.level === "error"), []);
  const kotlin = readFileSync(join(out, "compose/m_screens/m_Home_2e_tsx/Screen_Home.kt"), "utf8");
  assert.doesNotMatch(kotlin, /BasicText\(text = ""/);
  assert.match(kotlin, /kilnUiTruthy\(on\(\)\)/);
});

test("KLOG0026: a loop with return in the setup of a hook can not be run once", context => {
  const errors = errorsOf(context, screen(`  const n = usePick();\n  return <Box id={String(n)} />;`, `function usePick() {
  const [items] = createSignal([1, 2]);
  for (const item of items()) { if (item > 1) return item; }
  return 0;
}`));
  assert.ok(errors.some(d => d.code === "KLOG0026" && /can not be run once/.test(d.message)), JSON.stringify(errors.map(d => [d.code, d.message])));
});
