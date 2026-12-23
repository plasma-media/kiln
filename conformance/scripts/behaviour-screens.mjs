// KILN-24: screens whose motion is described by them alone, for both targets. Compose compiles them
// with generate-compiled-behaviour.mjs, Chromium with conformance/behaviour.mjs.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const screens = {
  // Item 1: `onLoad` once per `src`, also for a picture from the cache.
  Pictures: `import { Box, Image, Show } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Pictures(props: { src: string; shown: boolean; onLoaded: (src: string) => void }) {
  return <Box id="root" class={s.root}>
    <Show when={props.shown}><Image src={props.src} alt="" class={s.picture} onLoad={() => props.onLoaded(props.src)} /></Show>
  </Box>;
}
`,
  // Item 2: `scroll-behavior`. The cards grow on focus, so a transition ends while the row moves.
  Row: `import { Button, VirtualList } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Row(props: { items: string[]; mode: string }) {
  return <VirtualList id="c" direction="horizontal" class={[s.row, { [s.smooth]: props.mode === "smooth", [s.media]: props.mode === "media" }]}
    items={props.items} keyed={(x: string) => x} estimatedItemSize={100} overscan={12} prefetch={12}>{(x) => <Button id={x()} class={s.card} />}</VirtualList>;
}
`,
  Strip: `import { Button, For, Scroll } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Strip(props: { items: string[]; mode: string }) {
  return <Scroll id="c" direction="horizontal" class={[s.row, { [s.smooth]: props.mode === "smooth", [s.media]: props.mode === "media" }]}>
    <For each={props.items} keyed={(x: string) => x}>{(x) => <Button id={x()} class={s.card} />}</For></Scroll>;
}
`,
  // Rows in a column, both smooth: focus given back by Back still moves at once.
  Rows: `import { Box, Button, VirtualList } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Rows(props: { rows: string[]; items: string[] }) {
  return <VirtualList id="outer" direction="vertical" class={[s.column, s.smooth]} items={props.rows}
    keyed={(r: string) => r} estimatedItemSize={120} overscan={8} prefetch={8}>{(r) =>
    <Box class={s.block}>
      <VirtualList id={r()} direction="horizontal" class={[s.row, s.smooth]} items={props.items}
        keyed={(x: string) => x} estimatedItemSize={120} overscan={12} prefetch={12}>{(x) =>
        <Button id={r() + x()} class={s.card} />
      }</VirtualList>
    </Box>
  }</VirtualList>;
}
`,
  // Item 3: the system asks for reduced motion; only the rule of the screen may answer.
  Motion: `import { Box } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Motion(props: { shown: boolean }) {
  return <Box id="root" class={s.root}>
    <Box id="moves" class={[s.moves, { [s.right]: props.shown }]} />
    <Box id="stops" class={[s.moves, s.still, { [s.right]: props.shown }]} />
    <Box id="runs" class={s.runs} />
  </Box>;
}
`,
  // Item 4: the content of `Show` with `:leaving` stays to leave; it keeps its state and takes no focus.
  Leaving: `import { Box, Button, Show } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Leaving(props: { shown: boolean; label: string | null; onLoaded: (value: string) => void }) {
  return <Box id="root" class={s.root}>
    <Show when={props.shown} fallback={<Box id="fallback" class={s.picture} />}>
      <Button id="leaver" class={s.leaver} onClick={() => props.onLoaded("click")} />
    </Show>
    <Show when={props.label}>{(label) => <Button id="named" class={s.leaver} title={label()} />}</Show>
    <Show when={props.shown}><Button id="plain" class={s.card} /></Show>
  </Box>;
}
`,
  // Item 6: an effect runs again when what it reads itself gives a new value — a memo which gives
  // the same value runs nothing. As Solid does, `apply` follows every run of `compute`.
  Effects: `import { Box, Button, createEffect, createMemo, createSignal, onCleanup } from "@plasma-media/kiln";
export function Effects(props: { onLoaded: (value: string) => void }) {
  const [count, setCount] = createSignal(0);
  const many = createMemo(() => count() > 2);
  createEffect(() => {
    onCleanup(() => props.onLoaded("recompute"));
    return count() > 1;
  }, big => {
    props.onLoaded(big ? "big" : "small");
    return () => props.onLoaded("cleanup");
  });
  createEffect(() => many(), value => { props.onLoaded(value ? "many" : "few"); });
  return <Box id="root"><Button id="more" onClick={() => setCount(count() + 1)} /></Box>;
}
`,
  // KILN-25: an animated colour which the texts inherit is read below the component.
  Tint: `import { Box, Text } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Tint(props: { on: boolean; label: string }) {
  return <Box id="root" class={[s.root, s.tint, { [s.tinted]: props.on }]}><Text>{props.label}</Text></Box>;
}
`,
};

/** The props of every screen as Compose passes them from the state of the test. */
export const composeArguments = {
  Pictures: "src = state.src, shown = state.shown, onLoaded = { state.seen.add(it) }",
  Row: "items = state.items, mode = state.mode",
  Strip: "items = state.items, mode = state.mode",
  Rows: "rows = state.rows, items = state.items",
  Motion: "shown = state.shown",
  Effects: "onLoaded = { state.seen.add(it) }",
  Leaving: "shown = state.shown, label = state.label, onLoaded = { state.seen.add(it) }",
  Tint: "on = state.shown, label = state.label.orEmpty()",
};

export const css = `
.root { width: 500px; height: 300px; flex-direction: column; }
.picture { width: 100px; height: 60px; }
.row { display: flex; width: 500px; height: 100px; scroll-snap-type: x mandatory; }
.column { width: 500px; height: 300px; flex-direction: column; scroll-snap-type: y mandatory; }
.block { width: 500px; height: 120px; flex-shrink: 0; scroll-snap-align: start; }
.card { width: 120px; height: 100px; flex-shrink: 0; scroll-snap-align: start; transition: width 100ms linear; }
.card:focus { width: 160px; }
.smooth { scroll-behavior: smooth; }
@media (min-width: 700px) { .media { scroll-behavior: smooth; } }
.moves { position: relative; left: 0; width: 10px; height: 10px; transition: width 200ms linear; }
.right { width: 210px; }
@media (prefers-reduced-motion: reduce) { .still { transition: none; } }
.leaver { width: 200px; height: 40px; flex-shrink: 0; transition: width 200ms linear; }
.leaver:leaving { width: 0px; }
.tint { color: #ff0000; transition: color 200ms linear; }
.tinted { color: #00ff00; }
.runs { width: 10px; height: 10px; animation: grow 200ms linear 100ms both; }
@keyframes grow { from { width: 10px; } to { width: 210px; } }
`;

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

/** A whole Kiln project: `kiln.config.json`, `tsconfig.json` and the screens. */
export function writeBehaviourScreens(directory) {
  const target = join(directory, "src/screens");
  mkdirSync(target, { recursive: true });
  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", module: "ESNext", moduleResolution: "Bundler", jsx: "preserve", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repoRoot, "core/api/index.d.ts")] },
    },
    include: ["src/**/*", join(repoRoot, "core/api/css.d.ts")],
  }));
  writeFileSync(join(directory, "kiln.config.json"), JSON.stringify({
    version: 1, sourceRoot: "src", tsconfig: "tsconfig.json", outDir: "out",
  }));
  for (const [name, source] of Object.entries(screens)) writeFileSync(join(target, `${name}.tsx`), source);
  writeFileSync(join(target, "Behaviour.module.css"), css);
}
