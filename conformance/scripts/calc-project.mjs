// KILN-78: `calc()` with factors, parentheses and nesting. `conformance/calc.mjs` has the screen in Chromium,
// CompiledCalcTest holds Android to the same file.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** Boxes of 10 px height in a column of 300 px, by id. */
export const WIDTHS = {
  mul: "width: calc(100px * 0.4)",
  reversed: "width: calc(0.4 * var(--h))",
  divided: "width: calc(var(--h) / 4)",
  none: "width: calc(100px * 0)",
  negative: "width: calc(100px * -0.4)",
  negated: "width: calc(2 * (3px + 1px) * -1)",
  turned: "width: calc(-1 * -40px)",
  divisor: "width: calc(100px / -2 + 80px)",
  parens: "width: calc(100px - (20px - 5px))",
  deep: "width: calc(((10px)) * (2 + 1))",
  scalar: "width: calc(100px * (1 / 4))",
  nested: "width: calc(calc(100px * 0.4) + 1px)",
  variable: "width: var(--c)",
  through: "width: calc(var(--c) + 1px)",
  exponent: "width: calc(1e2px + 1px)",
  upper: "width: CALC(100px + 1px)",
  third: "width: calc(100px / 3)",
  rest: "width: calc(100px - 100px / 3 * 3)",
  share: "width: calc((100% - 20px) / 3)",
  halved: "width: calc(50% * 0.5)",
  sum: "width: calc(50% - 6px)",
  under: "width: calc(10% - 50px)",
  inverted: "width: calc(100% * -1)",
  least: "width: 10px; min-width: calc(10px * 3)",
  most: "width: 100%; max-width: calc(100px * 0.5)",
  leastUnder: "width: 10px; min-width: calc(10px * -3)",
  tall: "width: 10px; height: calc(var(--h) * 0.4)",
  short: "width: 10px; height: 80px; max-height: calc(100px / 5)",
  high: "width: 10px; height: auto; min-height: calc(10px * 3)",
  moved: "width: 20px; position: relative; left: calc(10px * -2)",
  media: "width: 100px",
};

const CSS = [
  ":root { --h: 100px; --c: calc(100px * 0.4); --accent: #ff0000; }",
  '[data-theme="alt"] { --accent: #00ffff; --c: calc(100px * 0.4); }',
  ".screen { display: flex; flex-direction: column; align-items: flex-start; width: 960px; }",
  ".go { width: 100px; height: 20px; }",
  ".column { display: flex; flex-direction: column; align-items: flex-start; width: 300px; flex-shrink: 0; }",
  ".row { display: flex; width: 200px; height: 10px; }",
  ".grown { flex: 1 1 calc(10px * 2); }",
  ".other { flex: 1 1 0px; }",
  ".fixed { flex-grow: 0; flex-shrink: 0; flex-basis: calc(100px / 4); }",
  ".empty { flex: 0 0 calc(10px * -2); }",
  ".stack { display: flex; flex-direction: column; width: 100px; height: 100px; }",
  ".based { flex: 0 0 calc(20px * 2); }",
  ".anchor { display: flex; position: relative; width: 200px; height: 100px; }",
  ".first { position: absolute; left: calc(-1 * 10px); top: calc(100px / 4); width: 20px; height: 10px; }",
  ".last { position: absolute; right: calc(10px * -1); bottom: calc((100% - 20px) / 4); width: 20px; height: 10px; }",
  ".inset { position: absolute; inset: calc(5px * 2) calc(10px * 3) calc(50% - 10px * 2) calc(100px / 5); }",
  ".thirdLeft { position: absolute; left: calc(100% / 3); top: 0; width: calc(100% / 4); height: 10px; }",
  "@media (min-width: 500px) { .w_media { width: calc(100px * 0.4); } }",
  ".focus { width: calc(100px * 0.8); height: 10px; }",
  ".focus:focus { width: calc(100px * 0.6); }",
  ".classed { width: calc(100px * 0.4); height: 10px; }",
  ".classedOn { width: calc(100px * 1.2); }",
  ".gliding { width: calc(100px * 0.4); height: 10px; transition: width 1000ms linear; }",
  ".glidingOn { width: calc(100px / 2 * 3); }",
  ".sharing { width: calc(100% / 3); height: 10px; transition: width 1000ms linear; }",
  ".sharingOn { width: calc((100% - 20px) / 2); }",
  "@keyframes grow { from { width: calc(100px * 0.2); } to { width: calc(100px * 0.6); } }",
  ".animated { width: 100px; height: 10px; animation: grow 100ms linear forwards; }",
  ".themed { width: var(--c); height: 10px; background-color: var(--accent); }",
  ...Object.entries(WIDTHS).map(([name, css]) => `.w_${name} { height: 10px; flex-shrink: 0; ${css}; }`),
];

const box = (id, name = id) => `      <div id="${id}" class={s.${name}} />`;

const SCREEN = `import { createSignal } from "@plasma-media/kiln";
import s from "./calc.module.css";

export function Calc() {
  const [on, setOn] = createSignal(false);
  return <div class={s.screen}>
    <button id="go" class={s.go} onClick={() => setOn(value => !value)} aria-label={String("go")} />
    <div class={s.column}>
${Object.keys(WIDTHS).map(name => box(name, `w_${name}`)).join("\n")}
      <button id="focused" class={s.focus} aria-label={String("focused")} />
      <div id="classed" class={[s.classed, { [s.classedOn]: on() }]} />
      <div id="gliding" class={[s.gliding, { [s.glidingOn]: on() }]} />
      <div id="sharing" class={[s.sharing, { [s.sharingOn]: on() }]} />
${box("animated")}
      <div data-theme="alt">
${box("themed")}
      </div>
    </div>
    <div class={s.row}>
${box("grown")}
${box("other")}
    </div>
    <div class={s.row}>
${box("fixed")}
${box("empty")}
${box("after", "fixed")}
    </div>
    <div class={s.stack}>
${box("based")}
${box("below", "based")}
    </div>
    <div class={s.anchor}>
${box("first")}
${box("last")}
${box("inset")}
${box("thirdLeft")}
    </div>
  </div>;
}
`;

export function writeCalcProject(directory) {
  const source = join(directory, "src");
  mkdirSync(source, { recursive: true });
  writeFileSync(join(source, "calc.module.css"), CSS.join("\n") + "\n");
  writeFileSync(join(source, "Calc.tsx"), SCREEN);
  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: { jsx: "preserve", jsxImportSource: "@plasma-media/kiln", module: "ESNext", moduleResolution: "bundler",
      target: "ES2023", lib: ["ES2023", "DOM"], strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] } },
    include: ["src"],
  }));
  writeFileSync(join(directory, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }));
  return ["Calc"];
}
