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
    writeFileSync(join(root, "src/screens/Home.module.css"), css);
    writeFileSync(join(root, "src/screens/Home.tsx"), [
      `import { Box, Scroll, VirtualList } from "@plasma-media/kiln";`,
      `import s from "./Home.module.css";`,
      `export function Home(props: { rows: string[] }) {`,
      `  return ${body};`,
      `}`,
      "",
    ].join("\n"));
    return build({ config: join(root, "kiln.config.json"), target, out: join(root, `out-${target}`) });
  };
}

test("KCSS0020: container scroll properties elsewhere warn and do not stop the build", context => {
  const run = project(context);
  const css = ".a { scroll-snap-type: x mandatory; }\n.b { scroll-padding: 4px; }\n.c { scroll-snap-align: start; }";
  for (const target of ["compose", "dom"]) {
    const result = run(css, `<Box class={s.a}><Box class={[s.c, { [s.b]: props.rows.length > 0 }]} /></Box>`, target);
    assert.deepEqual(result.diagnostics.filter(d => d.code === "KCSS0020").map(d => [d.level, d.line, d.column, (d as { args?: unknown }).args]), [
      ["warning", 1, 6, { property: "scroll-snap-type", element: "Box" }],
      ["warning", 2, 6, { property: "scroll-padding", element: "Box" }],
    ], target);
    assert.ok(result.manifest, target);
  }
  const fine = run(".a { scroll-snap-type: x mandatory; scroll-padding: 4px; }", "<Scroll class={s.a}><Box /></Scroll>");
  assert.deepEqual(fine.diagnostics.filter(d => d.code === "KCSS0020"), []);
});
