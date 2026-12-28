// KILN-73: a `transition` or `@keyframes` state which the generator declares is a state somebody reads.
// A declared and unread one is a property which silently lost its value, as `width` did.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "../../../cli/src/index.ts";
import { writeWidthProject } from "../../../conformance/scripts/width-project.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
/** Every Kiln project of the repository; the negative ones do not build and give nothing to look at. */
const FIXTURES = ["fixtures", "bench", "bench/ui-proto", "conformance"].flatMap(root =>
  readdirSync(join(repo, root), { withFileTypes: true }).filter(entry => entry.isDirectory() && entry.name !== "node_modules")
    .flatMap(entry => readdirSync(join(repo, root, entry.name)).filter(name => /(^|\.)kiln\.config\.json$/.test(name))
      .map(name => join(root, entry.name, name))));

/** Every state of one component which nothing but its declaration mentions, and every running value a caller drops. */
function unread(directory: string): string[] {
  const found: string[] = [];
  for (const file of readdirSync(directory, { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".kt")) continue;
    for (const part of readFileSync(join(directory, file), "utf8").split(/\n(?=(?:@Composable|internal fun|fun) )/)) {
      for (const [, state] of part.matchAll(/val (__kiln_(?:an|clk)_\d+) =/g)) {
        if (part.match(new RegExp(`\\b${state}\\b`, "g"))!.length < 2) found.push(`${file}: ${state}`);
      }
    }
  }
  return found;
}

function compile(config: string, required = true): string[] | null {
  const out = mkdtempSync(join(tmpdir(), "kiln-used-"));
  try {
    const result = build({ config, target: "compose", out });
    const errors = result.diagnostics.filter(d => d.level === "error");
    if (errors.length && !required) return null;
    assert.deepEqual(errors, [], config);
    return unread(out);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

/** Each property with a length and a percentage, or two values, at rest and in the other state. */
const PROPERTIES: Record<string, [string, string]> = {
  width: ["40px", "50%"], height: ["40px", "50%"], "min-width": ["40px", "50%"], "min-height": ["40px", "50%"],
  "max-width": ["40px", "50%"], "max-height": ["40px", "50%"], "flex-basis": ["40px", "50%"],
  "padding-left": ["4px", "5%"], "margin-left": ["4px", "8px"], left: ["4px", "5%"], top: ["4px", "5%"],
  "border-radius": ["4px", "50%"], "flex-grow": ["0", "1"], "row-gap": ["4px", "8px"], opacity: ["0.5", "1"],
  "font-size": ["12px", "20px"], "background-color": ["#111111", "#222222"], "border-width": ["1px", "3px"],
  color: ["#111111", "#222222"], transform: ["scale(1)", "scale(1.2)"],
};

function writeMatrix(directory: string): void {
  const source = join(directory, "src");
  mkdirSync(source, { recursive: true });
  const css = [
    ".screen { display: flex; flex-direction: column; width: 100%; height: 100%; }",
    ".col { display: flex; flex-direction: column; }",
    ".row { display: flex; flex-direction: row; }",
  ];
  const components: string[] = [];
  const uses: string[] = [];
  for (const [property, [length, percent]] of Object.entries(PROPERTIES)) {
    const forms: [string, string, string][] = [["mixed", length, percent]];
    if (/^\d/.test(length)) forms.push(["plain", length, length.replace(/[\d.]+/, m => String(Number(m) * 2))]);
    for (const [form, rest, other] of forms) {
      const name = `${property.replaceAll("-", "")}_${form}`;
      // Something to see: offsets need a positioned element, corners need a fill.
      const base = `position: relative; ${property === "background-color" ? "" : "background-color: #222222; "}`;
      css.push(`.${name} { ${base}${property}: ${rest}; transition: ${property} 200ms; }`, `.${name}On { ${property}: ${other}; }`);
      const attributes = `class={[s.${name}, { [s.${name}On]: on() }]} onClick={() => setOn(true)}><span>{String(1)}</span></button>`;
      components.push(
        `function E_${name}() { const [on, setOn] = createSignal(false); return <div class={s.col}><button ${attributes}</div>; }`,
        `function R_${name}() { const [on, setOn] = createSignal(false); return <button ${attributes}; }`,
      );
      uses.push(`<E_${name} />`, `<div class={s.col}><R_${name} /></div>`, `<div class={s.row}><R_${name} /></div>`);
    }
  }
  writeFileSync(join(source, "matrix.module.css"), css.join("\n") + "\n");
  writeFileSync(join(source, "Matrix.tsx"), `import { createSignal } from "@plasma-media/kiln";
import s from "./matrix.module.css";

${components.join("\n")}

export function Matrix() {
  return <div class={s.screen}>
${uses.join("\n")}
  </div>;
}
`);
  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", lib: ["ES2023", "DOM"], module: "ESNext", moduleResolution: "bundler", jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(directory, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }));
}

test("every transition state of a property matrix is read", () => {
  const directory = mkdtempSync(join(tmpdir(), "kiln-matrix-"));
  try {
    writeMatrix(directory);
    assert.deepEqual(compile(join(directory, "kiln.config.json")), []);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("every transition state of the width screens is read", () => {
  const directory = mkdtempSync(join(tmpdir(), "kiln-widths-"));
  try {
    writeWidthProject(directory);
    assert.deepEqual(compile(join(directory, "kiln.config.json")), []);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("every transition state of every fixture is read", () => {
  const built = FIXTURES.map(config => compile(join(repo, config), false)).filter(found => found !== null);
  assert.ok(built.length >= 12, `${built.length} of ${FIXTURES.length} projects build`);
  assert.deepEqual(built.flat(), []);
});
