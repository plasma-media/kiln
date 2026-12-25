/**
 * KILN-39: a `<dialog>` which Android cannot put where a browser puts it is a build error.
 */
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "@plasma-media/kiln/cli";

const fixture = fileURLToPath(new URL("../../fixtures/basic/", import.meta.url));
const root = mkdtempSync(join(tmpdir(), "kiln-dialogs-"));
cpSync(fixture, root, { recursive: true });
test.after(() => rmSync(root, { force: true, recursive: true }));

writeFileSync(join(root, "src/screens/Home.module.css"), [
  ".page { display: flex; flex-direction: column; }",
  ".scroll { display: flex; flex-direction: column; height: 60px; overflow-y: auto; }",
  ".anchor { display: flex; flex-direction: column; position: relative; height: 90px; }",
  ".modal { position: absolute; inset: 0; display: flex; flex-direction: column; }",
].join("\n"));

function errors(body: string) {
  writeFileSync(join(root, "src/screens/Home.tsx"), [
    'import s from "./Home.module.css";',
    "function Sheet(props: { text: string }) { return <dialog class={s.modal}><span>{props.text}</span></dialog>; }",
    "export function Home(props: { text: string; url: string; flag: boolean }) {",
    `  return <div class={s.page}>${body}</div>;`,
    "}",
  ].join("\n"));
  return build({ config: join(root, "kiln.config.json"), target: "compose", out: join(root, "out") })
    .diagnostics.filter(item => item.level === "error").map(item => item.message);
}

const sheet = "<Sheet text={props.text} />";

test("a dialog inside a scrolling element is an error, in a component too", () => {
  assert.match(errors(`<div class={s.scroll}><dialog class={s.modal}><span>{props.text}</span></dialog></div>`).join(),
    /cut by it on Android/);
  assert.match(errors(`<div class={s.scroll}>${sheet}</div>`).join(), /cut by it on Android/);
});

test("a dialog of a component inside a positioned element of the caller is an error", () => {
  assert.match(errors(`<div class={s.anchor}>${sheet}</div>`).join(), /inside a positioned element/);
});

test("a dialog deeper inside a positioned element is an error", () => {
  assert.match(errors(`<div class={s.anchor}><div class={s.page}><dialog class={s.modal}><span>{props.text}</span></dialog></div></div>`).join(),
    /inside a positioned element/);
});

test("a dialog where Android agrees with a browser builds", () => {
  assert.deepEqual(errors(sheet), []);
  assert.deepEqual(errors(`<dialog class={s.modal}>${sheet}</dialog>`), []);
  assert.deepEqual(errors(`<div class={s.anchor}><dialog class={s.modal}><span>{props.text}</span></dialog></div>`), []);
});
