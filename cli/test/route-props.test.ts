import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { writeRouteProject } from "../../fixtures/kiln45/project.mjs";
import { build } from "../src/index.ts";

function project(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "kiln-45-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeRouteProject(root);
  return root;
}

test("KILN-45: a route renders every accepted form of a screen on both targets", context => {
  const root = project(context);
  const config = join(root, "kiln.config.json");
  assert.deepEqual(build({ config, target: "compose", out: join(root, "compose") }).diagnostics, []);
  assert.deepEqual(build({ config, target: "dom", out: join(root, "dom") }).diagnostics, []);
  const routes = JSON.parse(readFileSync(join(root, "dom/routes.json"), "utf8")) as
    { path: string; component: { file: string; name: string } }[];
  const kotlin = readFileSync(join(root, "compose/compose/contracts/Routes.kt"), "utf8");
  const web = readFileSync(join(root, "dom/index.tsx"), "utf8");
  assert.equal(routes.length, 10);
  // A route without its screen is a blank page with exit 0, as `export default` was.
  for (const route of routes) {
    assert.match(kotlin, new RegExp(`"${route.path}" -> \\S+\\.Screen_${route.component.name}\\(\\)`), route.path);
    assert.ok(web.includes(`"${route.component.file}#${route.component.name}":`), route.path);
  }
});

test("KILN-45: a default export and a re-exported component keep their code on both targets", context => {
  const root = project(context);
  const config = join(root, "kiln.config.json");
  build({ config, target: "compose", out: join(root, "compose") });
  const uses = readFileSync(join(root, "compose/compose/m_Uses_2e_tsx/Screen_Uses.kt"), "utf8");
  // `<Home />` of `export default function Screen` called `Ui_default`, which does not exist.
  assert.deepEqual([...uses.matchAll(/\.(Ui_\w+)\(/g)].map(match => match[1]),
    ["Ui_Screen", "Ui_Aliased", "Ui_Screen", "Ui_Value"]);
  // The barrel printed `fun Renamed(props: T_Options): Element`, and the screen imported it.
  assert.doesNotMatch(uses, /m_barrel/);
});

test("KILN-45: the type of `component` refuses a required prop, so the editor shows it", context => {
  const root = project(context);
  const tsc = () => spawnSync(resolve(import.meta.dirname, "../../node_modules/.bin/tsrs"), ["-p", root], { encoding: "utf8" });
  assert.equal(tsc().stdout, "");
  writeFileSync(join(root, "src/Plain.tsx"), "export function Plain(props: { fill: boolean }) {\n  return <div />;\n}\n");
  assert.match(tsc().stdout, /pages\/index\.ts\(4,45\): error TS2322:/);
});

const cases = [
  { title: "one prop", props: "(props: { fill: boolean })", names: "prop fill" },
  { title: "type alias with two props and an optional one", props: "(props: Options)", names: "props count, title" },
  { title: "a type which allows undefined without ?", props: "(props: { fill: boolean | undefined })", names: "prop fill" },
  { title: "a prop next to children", props: "(props: { children: string; id: string })", names: "prop id" },
];
for (const target of ["compose", "dom"]) {
  for (const item of cases) {
    test(`KILN-45: ${target}: KROUTE0004 for ${item.title}`, context => {
      const root = project(context);
      writeFileSync(join(root, "src/Plain.tsx"), "type Options = { title: string; count: number; extra?: string };\n" +
        `export function Plain${item.props} {\n  return <div />;\n}\n`);
      const result = build({ config: join(root, "kiln.config.json"), target, out: join(root, "out") });
      assert.deepEqual(result.diagnostics.map(({ code, file, line, column }) => ({ code, file, line, column })),
        [{ code: "KROUTE0004", file: "pages/index.ts", line: 4, column: 45 }]);
      assert.equal(result.diagnostics[0].message, `Route component Plain requires the ${item.names}, ` +
        "and a route passes no props. Hint: read route parameters with useRouteParams() or useSearch(), " +
        "and make each prop optional or wrap the component in one without required props.");
      assert.equal(result.manifest, undefined);
    });
  }

  test(`KILN-45: ${target}: the name is the one which the route uses, also for a default export`, context => {
    const root = project(context);
    writeFileSync(join(root, "src/Uses.tsx"), "export function Uses() {\n  return <div />;\n}\n");
    writeFileSync(join(root, "src/Default.tsx"),
      "export default function Screen(props: { id: string }) {\n  return <span>{props.id}</span>;\n}\n");
    const [first, ...rest] = build({ config: join(root, "kiln.config.json"), target, out: join(root, "out") }).diagnostics;
    assert.deepEqual([first.code, first.file, rest.length], ["KROUTE0004", "pages/default.ts", 0]);
    assert.match(first.message, /^Route component Home requires the prop id,/);
  });
}
