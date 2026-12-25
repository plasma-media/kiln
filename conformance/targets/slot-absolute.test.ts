/**
 * KILN-43: `position: absolute` given as `children` is not placed on Android, so it is a build error.
 */
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "@plasma-media/kiln/cli";

const fixture = fileURLToPath(new URL("../../fixtures/basic/", import.meta.url));
const root = mkdtempSync(join(tmpdir(), "kiln-slot-absolute-"));
cpSync(fixture, root, { recursive: true });
test.after(() => rmSync(root, { force: true, recursive: true }));

writeFileSync(join(root, "src/screens/Home.module.css"), [
  ".page { display: flex; flex-direction: column; }",
  ".holder { display: flex; position: relative; width: 200px; height: 100px; }",
  ".pinned { display: flex; position: absolute; left: 0; top: 0; }",
  ".turning { display: flex; width: 200px; height: 100px; }",
  "@media (min-width: 600px) { .turning { flex-direction: column; } }",
  ".half { display: flex; width: 50%; }",
].join("\n"));

function errors(body: string) {
  writeFileSync(join(root, "src/screens/Home.tsx"), [
    'import type { Children } from "@plasma-media/kiln";',
    'import s from "./Home.module.css";',
    "function Holder(props: { children?: Children }) { return <div class={s.holder}>{props.children}</div>; }",
    "function Turning(props: { children?: Children }) { return <div class={s.turning}>{props.children}</div>; }",
    "function Pinned() { return <div class={s.pinned} />; }",
    "export function Home() {",
    `  return <div class={s.page}>${body}</div>;`,
    "}",
  ].join("\n"));
  return build({ config: join(root, "kiln.config.json"), target: "compose", out: join(root, "out") })
    .diagnostics.filter(item => item.level === "error").map(item => item.message);
}

test("an absolute element or component given as children is an error", () => {
  assert.match(errors("<Holder><div class={s.pinned} /></Holder>").join(), /passed as `children`/);
  assert.match(errors("<Holder><Pinned /></Holder>").join(), /passed as `children`/);
});

test("inside an element of its own it is placed as in a browser, and builds", () => {
  assert.deepEqual(errors("<Holder><div class={s.holder}><Pinned /></div></Holder>"), []);
  assert.deepEqual(errors("<div class={s.holder}><Pinned /></div>"), []);
});

test("a percentage passed into a container which changes its direction is an error", () => {
  assert.match(errors("<Turning><div class={s.half} /></Turning>").join(), /changes its `flex-direction`/);
  assert.deepEqual(errors("<Holder><div class={s.half} /></Holder>"), []);
});
