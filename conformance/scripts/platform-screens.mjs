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
};

/** Forms in a click handler: the same markers, logged. */
export const handlerForms = { "h-if": "android", "h-ternary": "android", "h-and": "android", "h-or": "android", "h-switch": "tv", "h-return": "android" };

export const alive = (on, platform) => on === "tv" ? platform === "tizen" || platform === "webos" : platform === on;

const forms = `import { Box, Button, Match, Show, Switch, createMemo, createSignal, logFrame, usePlatform } from "@plasma-media/kiln";
import s from "./Forms.module.css";

function Root() {
  const p = usePlatform();
  return <Show when={p === "android"} fallback={<Box id="mk-root-no" />}><Box id="mk-root-yes" /></Show>;
}

export function Forms() {
  const [on, setOn] = createSignal(false);
  const p = usePlatform();
  const isAndroid = p === "android";
  const isWeb = p === "web";
  const memo = createMemo(() => usePlatform() === "android" ? "mk-memo-yes" : "mk-memo-no");
  return <Box>
    <Show when={p === "android"} fallback={<Box id="mk-show-no" />}><Box id="mk-show-yes" /></Show>
    <Show when={p !== "android"} fallback={<Box id="mk-noteq-yes" />}><Box id="mk-noteq-no" /></Show>
    <Show when={!(p === "android")} fallback={<Box id="mk-not-yes" />}><Box id="mk-not-no" /></Show>
    <Show when={isAndroid && !isWeb} fallback={<Box id="mk-and-no" />}><Box id="mk-and-yes" /></Show>
    <Show when={isAndroid || isAndroid}><Box id="mk-or-yes" /></Show>
    <Show when={!isAndroid && !isAndroid}><Box id="mk-or-no" /></Show>
    <Show when={isAndroid}><Box id="mk-alias-yes" /></Show>
    <Show when={!isAndroid}><Box id="mk-alias-no" /></Show>
    <Switch fallback={<Box id="mk-switch-no" />}>
      <Match when={p === "android"}><Box id="mk-switch-yes" /></Match>
    </Switch>
    {isAndroid ? <Box id="mk-ternary-yes" /> : <Box id="mk-ternary-no" />}
    <Box id={isAndroid ? "mk-attr-yes" : "mk-attr-no"} />
    <Box id={memo()} />
    <Root />
    <Switch>
      <Match when={p === "tizen" || p === "webos"}><Box id="mk-tv-yes" /></Match>
      <Match when={true}><Box id="mk-tv-no" /></Match>
    </Switch>
    <Box class={[s.box, { [s.wide]: isAndroid, [s.tall]: on() }]} />
    <Show when={on() && p === "android"}><Box id="mk-signal-and" /></Show>
    <Show when={on() || p === "android"} fallback={<Box id="mk-signal-off" />}><Box id="mk-signal-or" /></Show>
    <Button id="run" onClick={() => {
      if (p === "android") { logFrame("kiln", "mk-h-if-yes"); } else { logFrame("kiln", "mk-h-if-no"); }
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
      const flags = { isAndroid };
      if (flags.isAndroid) setOn(true);
      if (p !== "android") { logFrame("kiln", "mk-h-return-no"); return; }
      logFrame("kiln", "mk-h-return-yes")
    }} />
  </Box>;
}
`;

const css = ".box { width: 10px; }\n.wide { width: 20px; }\n.tall { height: 20px; }\n";

export const platformScreens = { Forms: forms };

/** A whole Kiln project; the public types come from the CLI package, with the targets' platforms. */
export function writePlatformProject(directory, screens = platformScreens) {
  mkdirSync(join(directory, "src/screens"), { recursive: true });
  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", module: "ESNext", moduleResolution: "bundler", jsx: "preserve", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repoRoot, "cli/types.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(directory, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }));
  writeFileSync(join(directory, "src/screens/Forms.module.css"), css);
  for (const [name, source] of Object.entries(screens)) writeFileSync(join(directory, `src/screens/${name}.tsx`), source);
}
