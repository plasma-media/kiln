// The project of KILN-33/4, walked by the remote on both targets: the recipe «Rows of focusable cards» of
// docs/guide/reference/lists.md as written there, and the form with its dialog of fixtures/eval28/profile.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The paths of KILN-33/4 round 2: targets which go away or turn off under the focus, a whole screen
 * replaced, Back without routes.
 */
const paths = `import { createSignal, FocusGroup, For, Show } from "@plasma-media/kiln";
import styles from "./Paths.module.css";

export function Paths() {
  const [list, setList] = createSignal(["x1", "x2", "x3", "x4"]);
  const [off, setOff] = createSignal(false);
  const [second, setSecond] = createSignal(false);
  return <div class={styles.screen}>
    <Show when={!second()} fallback={<FocusGroup id="s2" kind="shelf" targets={["n1", "n2"]} initialFocus="n2" class={styles.row}>
      <button id="n1" class={styles.cell} onClick={() => setSecond(false)} />
      <button id="n2" class={styles.cell} />
    </FocusGroup>}>
    <FocusGroup id="g1" kind="shelf" targets={list()} down="g2" initialFocus="x1" class={styles.row}>
      <For each={list()}>{x => <button id={x} class={styles.cell} onClick={() => setList(list().filter(other => other !== x))} />}</For>
    </FocusGroup>
    <FocusGroup id="g2" kind="shelf" targets={["y1", "y2", "y3", "y4"]} up="g1" class={styles.row}>
      <button id="y1" class={styles.cell} />
      <button id="y2" class={styles.cell} disabled={off()} onClick={() => setOff(true)} />
      <button id="y3" class={styles.cell} onClick={() => setList([...list(), "x9"])} />
      <button id="y4" class={styles.cell} onClick={() => setSecond(true)} />
    </FocusGroup>
    </Show>
  </div>;
}
`;
const pathsCss = `.screen { display: flex; flex-direction: column; row-gap: 12px; }
.row { display: flex; flex-direction: row; column-gap: 12px; height: 60px; }
.cell { width: 80px; height: 40px; border: 2px solid transparent; }
.cell:focus-visible { border-color: #ffffff; }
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
