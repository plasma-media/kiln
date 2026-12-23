import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "../src/index.ts";

const fixture = fileURLToPath(new URL("../../fixtures/basic/", import.meta.url));

function project(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "kiln-scroll-snap-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  return (css: string, body: string, target = "compose") => {
    writeFileSync(join(root, "src/screens/Home.module.css"), css + "\n.f { display: flex; }");
    writeFileSync(join(root, "src/screens/Home.tsx"), [
      `import { VirtualList } from "@plasma-media/kiln";`,
      `import s from "./Home.module.css";`,
      `export function Home(props: { rows: string[] }) {`,
      `  return ${body};`,
      `}`,
      "",
    ].join("\n"));
    return build({ config: join(root, "kiln.config.json"), target, out: join(root, `out-${target}`) });
  };
}

test("KCSS0020: container scroll properties elsewhere stop the build", context => {
  const run = project(context);
  const css = ".a { scroll-snap-type: x mandatory; }\n.b { scroll-padding: 4px; }\n.c { scroll-snap-align: start; }";
  for (const target of ["compose", "dom"]) {
    const result = run(css, `<div class={s.a}><div class={[s.c, { [s.b]: props.rows.length > 0 }]} /></div>`, target);
    assert.deepEqual(result.diagnostics.filter(d => d.code === "KCSS0020").map(d => [d.level, d.line, d.column, (d as { args?: unknown }).args]), [
      ["error", 1, 6, { property: "scroll-snap-type", element: "<div>" }],
      ["error", 2, 6, { property: "scroll-padding", element: "<div>" }],
    ], target);
    assert.equal(result.manifest, undefined, target);
  }
  const fine = run(".a { overflow-y: auto; scroll-snap-type: x mandatory; scroll-padding: 4px; }", "<div class={s.a}><div /></div>");
  assert.deepEqual(fine.diagnostics.filter(d => d.code === "KCSS0020"), []);
});

const snap = ".c { scroll-snap-type: x mandatory; }\n.s { scroll-snap-align: start; }\n.e { scroll-snap-align: end; }\n.p { width: 10px; }\n.x { overflow-y: auto; }";

test("KCSS0019: an alignment which Compose cannot know statically", context => {
  const run = project(context);
  const list = (item: string) =>
    `<VirtualList id="l" class={s.c} direction="horizontal" items={props.rows} keyed={(r: string) => r}>{(row) => ${item}}</VirtualList>`;
  const check = (body: string, css = snap) => {
    const result = run(css, body);
    return result.diagnostics.filter(d => d.code === "KCSS0019").map(d => [d.line, d.column, (d as { args?: any }).args.reason]);
  };
  assert.deepEqual(check(`<div class={[s.c, s.x]}><div class={s.s} /><div class={s.e} /></div>`), [[2, 6, "start ≠ end"]]);
  assert.deepEqual(check(`<div class={[s.c, s.x]}><div class={s.s} /><div class={s.p} /></div>`), [[2, 6, "start ≠ none"]]);
  assert.deepEqual(check(list(`<div class={[s.p, { [s.s]: row() === "a" }]} />`)), [[2, 6, "class/:state"]]);
  assert.deepEqual(check(list(`<div class={s.p}><div class={s.s} /></div>`)), [[2, 6, "<div> inside an item"]]);
  assert.deepEqual(check(list(`<div class={s.s} />`)), []);
  assert.deepEqual(check(`<div class={[s.c, s.x]}><div class={s.s} /><div class={s.s} /></div>`), []);
  // The same dependency on the screen size in every item is known.
  assert.deepEqual(check(`<div class={[s.c, s.x]}><div class={s.s} /><div class={s.s} /></div>`,
    `${snap}\n@media (min-width: 600px) { .s { scroll-snap-align: center; } }`), []);
  // Without snapping the items may differ.
  assert.deepEqual(check(`<div class={s.x}><div class={s.s} /><div class={s.e} /></div>`), []);
  assert.equal(run(snap, `<div class={[s.c, s.x]}><div class={s.s} /><div class={s.e} /></div>`, "dom")
    .diagnostics.filter(d => d.code === "KCSS0019").length, 0);
});

test("scroll-behavior: auto | smooth, only on what scrolls", context => {
  const run = project(context);
  for (const target of ["compose", "dom"]) {
    const elsewhere = run(".a { scroll-behavior: smooth; }", "<div class={s.a} />", target);
    assert.deepEqual(elsewhere.diagnostics.filter(d => d.code === "KCSS0020").map(d => [d.level, (d as { args?: unknown }).args]),
      [["error", { property: "scroll-behavior", element: "<div>" }]], target);
    const wrong = run(".a { overflow-y: auto; scroll-behavior: instant; }", "<div class={s.a}><div /></div>", target);
    assert.deepEqual(wrong.diagnostics.filter(d => d.code === "KCSS0021").map(d => (d as { args?: unknown }).args),
      [{ property: "scroll-behavior", value: "instant", allowed: "auto | smooth" }], target);
    const fine = run(".a { overflow-y: auto; }\n@media (min-width: 600px) { .a { scroll-behavior: smooth; } }", "<div class={s.a}><div /></div>", target);
    assert.deepEqual(fine.diagnostics.filter(d => d.code.startsWith("KCSS002")), [], target);
  }
});
