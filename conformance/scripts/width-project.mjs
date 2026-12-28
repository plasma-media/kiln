// KILN-73: sizes in motion between lengths and percentages. Every case is written as an element and as a
// component root; a button walks three states. `conformance/width.mjs` has them in Chromium,
// CompiledWidthTransitionTest holds Android to the same file.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** `[parent, state 0, state 1, state 2, transitioned properties, extra transition rules]`. */
export const CASES = {
  toPercent: ["column", "width: 100px", "width: 100%", "width: 50%", "width"],
  fromPercent: ["column", "width: 50%", "width: 120px", "width: 100%", "width"],
  percents: ["column", "width: 25%", "width: 75%", "width: 40%", "width"],
  tall: ["column", "width: 60px; height: 6px", "width: 60px; height: 100%", "width: 60px; height: 50%", "height"],
  least: ["column", "width: 40px; min-width: 60px", "width: 40px; min-width: 50%", "width: 40px; min-width: 80px", "min-width"],
  most: ["column", "width: 100%; max-width: 50%", "width: 100%; max-width: 120px", "width: 100%; max-width: 75%", "max-width"],
  basis: ["row", "flex-basis: 80px; flex-shrink: 0", "flex-basis: 60%; flex-shrink: 0", "flex-basis: 120px; flex-shrink: 0", "flex-basis"],
  calc: ["column", "width: var(--w)", "width: calc(100% - 40px)", "width: calc(50% - 300px)", "width"],
  padded: ["column", "width: 100px; padding: 0 10px", "width: 100%; padding: 0 10px", "width: 50%; padding: 0 10px", "width"],
  rigid: ["row", "width: 100px; flex-shrink: 0", "width: 100%; flex-shrink: 0", "width: 50%; flex-shrink: 0", "width"],
  capped: ["row", "width: 100px; max-width: 150px", "width: 100%; max-width: 150px", "width: 50px; max-width: 150px", "width"],
  delayed: ["column", "width: 100px", "width: 100%", "width: 50%", "width", "transition-delay: 1000ms;"],
  instant: ["column", "width: 100px", "width: 100%", "width: 50%", "width", "transition-duration: 0ms;"],
  shifted: ["column", "width: 40px; margin-left: 0px", "width: 40px; margin-left: 100px", "width: 40px; margin-left: 20px", "margin-left"],
  flexed: ["row", "flex: 1; max-width: 100px", "flex: 1; max-width: 100%", "flex: 1; max-width: 50%", "max-width"],
  media: ["column", "width: 80px", "width: 100%", "width: 30%", "width"],
  content: ["content", "width: 100px", "width: 140px", "width: 60px", "width", "", "width: 100%"],
  listed: ["list", "width: 100px", "width: 140px", "width: 60px", "width", "", "width: 100%"],
  placed: ["absolute", "position: absolute; left: 0; top: 0; width: 100px", "position: absolute; left: 20px; top: 0; width: 100%", "position: absolute; left: 40px; top: 0; width: 50%", "width, left"],
};

export const FORMS = ["element", "component"];

export function writeWidthProject(directory) {
  const source = join(directory, "src");
  mkdirSync(source, { recursive: true });
  const css = [
    ".screen { display: flex; flex-direction: column; width: 960px; height: 720px; }",
    ".go { width: 100px; height: 20px; }",
    ".column { display: flex; flex-direction: column; align-items: flex-start; width: 400px; height: 18px; }",
    ".row { display: flex; flex-direction: row; width: 400px; height: 18px; }",
    ".content { display: flex; flex-direction: row; width: 400px; height: 18px; }",
    ".list { display: flex; width: 400px; height: 18px; }",
    ".absolute { position: relative; width: 400px; height: 18px; }",
    ".inner { display: flex; width: 100%; height: 4px; background-color: #222222; }",
  ];
  const components = [];
  const rows = [];
  for (const [name, [parent, ...states]] of Object.entries(CASES)) {
    const [zero, one, two, property, extra = "", unused] = states;
    const list = property.split(", ").map(p => `${p} 2000ms linear`).join(", ");
    css.push(`.${name} { height: 12px; ${zero}; background-color: #2288ff; transition: ${list}; ${extra} }`,
      `.${name}One { ${one}; }`, `.${name}Two { ${two}; }`);
    if (unused) css.push(`.${name}Never { ${unused}; }`);
    const classes = (step, never) => `[s.${name}, { ${unused ? `[s.${name}Never]: ${never}, ` : ""}[s.${name}One]: ${step} === 1, [s.${name}Two]: ${step} === 2 }]`;
    const inner = id => `<div id={${id}} class={s.inner} />`;
    components.push(`function C_${name}(props: { id: string; inner: string; step: number }) {\n` +
      `  return <div id={props.id} class={${classes("props.step", `String(props.id) === "none"`)}}>${inner("props.inner")}</div>;\n}`);
    for (const form of FORMS) {
      const id = `${name}_${form}`;
      const child = key => form === "component"
        ? `<C_${name} id={${key}} inner={${key} + "_in"} step={step()} />`
        : `<div id={${key}} class={${classes("step()", `String(${key}) === "none"`)}}>${inner(`${key} + "_in"`)}</div>`;
      rows.push(parent === "list"
        ? `    <VirtualList id="${id}_list" class={s.list} direction="horizontal" items={["${id}"]} keyed={(item: string) => item}>\n` +
          `      {item => ${child("item()")}}\n    </VirtualList>`
        : parent === "content"
          ? `    <div class={s.content}><div>${child(`"${id}"`)}</div></div>`
          : `    <div class={s.${parent}}>${child(`"${id}"`)}</div>`);
    }
  }
  // A media query and a class of the same property: the query holds in the window of the test.
  css.push("@media (min-width: 500px) { .media { width: 160px; } }");
  writeFileSync(join(source, "width.module.css"), css.join("\n") + "\n");
  writeFileSync(join(source, "Widths.tsx"), `import { createSignal, VirtualList } from "@plasma-media/kiln";
import s from "./width.module.css";

${components.join("\n")}

export function Widths() {
  const [step, setStep] = createSignal(0);
  return <div class={s.screen}>
    <button id="go" class={s.go} onClick={() => setStep((step() + 1) % 3)} />
${rows.join("\n")}
  </div>;
}
`);
  writeDrift(source);
  writeLists(source);
  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", lib: ["ES2023", "DOM"], module: "ESNext", moduleResolution: "bundler", jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(directory, "theme.json"), JSON.stringify({ version: 1, tokens: { "--w": "90px" } }));
  writeFileSync(join(directory, "kiln.config.json"), JSON.stringify({ tokens: "theme.json", sourceRoot: "src", tsconfig: "tsconfig.json" }));
  return ["Widths", "Drift", "Lists"];
}

/** An absolute component root whose width is a percentage and whose place a \`@keyframes\` moves. */
function writeDrift(source) {
  writeFileSync(join(source, "drift.module.css"), `.screen { position: relative; width: 400px; height: 100px; }
.drift { position: absolute; left: 0px; top: 0; width: 25%; height: 20px; animation: drift 2000ms linear both; background-color: #2288ff; }
@keyframes drift { from { left: 0px; } to { left: 200px; } }
`);
  writeFileSync(join(source, "Drift.tsx"), `import s from "./drift.module.css";

function Mover() {
  return <div id="mover" class={s.drift} />;
}

export function Drift() {
  return <div class={s.screen}><Mover /></div>;
}
`);
}

/** Part 2: an empty literal beside a list, in a signal, a memo, \`each\` and a handler. */
function writeLists(source) {
  writeFileSync(join(source, "lists.module.css"), ".lists { display: flex; flex-direction: column; }\n");
  writeFileSync(join(source, "Lists.tsx"), `import { createMemo, createSignal, For } from "@plasma-media/kiln";
import s from "./lists.module.css";

interface Card { id: string }
interface Row { id: string; cards: Card[] }

export function Lists() {
  const [rows] = createSignal<Row[]>([{ id: "a", cards: [{ id: "b" }] }]);
  const [want, setWant] = createSignal("a");
  const [picked, setPicked] = createSignal<Card[]>([]);
  const found = createMemo(() => rows().find((row: Row) => row.id === want())?.cards ?? []);
  const either = createMemo(() => want() === "a" ? found() : []);
  return <div class={s.lists}>
    <For each={rows().find((row: Row) => row.id === want())?.cards ?? []} keyed={(item: Card) => item.id}>
      {item => <span id={"each_" + item().id}>{item().id}</span>}
    </For>
    <span id="memo">{String(found().length) + String(either().length) + String(picked().length)}</span>
    <button id="next" onClick={() => {
      const next = rows().find((row: Row) => row.id === "z")?.cards ?? [];
      next.push({ id: "n" });
      setPicked(want() === "a" ? next : []);
      setWant("z");
    }} />
  </div>;
}
`);
}
