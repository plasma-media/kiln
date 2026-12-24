// The project of KILN-33/4, walked by the remote on both targets: the recipe «Rows of focusable cards» of
// docs/guide/reference/lists.md as written there, and the form with its dialog of fixtures/eval28/profile.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The paths of KILN-33/4 round 2: targets which go away or turn off under the focus, a whole screen
 * replaced, Back without routes.
 */
const paths = `import { createSignal, FocusGroup, For, Show, useBackHandler } from "@plasma-media/kiln";
import styles from "./Paths.module.css";

export function Paths() {
  const [list, setList] = createSignal(["x1", "x2", "x3", "x4"]);
  const [off, setOff] = createSignal(false);
  const [second, setSecond] = createSignal(false);
  const [dialog, setDialog] = createSignal(false);
  const [plain, setPlain] = createSignal(false);
  const close = (marker: string[]) => {
    if (!dialog()) return false;
    if (marker.length > 0) setList(marker);
    setDialog(false);
    return true;
  };
  // Greater depth first, then the last registered: only the second may run.
  useBackHandler(() => close(["ww"]), 1);
  useBackHandler(() => close([]), 1);
  useBackHandler(() => close(["zz"]));
  return <div class={styles.screen}>
    <Show when={!second()} fallback={<FocusGroup id="s2" kind="shelf" targets={["n1", "n2"]} initialFocus="n2" class={styles.row}>
      <button id="n1" class={styles.cell} onClick={() => setSecond(false)} />
      <button id="n2" class={styles.cell} onClick={() => setPlain(true)} />
    </FocusGroup>}>
    <FocusGroup id="g1" kind="shelf" targets={list()} down="g2" initialFocus="x1" class={styles.row}>
      <For each={list()}>{x => <button id={x} class={styles.cell} onClick={() => setList(list().filter(other => other !== x))} />}</For>
    </FocusGroup>
    <FocusGroup id="g2" kind="shelf" targets={["y1", "y2", "y3", "y4"]} up="g1" class={styles.row}>
      <button id="y1" class={styles.cell} onClick={() => setDialog(true)} />
      <button id="y2" class={styles.cell} disabled={off()} onClick={() => setOff(true)} />
      <button id="y3" class={styles.cell} onClick={() => setList([...list(), "x9"])} />
      <button id="y4" class={styles.cell} onClick={() => setSecond(true)} />
    </FocusGroup>
    </Show>
    <Show when={dialog()}>
      <dialog class={styles.dialog}>
        <FocusGroup id="d" kind="modal" targets={["a1", "a2"]} initialFocus="a1" class={styles.row}>
          <button id="a1" class={styles.cell} onClick={() => setList([...list(), "x7"])} />
          <button id="a2" class={styles.cell} onClick={() => setDialog(false)} />
        </FocusGroup>
      </dialog>
    </Show>
    <Show when={plain()}>
      <dialog class={styles.dialog}>
        <FocusGroup id="p" kind="modal" targets={["b1"]} initialFocus="b1" class={styles.row}>
          <button id="b1" class={styles.cell} onClick={() => setPlain(false)} />
        </FocusGroup>
      </dialog>
    </Show>
  </div>;
}

/** A group with nothing to focus: the arrows stay with the browser. */
export function Idle() {
  return <div class={styles.screen}>
    <FocusGroup id="idle" kind="shelf" targets={["q1"]} class={styles.row}>
      <button id="q1" class={styles.cell} disabled={true} />
    </FocusGroup>
  </div>;
}
`;
const pathsCss = `.screen { display: flex; flex-direction: column; row-gap: 12px; }
.row { display: flex; flex-direction: row; column-gap: 12px; height: 60px; }
.cell { width: 80px; height: 40px; border: 2px solid transparent; }
.cell:focus-visible { border-color: #ffffff; }
.dialog { width: 300px; height: 80px; }
`;

const repo = resolve(fileURLToPath(new URL(".", import.meta.url)), "../..");

export function writeRemoteProject(directory) {
  const recipe = readFileSync(join(repo, "docs/guide/reference/lists.md"), "utf8").split("## Rows of focusable cards")[1];
  const block = language => recipe.split("```" + language + "\n")[1].split("```")[0];
  const profile = join(repo, "fixtures/eval28/profile");
  cpSync(join(profile, "src"), join(directory, "src"), { recursive: true });
  cpSync(join(profile, "strings"), join(directory, "strings"), { recursive: true });
  mkdirSync(join(directory, "src/screens"), { recursive: true });
  writeFileSync(join(directory, "src/screens/Example.module.css"), block("css"));
  writeFileSync(join(directory, "src/screens/Example.tsx"), block("tsx"));
  writeFileSync(join(directory, "src/screens/Paths.tsx"), paths);
  writeFileSync(join(directory, "src/screens/Paths.module.css"), pathsCss);
  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", module: "ESNext", moduleResolution: "bundler", jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(directory, "kiln.config.json"),
    JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json", translations: { root: "strings", locales: ["en"] } }));
}
