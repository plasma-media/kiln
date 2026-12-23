// KILN-30: what only a foreign branch reaches is not in the build of a platform, on both targets.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, check } from "@plasma-media/kiln/cli";
import { writePlatformProject } from "../scripts/platform-screens.mjs";
import { colors, frameColors, ownFiles, writePruneProject } from "../scripts/prune-screens.mjs";

const platforms = ["android", "web", "tizen", "webos"] as const;
type Platform = typeof platforms[number];
/** The side whose code a platform must not contain. */
const foreign = (platform: Platform) => platform === "android" ? "Web" : "Tv";
const other = (side: "Tv" | "Web") => side === "Tv" ? "Web" : "Tv";

function temporary(context: TestContext, parent = tmpdir()) {
  const root = mkdtempSync(join(parent, ".kiln-prune-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  return root;
}

function project(context: TestContext, files: Record<string, string>) {
  const root = temporary(context);
  writePlatformProject(root, {}, files);
  return root;
}

function compile(root: string, platform: Platform, out = join(root, `out-${platform}`)) {
  const target = platform === "android" ? "compose" : "dom";
  const result = build({ config: join(root, "kiln.config.json"), target, platform, out });
  assert.deepEqual(result.diagnostics.filter(item => item.level === "error"), [], platform);
  const walk = (directory: string): string[] => readdirSync(directory, { withFileTypes: true })
    .flatMap(entry => entry.isDirectory() ? walk(join(directory, entry.name)) : [join(directory, entry.name)]);
  const names = walk(out).map(file => relative(out, file)).sort();
  // The JSON dumps describe the project and the maps carry the authored sources: neither is built into an application.
  const built = names.filter(name => !/\.(json|map)$/.test(name) && !name.endsWith("ui-primitives.tsx"));
  const code = built.map(name => readFileSync(join(out, name), "utf8")).join("\n");
  return { out, names, code, read: (name: string) => readFileSync(join(out, name), "utf8"), manifest: result.manifest! };
}

for (const platform of platforms) {
  test(`${platform}: files, logic, classes, keyframes and imports of the other branch are not built`, context => {
    const root = temporary(context);
    writePruneProject(root);
    const output = compile(root, platform);
    const dead = foreign(platform), live = other(dead);
    const low = dead.toLowerCase();
    assert.equal(output.code.includes(`mk-${low}-`), false, "strings");
    assert.equal(output.code.includes(colors[dead]), false, "class");
    assert.equal(output.code.includes(frameColors[dead]), false, "@keyframes");
    for (const name of ownFiles(dead)) {
      assert.equal(output.names.some(file => file.includes(name)), false, `file of ${name}`);
      assert.equal(output.manifest.outputs.some(file => file.includes(name)), false, `manifest: ${name}`);
      assert.equal(new RegExp(`\\b${name}\\b`).test(output.code), false, `import of ${name}`);
    }
    // Two components in one file: one of them stays.
    assert.equal(new RegExp(`\\bPair${dead}\\b`).test(output.code), false);
    for (const marker of ["signal", "logic", "deep", "barrel", "helper", "cycle-a", "cycle-b", "pair"]) {
      assert.equal(output.code.includes(`mk-${live.toLowerCase()}-${marker}`), true, `live ${marker}`);
    }
    // Shared by both branches, and imported by nobody.
    assert.equal(output.code.includes("mk-common"), true);
    assert.equal(output.code.includes("mk-alone"), true);
    // A component of one side in a file whose function the other side calls.
    assert.equal(output.code.includes(`mk-${low}-mixed`), false);
    assert.equal(output.code.includes(`mixed${dead}`), true);
    if (platform !== "android") {
      const styles = output.read("styles.css");
      assert.equal(styles.includes(colors[live]) && styles.includes(frameColors[live]), true);
      // A class which nothing ever used stays as before.
      assert.equal(styles.includes("width: 7px"), true);
      assert.equal(output.read("index.tsx").includes(`${dead}Screen`), false);
    }
  });
}

test("a build into the same directory for another platform leaves no file of the first one", context => {
  const root = temporary(context);
  writePruneProject(root);
  const out = join(root, "out");
  compile(root, "android", out);
  const web = compile(root, "web", out);
  assert.equal(web.names.some(name => name.startsWith("compose/")), false);
  const fresh = compile(root, "web", join(root, "fresh"));
  assert.deepEqual(web.names, fresh.names);
  const tizen = compile(root, "android", out);
  assert.equal(tizen.names.some(name => name.startsWith("dom/") || ownFiles("Web").some(own => name.includes(own))), false);
});

const forms = {
  "tags.ts": `export function tagA(): string { return "mk-tag-a"; }
export function tagB(): string { return "mk-tag-b"; }
export function tagNever(): string { return "mk-never-used"; }
`,
  "state.ts": `export let webCount = 0;
export let tvCount = 0;
export function register(): number { return 1; }
export const sideEffect = register();
`,
  "registry.ts": `export function record(): number { return 1; }
export const recorded = record();
export function fromRegistry(): string { return "mk-registry"; }
`,
  "types.ts": `export type Info = { title: string };
export function info(): Info { return { title: "mk-info" }; }
`,
  "screens/Forms.tsx": `import { Box, Button, Show, createSignal, logFrame, usePlatform } from "@plasma-media/kiln";
import { tagA, tagB } from "../tags";
import { webCount, tvCount } from "../state";
import { fromRegistry } from "../registry";
import { info } from "../types";

const moduleConstant = "mk-module-signal";

export function Forms() {
  const p = usePlatform();
  const web = p === "web";
  const again = web;
  const [flag] = createSignal(false);
  const [n, setN] = createSignal(0);
  return <Box>
    <Show when={flag() && p === "web"}><Box id="mk-signal-web" /></Show>
    <Show when={flag() && p === "web"} fallback={<Box id="mk-and-fallback" />}><Box id={moduleConstant} /></Show>
    <Show when={flag() || p === "android"}><Box id="mk-or-android" /></Show>
    <Show when={again}><Box id={tagA() + fromRegistry()} /></Show>
    <Show when={p === "android"}><Box id={tagB() + info().title} /></Show>
    <Button onClick={() => { if (flag() && web) logFrame("a", "mk-if-web"); setN(n() + 1); }} />
    <Button onClick={() => { if (p === "android") return; logFrame("a", \`mk-after-return\${webCount}\`); }} />
    <Button onClick={() => { if (p !== "android") return; logFrame("a", \`mk-after-return-android\${tvCount}\`); }} />
  </Box>;
}
`,
};

test("conditions with a signal, after `return`, and constants passed on", context => {
  const root = project(context, forms);
  const android = compile(root, "android"), web = compile(root, "web"), tizen = compile(root, "tizen");
  for (const absent of ["mk-signal-web", "mk-module-signal", "mk-if-web", "mk-tag-a", "mk-registry", "webCount", "moduleConstant"]) {
    assert.equal(android.code.includes(absent), false, `android: ${absent}`);
  }
  for (const present of ["mk-and-fallback", "mk-or-android", "mk-tag-b", "mk-info", "mk-after-return-android", "tvCount", "sideEffect", "mk-never-used"]) {
    assert.equal(android.code.includes(present), true, `android: ${present}`);
  }
  for (const absent of ["mk-tag-b", "mk-info", "mk-after-return-android", "tvCount"]) {
    assert.equal(web.code.includes(absent), false, `web: ${absent}`);
  }
  // A signal on the left keeps the branch where the platform does not decide it.
  for (const present of ["mk-signal-web", "mk-module-signal", "mk-tag-a", "mk-registry", "mk-or-android", "webCount", "mk-never-used"]) {
    assert.equal(web.code.includes(present), true, `web: ${present}`);
  }
  // The module with a side effect is not loaded at all where nothing of it is used.
  assert.equal(tizen.names.some(name => name.includes("registry")), false);
  assert.equal(android.names.some(name => /registry/i.test(name)), false);
  assert.equal(web.read("dom/logic/registry.mjs").includes("record()"), true);
});

test("what nothing reached before stays, together with everything it needs", context => {
  const root = project(context, {
    "tags.ts": `export function tagWeb(): string { return "mk-web-tag"; }
export function spare(): string { return "mk-spare" + tagWeb(); }
`,
    "screens/Home.tsx": `import { Box, usePlatform } from "@plasma-media/kiln";
import { tagWeb } from "../tags";
export function Home() { const p = usePlatform(); return <Box id={p === "web" ? tagWeb() : "x"} />; }
`,
  });
  const code = compile(root, "android").code;
  assert.equal(code.includes("mk-spare") && code.includes("mk-web-tag"), true);
});

test("a condition which calls something keeps the call", context => {
  const root = project(context, { "screens/Effect.tsx": `import { Box, Button, logFrame, usePlatform } from "@plasma-media/kiln";
function probe(): boolean { return true; }
export function Effect() {
  const p = usePlatform();
  return <Box><Button onClick={() => { if (probe() && p === "web") logFrame("a", "mk-web"); else logFrame("a", "mk-else"); }} /></Box>;
}
` });
  const android = compile(root, "android");
  const kotlin = android.code;
  assert.equal(kotlin.includes("mk-web"), false);
  assert.match(kotlin, /probe\(\) && false/);
  assert.equal(kotlin.includes("mk-else"), true);
  assert.match(compile(root, "tizen").code, /void \(probe\(\) && false\); logFrame\("a", "mk-else"\)/);
});

const tvScreens = (extra: string) => ({
  "tv.ts": `export function tvLabel(): string { return "mk-tv-logic"; }
export function phoneLabel(): string { return "mk-phone-logic"; }
`,
  "screens/Mode.tsx": `import { Box, Button, Show, setTvMode, useTvMode } from "@plasma-media/kiln";
import { phoneLabel, tvLabel } from "../tv";
export function Mode() {
  const tv = useTvMode();
  return <Box>
    <Show when={tv()} fallback={<Box id={phoneLabel()} />}><Box id={tvLabel()} /></Show>
    <Box id={useTvMode()() ? "mk-direct-tv" : "mk-direct-phone"} />
    ${extra}
  </Box>;
}
`,
});

test("`useTvMode()` is a constant on Tizen and webOS until the build calls `setTvMode`", context => {
  const fixed = project(context, tvScreens(""));
  for (const platform of ["tizen", "webos"] as const) {
    const output = compile(fixed, platform);
    assert.equal(output.code.includes("mk-phone-logic") || output.code.includes("mk-direct-phone"), false, platform);
    assert.equal(output.code.includes("mk-tv-logic") && output.code.includes("mk-direct-tv"), true, platform);
  }
  for (const platform of ["web", "android"] as const) {
    const output = compile(fixed, platform);
    assert.equal(output.code.includes("mk-phone-logic") && output.code.includes("mk-tv-logic"), true, platform);
  }
  const chosen = project(context, tvScreens("<Button onClick={() => setTvMode(false)} />"));
  assert.equal(compile(chosen, "tizen").code.includes("mk-phone-logic"), true);
  // `setTvMode` in a branch of another platform does not count.
  const elsewhere = project(context, tvScreens(
    '<Show when={usePlatform() === "web"}><Button onClick={() => setTvMode(false)} /></Show>'));
  const file = join(elsewhere, "src/screens/Mode.tsx");
  writeFileSync(file, readFileSync(file, "utf8").replace("useTvMode }", "usePlatform, useTvMode }"));
  assert.equal(compile(elsewhere, "tizen").code.includes("mk-phone-logic"), false);
  assert.equal(compile(elsewhere, "web").code.includes("mk-phone-logic"), true);
});

/** KCSS0017 is a rule of the Compose target only. */
const zIndex = `.parent { background-color: #000; }
.child { z-index: -1; }
`;
const zScreen = (side: string) => `import { Box } from "@plasma-media/kiln";
import s from "./${side}.module.css";
export function ${side}() { return <Box class={s.parent}><Box class={s.child} /></Box>; }
`;
const zProject = (branch: string) => ({
  "screens/Root.tsx": `import { usePlatform } from "@plasma-media/kiln";
import { Panel } from "./Panel";
export function Root() { const p = usePlatform(); return <>{p === "${branch}" ? <Panel /> : <></>}</>; }
`,
  "screens/Panel.tsx": zScreen("Panel"),
  "screens/Panel.module.css": zIndex,
});

test("CSS which the target forbids is an error only in what this platform builds", context => {
  const foreignOnly = project(context, zProject("web"));
  compile(foreignOnly, "android");
  compile(foreignOnly, "web");
  assert.deepEqual(check({ config: join(foreignOnly, "kiln.config.json") }).diagnostics, []);
  const own = project(context, zProject("android"));
  const diagnostics = check({ config: join(own, "kiln.config.json") }).diagnostics;
  assert.deepEqual(diagnostics.map(item => [item.code, item.file, item.line]), [["KCSS0017", "screens/Panel.module.css", 2]]);
});

test("a conditional class of the other branch is not on the element for the target checks", context => {
  const root = project(context, {
    "screens/Panel.tsx": `import { Box, usePlatform } from "@plasma-media/kiln";
import s from "./Panel.module.css";
export function Panel() {
  const web = usePlatform() === "web";
  return <Box class={[s.plain, { [s.parent]: web }]}><Box class={s.child} /></Box>;
}
export function Other() { return <Box class={s.parent} />; }
`,
    "screens/Panel.module.css": `.plain { display: flex; }\n${zIndex}`,
  });
  compile(root, "android");
});

test("the screen of a route stays, although a screen uses it in a foreign branch only", context => {
  const root = project(context, {
    "routes/index.ts": `import { createFileRoute } from "@plasma-media/kiln";
import { Main } from "../screens/Main";
export const Route = createFileRoute("/")({ component: Main });
`,
    "screens/Main.tsx": `import { Box } from "@plasma-media/kiln";
export function Main() { return <Box id="mk-main" />; }
`,
    "screens/Home.tsx": `import { usePlatform } from "@plasma-media/kiln";
import { Main } from "./Main";
export function Home() { const p = usePlatform(); return <>{p === "web" ? <Main /> : <></>}</>; }
`,
  });
  writeFileSync(join(root, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", routeRoot: "src/routes", tsconfig: "tsconfig.json" }));
  for (const platform of ["android", "web"] as const) assert.equal(compile(root, platform).code.includes("mk-main"), true, platform);
});

test("elements of a foreign branch are not checked, although their classes stay", context => {
  const root = project(context, {
    "screens/Panel.tsx": `import { Box, usePlatform } from "@plasma-media/kiln";
import s from "./Panel.module.css";
export function Panel() {
  const p = usePlatform();
  return <Box>
    {p === "web" ? <Box class={s.parent}><Box class={s.child} /></Box> : <></>}
    <Box class={s.parent} /><Box class={s.child} />
  </Box>;
}
`,
    "screens/Panel.module.css": zIndex,
  });
  compile(root, "android");
});

test("the built Vite bundle of each web platform has nothing of the other branch", async context => {
  const app = new URL("../../fixtures/web-app/", import.meta.url);
  const require = createRequire(new URL("package.json", app));
  const load = (name: string) => import(pathToFileURL(require.resolve(name)).href);
  const vite = await load("vite");
  const solid = (await load("@solidjs/vite-plugin")).default;
  const { kiln } = await load("@plasma-media/kiln-vite-plugin");
  const root = temporary(context, fileURLToPath(new URL("../", import.meta.url)));
  writePruneProject(root);
  const page = temporary(context, fileURLToPath(app));
  writeFileSync(join(page, "main.ts"), 'export { screens } from "virtual:kiln/screens";\n');
  for (const platform of platforms.filter(name => name !== "android")) {
    const dist = join(page, `dist-${platform}`);
    await vite.build({
      root: page, configFile: false, logLevel: "silent",
      plugins: [kiln({ config: join(root, "kiln.config.json"), out: `kiln-${platform}`, platform }), solid()],
      build: { outDir: dist, emptyOutDir: true, minify: true, cssMinify: false, lib: { entry: "main.ts", formats: ["es"], fileName: "screens" } },
    });
    const read = (pattern: RegExp) => readdirSync(dist).filter(name => pattern.test(name)).map(name => readFileSync(join(dist, name), "utf8")).join("\n");
    const js = read(/\.m?js$/), css = read(/\.css$/);
    assert.equal(js.includes("mk-tv-"), false, `${platform}: JS`);
    assert.equal(js.includes("mk-web-cycle-a") && js.includes("mk-common"), true, platform);
    assert.equal(css.includes(colors.Web) && css.includes(frameColors.Web), true, platform);
    assert.equal(css.includes(colors.Tv) || css.includes(frameColors.Tv), false, `${platform}: CSS`);
    assert.equal(existsSync(join(page, `kiln-${platform}`, "dom/ui/screens/TvScreen.tsx")), false);
  }
});
