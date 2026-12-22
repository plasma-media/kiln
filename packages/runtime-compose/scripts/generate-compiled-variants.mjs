// Compiles the conditional CSS cases of `test-harness/variants.cases.mjs` with the real Kiln CLI for
// CompiledVariantsParityTest.
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "../../cli/src/index.ts";
import { cases } from "../../test-harness/variants.cases.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const outDir = resolve(process.argv[2] ?? join(repoRoot, "packages/runtime-compose/build/generated/compiled-variants-tests"));

const pascal = name => "Variant" + name.split("-").map(part => part[0].toUpperCase() + part.slice(1)).join("");

function source(testCase) {
  const name = pascal(testCase.name);
  const components = [];
  const classes = node => {
    const fixed = node.classes.map(entry => `s.${entry}`);
    const toggled = (node.toggle ?? []).map(entry => `{ [s.${entry}]: props.on }`);
    const all = [...fixed, ...toggled];
    return all.length === 1 && !toggled.length ? `class={${all[0]}}` : `class={[${all.join(", ")}]}`;
  };
  const element = node => {
    if (node.tag === "VirtualList") {
      return `<VirtualList id="${node.id}" ${classes(node)} items={props.items} keyed={(x: string) => x} ` +
        `direction="horizontal" itemSize={60}>{(x) => <Box id={x()} class={s.${node.item}} />}</VirtualList>`;
    }
    const attributes = [`id="${node.id}"`, classes(node),
      node.title !== undefined ? "title={props.word}" : "",
      node.disabled ? "disabled={props.on}" : ""].filter(Boolean).join(" ");
    const children = node.tag === "Text" ? "{props.word}" : (node.children ?? []).map(place).join("");
    return children ? `<${node.tag} ${attributes}>${children}</${node.tag}>` : `<${node.tag} ${attributes} />`;
  };
  /** An element of a parent, possibly behind `<Show>` or in a component of its own. */
  const place = node => {
    if (node.component) {
      const component = `Part${components.length}`;
      components.push(`function ${component}(props: { on: boolean }) {\n  return ${element(node)};\n}`);
      return `<${component} on={props.on} />`;
    }
    return node.leaveWhenOn ? `<Show when={!props.on}>${element(node)}</Show>` : element(node);
  };
  const root = element(testCase.root);
  const tsx = [
    `import { Box, Button, Show, Text, VirtualList } from "@plasma-media/kiln";`,
    `import s from "./${name}.module.css";`,
    ...components,
    `export function ${name}(props: { on: boolean; word: string; items: string[] }) {`,
    `  return ${root};`,
    "}",
  ].join("\n");
  return { name, tsx, css: testCase.css };
}

rmSync(outDir, { recursive: true, force: true });
const work = join(outDir, "_work");
const screens = join(work, "src/screens");
mkdirSync(screens, { recursive: true });
writeFileSync(join(work, "tsconfig.json"), JSON.stringify({
  compilerOptions: {
    target: "ES2022", module: "ESNext", moduleResolution: "Bundler", jsx: "preserve", strict: true, noEmit: true,
    paths: { "@plasma-media/kiln": [join(repoRoot, "packages/cli/types/index.d.ts")] },
  },
  include: ["src/**/*", join(repoRoot, "packages/cli/types/css.d.ts")],
}));
writeFileSync(join(work, "kiln.config.json"), JSON.stringify({
  version: 1, sourceRoot: "src", tsconfig: "tsconfig.json", outDir: "out",
}));

const sources = cases.map(source);
for (const entry of sources) {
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

const registry = [
  "package app.kiln.runtime",
  "",
  "import androidx.compose.runtime.Composable",
  "",
  "internal class CompiledVariantCase(val name: String, val render: @Composable (on: Boolean) -> Unit)",
  "",
  "internal val compiledVariantCases: List<CompiledVariantCase> = listOf(",
  ...cases.map((testCase, i) => `    CompiledVariantCase(${JSON.stringify(testCase.name)}) { on -> ` +
    `kiln.generated.m_screens.m_${sources[i].name}_2e_tsx.Screen_${sources[i].name}(` +
    `on = on, word = "IIII", items = mutableListOf("i0", "i1", "i2")) },`),
  ")",
  "",
];
mkdirSync(join(outDir, "app/kiln/runtime"), { recursive: true });
writeFileSync(join(outDir, "app/kiln/runtime/CompiledVariantCases.kt"), registry.join("\n"));
if (!process.env.KILN_KEEP_VARIANT_SOURCES) rmSync(work, { recursive: true, force: true });
console.log(`Generated ${cases.length} compiled variant screens.`);
