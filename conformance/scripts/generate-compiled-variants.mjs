// Compiles the conditional CSS cases of `conformance/variants.cases.mjs` with the real Kiln CLI for
// CompiledVariantsParityTest.
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "@plasma-media/kiln/cli";
import { cases } from "../variants.cases.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = resolve(process.argv[2] ?? join(repoRoot, "targets/compose/runtime/ui/build/generated/compiled-variants-tests"));

/** A `Box` of a case is a flex container, as `div` is under the reset of the Chromium reference. */
const tags = { Dialog: "dialog", Box: "div", Text: "span", Button: "button", Input: "input" };
/** First in the sheet, so that any `display` of the case wins over it. */
const flexBox = ".kbox { display: flex }\n";

const pascal = name => "Variant" + name.split("-").map(part => part[0].toUpperCase() + part.slice(1)).join("");

function source(testCase) {
  const name = pascal(testCase.name);
  const components = [];
  const classes = (node, box = node.tag === "Box" || node.tag === "Dialog") => {
    const fixed = [...(box ? ["kbox"] : []), ...node.classes].map(entry => `s.${entry}`);
    const toggled = (node.toggle ?? []).map(entry => `{ [s.${entry}]: props.on }`);
    const all = [...fixed, ...toggled];
    return all.length === 1 && !toggled.length ? `class={${all[0]}}` : `class={[${all.join(", ")}]}`;
  };
  const element = node => {
    if (node.tag === "VirtualList") {
      const vertical = node.direction === "vertical";
      const inner = (node.itemChildren ?? []).map(place).join("");
      const item = inner ? `<div id={x()} class={[s.kbox, s.${node.item}]}>${inner}</div>` : `<div id={x()} class={[s.kbox, s.${node.item}]} />`;
      return `<VirtualList id="${node.id}" ${classes(node)} items={${node.count === 1 ? "props.items.slice(0, 1)" : "props.items"}} keyed={(x: string) => x} ` +
        `direction="${vertical ? "vertical" : "horizontal"}"${node.itemSize === null ? "" : ` itemSize={${vertical ? 100 : 60}}`}>{(x) => ${item}}</VirtualList>`;
    }
    if (node.each) return `<For each={props.items}>{(x) => <div id={x} ${classes(node, true)} />}</For>`;
    const attributes = [node.id ? `id="${node.id}"` : "", classes(node),
      node.tag === "Input" ? `value=""` : "",
      node.disabled ? "disabled={props.on}" : ""].filter(Boolean).join(" ");
    const spaced = { both: "{props.word} {props.word}", yes: "{props.word} {props.on ? props.word : props.word}",
      no: "{props.word}\n{props.word}" }[node.spaced];
    const children = spaced ?? (node.tag === "Text" || node.title !== undefined ? "{props.word}" : (node.children ?? []).map(place).join(""));
    const tag = tags[node.tag];
    // `wrap`: the element is the root of that many components, and its children come through their slots.
    if (node.wrap) {
      let inner = `<${tag} ${attributes}>{props.children}</${tag}>`;
      let component = "";
      for (let level = 0; level < node.wrap; level++) {
        component = `Slot${components.length}`;
        components.push(`function ${component}(props: { on: boolean; word: string; children: Children }) {\n  return ${inner};\n}`);
        inner = `<${component} on={props.on} word={props.word}>{props.children}</${component}>`;
      }
      return `<${component} on={props.on} word={props.word}>${children}</${component}>`;
    }
    return children ? `<${tag} ${attributes}>${children}</${tag}>` : `<${tag} ${attributes} />`;
  };
  /** An element of a parent, possibly behind `<Show>` or in a component of its own. */
  const place = node => {
    if (node.component) {
      const component = `Part${components.length}`;
      const body = element(node);
      const items = body.includes("props.items") ? ["; items: string[]", " items={props.items}"] : ["", ""];
      components.push(`function ${component}(props: { on: boolean; word: string${items[0]} }) {\n  return ${body};\n}`);
      return `<${component} on={props.on} word={props.word}${items[1]} />`;
    }
    return node.leaveWhenOn ? `<Show when={!props.on}>${element(node)}</Show>` : element(node);
  };
  const root = element(testCase.root);
  const tsx = [
    `import { For, Show, VirtualList, type Children } from "@plasma-media/kiln";`,
    `import s from "./${name}.module.css";`,
    ...components,
    `export function ${name}(props: { on: boolean; word: string; items: string[] }) {`,
    `  return ${root};`,
    "}",
  ].join("\n");
  return { name, tsx, css: flexBox + testCase.css };
}

rmSync(outDir, { recursive: true, force: true });
const work = join(outDir, "_work");
const screens = join(work, "src/screens");
mkdirSync(screens, { recursive: true });
writeFileSync(join(work, "tsconfig.json"), JSON.stringify({
  compilerOptions: {
    target: "ES2022", module: "ESNext", moduleResolution: "Bundler", jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
    paths: { "@plasma-media/kiln": [join(repoRoot, "core/api/index.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repoRoot, "core/api/jsx-runtime.d.ts")] },
  },
  include: ["src/**/*", join(repoRoot, "core/api/css.d.ts")],
}));
writeFileSync(join(work, "kiln.config.json"), JSON.stringify({
  version: 1, sourceRoot: "src", tsconfig: "tsconfig.json", outDir: "out",
}));

// State kept across variant changes has no Chromium reference: the browser never unmounts.
const stateCase = {
  name: "VariantStateKept",
  css: `.kbox { display: flex }
    .wrap { position: relative; width: 300px; height: 200px; flex-direction: column; align-items: start }
    .k { width: 80px; height: 40px } .moved { width: 80px; height: 40px } .box { flex-direction: column }
    .gone { display: none }
    @media (min-width: 600px) { .moved { position: absolute; right: 0; bottom: 0 } .wrap { flex-direction: row } }`,
  tsx: `import { createSignal } from "@plasma-media/kiln";
import s from "./VariantStateKept.module.css";
function Moving() {
  const [count, setCount] = createSignal(0);
  return <button id="moving" class={s.moved} aria-label={String(count())} onClick={() => setCount(count() + 1)}>{String(count())}</button>;
}
function Inside(props: { id: string }) {
  const [count, setCount] = createSignal(0);
  return <button id={props.id} class={s.k} aria-label={String(count())} onClick={() => setCount(count() + 1)}>{String(count())}</button>;
}
export function VariantStateKept(props: { on: boolean; word: string; items: string[] }) {
  const [own, setOwn] = createSignal(0);
  return (
    <div class={[s.kbox, s.wrap]}>
      <Moving />
      <Inside id="turned" />
      <div class={[s.kbox, s.box, { [s.gone]: props.on }]}>
        <Inside id="hidden" />
        <button id="parent" class={s.k} aria-label={String(own())} onClick={() => setOwn(own() + 1)}>{String(own())}</button>
      </div>
    </div>
  );
}
`,
};

const sources = cases.map(source);
for (const entry of [...sources, stateCase]) {
  writeFileSync(join(screens, `${entry.name}.tsx`), entry.tsx);
  writeFileSync(join(screens, `${entry.name}.module.css`), entry.css);
}
const result = build({ config: join(work, "kiln.config.json"), target: "compose", out: join(work, "out") });
const errors = result.diagnostics.filter(diagnostic => diagnostic.level === "error");
if (errors.length) {
  console.error(JSON.stringify(errors, null, 2));
  process.exit(1);
}
cpSync(join(work, "out/compose"), join(outDir, "compose"), { recursive: true });

// One function per group: a single list of every case would be one ever-growing class initializer.
const groups = [];
for (let from = 0; from < cases.length; from += 40) groups.push(cases.slice(from, from + 40).map((testCase, at) => {
  const i = from + at;
  return `    CompiledVariantCase(${JSON.stringify(testCase.name)}) { on -> ` +
    `kiln.generated.m_screens.m_${sources[i].name}_2e_tsx.Screen_${sources[i].name}(` +
    `on = on, word = ${JSON.stringify(testCase.word ?? "IIII")}, items = mutableListOf("i0", "i1", "i2")) },`;
}));
const registry = [
  "package app.kiln.runtime",
  "",
  "import androidx.compose.runtime.Composable",
  "",
  "internal class CompiledVariantCase(val name: String, val render: @Composable (on: Boolean) -> Unit)",
  "",
  "internal val compiledVariantCases: List<CompiledVariantCase> =",
  `    ${groups.map((_, i) => `compiledVariantCases${i}()`).join(" +\n        ")}`,
  "",
  ...groups.flatMap((group, i) => [`private fun compiledVariantCases${i}(): List<CompiledVariantCase> = listOf(`,
    ...group, ")", ""]),
  "internal val compiledStateCase = CompiledVariantCase(\"state-kept\") { on ->",
  "    kiln.generated.m_screens.m_VariantStateKept_2e_tsx.Screen_VariantStateKept(" +
    "on = on, word = \"\", items = mutableListOf())",
  "}",
  "",
];
mkdirSync(join(outDir, "app/kiln/runtime"), { recursive: true });
writeFileSync(join(outDir, "app/kiln/runtime/CompiledVariantCases.kt"), registry.join("\n"));
if (!process.env.KILN_KEEP_VARIANT_SOURCES) rmSync(work, { recursive: true, force: true });
console.log(`Generated ${cases.length} compiled variant screens.`);
