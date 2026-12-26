/**
 * KILN-55: how much the Compose emitter does, counted and not timed. And what it keeps lives for one build.
 */
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "@plasma-media/kiln/cli";
import { printStats } from "../../targets/compose/emit/project.ts";

const fixture = fileURLToPath(new URL("../../fixtures/basic/", import.meta.url));
const root = mkdtempSync(join(tmpdir(), "kiln-compile-work-"));
cpSync(fixture, root, { recursive: true });
test.after(() => rmSync(root, { force: true, recursive: true }));

const styles = (height: number) => [
  ".page { display: flex; flex-direction: column; }",
  ".row { display: flex; flex-direction: row; align-items: center; }",
  `.box { display: flex; width: 50%; height: ${height}px; }`,
].join("\n");

function write(path: string, lines: string[]) {
  writeFileSync(join(root, "src/screens", path), lines.join("\n"));
}

const LINKS = 4, BYSTANDERS = 12;
mkdirSync(join(root, "src/screens/chain"), { recursive: true });
write("Home.module.css", [styles(20)]);
// A chain of transparent components, a module each: a link is asked for a function only after the one above it.
for (let i = 0; i < LINKS; i++) {
  write(`chain/Link${i}.tsx`, [
    'import s from "../Home.module.css";',
    ...i + 1 < LINKS ? [`import { Link${i + 1} } from "./Link${i + 1}";`] : [],
    `export function Link${i}() { return <><div class={s.box} />${i + 1 < LINKS ? `<Link${i + 1} />` : ""}</>; }`,
  ]);
}
// Modules which no placement concerns.
for (let i = 0; i < BYSTANDERS; i++) {
  write(`chain/Other${i}.tsx`, [
    'import s from "../Home.module.css";',
    `export function Other${i}() { return <div class={s.box} />; }`,
  ]);
}
write("Home.tsx", [
  'import s from "./Home.module.css";',
  'import { Link0 } from "./chain/Link0";',
  ...Array.from({ length: BYSTANDERS }, (_, i) => `import { Other${i} } from "./chain/Other${i}";`),
  "export function Home() {",
  `  return <div class={s.page}><div class={s.row}><Link0 /></div>${
    Array.from({ length: BYSTANDERS }, (_, i) => `<Other${i} />`).join("")}</div>;`,
  "}",
]);

function compile() {
  const before = printStats.modules;
  const out = join(root, "out");
  rmSync(out, { recursive: true, force: true });
  const result = build({ config: join(root, "kiln.config.json"), target: "compose", out });
  assert.deepEqual(result.diagnostics.filter(item => item.level === "error"), []);
  const read = (file: string) => readFileSync(join(out, "compose/m_screens/m_chain", file), "utf8");
  return { prints: printStats.modules - before, read };
}

test("only a module whose functions or calls changed is printed again, and the check's print is the build's", () => {
  const { prints, read } = compile();
  const last = read(`m_Link${LINKS - 1}_2e_tsx/Screen_Link${LINKS - 1}.kt`);
  assert.match(last, /fun (\w+\.)?Ui1_Link3\(/);
  assert.match(read("m_Link0_2e_tsx/Screen_Link0.kt"), /\bPlaced\d+_1_Link1\(/);
  // Every module once; then each link again as it gets a function, and its caller as that function gets a name.
  // The fixture has three modules of its own.
  const modules = 1 + LINKS + BYSTANDERS + 3;
  // Modules of the fixture which `Home` no longer imports are printed once each too.
  assert.ok(prints <= modules + 2 * LINKS, `${prints} prints of ${modules} modules`);
});

test("a second build in the same process reads the changed CSS", () => {
  const height = () => compile().read(`m_Other0_2e_tsx/Screen_Other0.kt`);
  assert.match(height(), /height\(\(20\.0\)\.dp\)/);
  write("Home.module.css", [styles(37)]);
  assert.match(height(), /height\(\(37\.0\)\.dp\)/);
});
