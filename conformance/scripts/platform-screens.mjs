// KILN-21: screens with every form of a platform condition. Used by the source and bundle tests
// (conformance/targets) and compiled to Kotlin for the Robolectric tests.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** Forms in markup: `mk-<form>-yes` is alive where `on` holds, `mk-<form>-no` elsewhere. */
export const markupForms = {
  show: "android", noteq: "android", not: "android", and: "android", or: "android", alias: "android",
  switch: "android", ternary: "android", attr: "android", memo: "android", root: "android", tv: "tv",
  gone: "web", child: "android",
};

/** Forms in a click handler: the same markers, logged. */
export const handlerForms = { "h-if": "android", "h-ternary": "android", "h-and": "android", "h-or": "android", "h-switch": "tv", "h-return": "android",
  "h-spread": "android", "h-source": "android", "h-assign": "android" };

export const alive = (on, platform) => on === "tv" ? platform === "tizen" || platform === "webos" : platform === on;

const forms = `import { Match, Show, Switch, createMemo, createSignal, logFrame, usePlatform } from "@plasma-media/kiln";
import s from "./Forms.module.css";

function Root() {
  const p = usePlatform();
  return <Show when={p === "android"} fallback={<div id="mk-root-no" />}><div id="mk-root-yes" /></Show>;
}

function Gone() {
  const p = usePlatform();
  return <Show when={p === "web"}><div id="mk-gone-yes" /></Show>;
}

export function Forms() {
  const [on, setOn] = createSignal(false);
  const p = usePlatform();
  const isAndroid = p === "android";
  const isWeb = p === "web";
  const memo = createMemo(() => usePlatform() === "android" ? "mk-memo-yes" : "mk-memo-no");
  return <div>
    <Show when={p === "android"} fallback={<div id="mk-show-no" />}><div id="mk-show-yes" /></Show>
    <Show when={p !== "android"} fallback={<div id="mk-noteq-yes" />}><div id="mk-noteq-no" /></Show>
    <Show when={!(p === "android")} fallback={<div id="mk-not-yes" />}><div id="mk-not-no" /></Show>
    <Show when={isAndroid && !isWeb} fallback={<div id="mk-and-no" />}><div id="mk-and-yes" /></Show>
    <Show when={isAndroid || isAndroid}><div id="mk-or-yes" /></Show>
    <Show when={!isAndroid && !isAndroid}><div id="mk-or-no" /></Show>
    <Show when={isAndroid}><div id="mk-alias-yes" /></Show>
    <Show when={!isAndroid}><div id="mk-alias-no" /></Show>
    <Switch fallback={<div id="mk-switch-no" />}>
      <Match when={p === "android"}><div id="mk-switch-yes" /></Match>
    </Switch>
    {isAndroid ? <div id="mk-ternary-yes" /> : <div id="mk-ternary-no" />}
    <div id={isAndroid ? "mk-attr-yes" : "mk-attr-no"} />
    <div id={memo()} />
    <Root />
    <Gone />
    <Show when={!isWeb}><div id="mk-gone-no" /></Show>
    <Show when={p === "android" ? "mk-child-yes" : ""} fallback={<div id="mk-child-no" />}>{name => <div id={name()} />}</Show>
    <Switch>
      <Match when={p === "tizen" || p === "webos"}><div id="mk-tv-yes" /></Match>
      <Match when={true}><div id="mk-tv-no" /></Match>
    </Switch>
    <div class={[s.box, { [s.wide]: isAndroid, [s.tall]: on() }]} />
    <Show when={on() && p === "android"}><div id="mk-signal-and" /></Show>
    <Show when={on() && p === "web"}><div id="mk-signal-foreign" /></Show>
    <Show when={on() || p === "android"} fallback={<div id="mk-signal-off" />}><div id="mk-signal-or" /></Show>
    <button id="run" onClick={() => {
      if (p === "android") { logFrame("kiln", "mk-h-if-yes"); } else { logFrame("kiln", "mk-h-if-no"); }
      setOn(false)
      isAndroid ? logFrame("kiln", "mk-h-ternary-yes") : logFrame("kiln", "mk-h-ternary-no")
      if (p === "android" && !on()) logFrame("kiln", "mk-h-and-yes");
      if (p !== "android" && !on()) logFrame("kiln", "mk-h-and-no");
      if (isAndroid || isAndroid) logFrame("kiln", "mk-h-or-yes");
      if (!isAndroid || !isAndroid) logFrame("kiln", "mk-h-or-no");
      switch (p) {
        case "tizen":
        case "webos":
          logFrame("kiln", "mk-h-switch-yes");
          break;
        default:
          logFrame("kiln", "mk-h-switch-no");
      }
      if (on()) setOn(false);
      // Внутри литерала со spread и Object.assign, в самом источнике и сокращённой записью.
      const base = { label: "x" };
      const spread = { ...base, label: p === "android" ? "mk-h-spread-yes" : "mk-h-spread-no" };
      logFrame("kiln", spread.label);
      const source = { ...(p === "android" ? { label: "mk-h-source-yes" } : { label: "mk-h-source-no" }) };
      logFrame("kiln", source.label);
      const assigned = Object.assign({}, base, { label: isAndroid ? "mk-h-assign-yes" : "mk-h-assign-no" });
      logFrame("kiln", assigned.label);
      const short = { ...base, isAndroid };
      if (short.isAndroid) setOn(true);
      const flags = { isAndroid };
      if (flags.isAndroid) setOn(true);
      if (p !== "android") { logFrame("kiln", "mk-h-return-no"); return; }
      logFrame("kiln", "mk-h-return-yes")
    }} />
  </div>;
}
`;

const css = ".box { width: 10px; }\n.wide { width: 20px; }\n.tall { height: 20px; }\n.col { display: flex; }\n";

/** `useTvMode`, `useWindowClass` and `setTvMode`; the widths are in platform.cases.json. */
const modes = `import { Show, createEffect, createSignal, logFrame, setTvMode, useTvMode, useWindowClass } from "@plasma-media/kiln";
import s from "./Forms.module.css";

function Counter(props: { name: string }) {
  const [count, setCount] = createSignal(0);
  return <button id={props.name} onClick={() => setCount(value => value + 1)}>
    <div id={count() > 0 ? props.name + "-hit" : props.name + "-fresh"} />
  </button>;
}

export function Modes() {
  const tv = useTvMode();
  const size = useWindowClass();
  logFrame("kiln-body", "Modes");
  createEffect(() => size(), value => { logFrame("kiln-effect", value); });
  createEffect(() => tv(), value => { logFrame("kiln-effect", value ? "tv" : "no-tv"); });
  return <div class={s.col}>
    <div id={tv() ? "tv-yes" : "tv-no"} />
    <div id={size() === "compact" ? "size-compact" : size() === "medium" ? "size-medium" : "size-expanded"} />
    <Counter name="outer" />
    <Show when={size() !== "compact"} fallback={<div id="narrow" />}><Counter name="wide" /></Show>
    <button id="force-tv" onClick={() => setTvMode(true)} />
    <button id="force-phone" onClick={() => setTvMode(false)} />
    <button id="force-auto" onClick={() => setTvMode(null)} />
  </div>;
}
`;

export const platformScreens = { Forms: forms, Modes: modes };

/** A whole Kiln project; the public types come from the CLI package, with the targets' platforms. */
export function writePlatformProject(directory, screens = platformScreens, files = {}) {
  mkdirSync(join(directory, "src/screens"), { recursive: true });
  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", module: "ESNext", moduleResolution: "bundler", jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repoRoot, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repoRoot, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(directory, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }));
  writeFileSync(join(directory, "src/screens/Forms.module.css"), css);
  for (const [name, source] of Object.entries(screens)) writeFileSync(join(directory, `src/screens/${name}.tsx`), source);
  for (const [name, source] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, "src", name)), { recursive: true });
    writeFileSync(join(directory, "src", name), source);
  }
}
