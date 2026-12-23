// KILN-21: every form of a platform condition on every platform of both targets, from TSX.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "@plasma-media/kiln/cli";
import { analyze, apiTypeUrls } from "@plasma-media/kiln-core/parse";
import { checkTarget, type KilnTarget } from "@plasma-media/kiln-core/target";
import { compose } from "@plasma-media/kiln-target-compose";
import { alive, handlerForms, markupForms, writePlatformProject } from "../scripts/platform-screens.mjs";

const platforms = ["android", "web", "tizen", "webos"] as const;

function workspace(context: TestContext, parent = tmpdir()) {
  const root = mkdtempSync(join(parent, ".kiln-platform-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  writePlatformProject(root);
  return root;
}

function compile(root: string, platform: string) {
  const target = platform === "android" ? "compose" : "dom";
  const out = join(root, `out-${platform}`);
  const result = build({ config: join(root, "kiln.config.json"), target, platform, out });
  assert.deepEqual(result.diagnostics, [], platform);
  return out;
}

test("the Kotlin of a platform names no marker of another one", context => {
  const root = workspace(context);
  const code = readFileSync(join(compile(root, "android"), "compose/m_screens/m_Forms_2e_tsx/Screen_Forms.kt"), "utf8");
  for (const [form, on] of [...Object.entries(markupForms), ...Object.entries(handlerForms)]) {
    const yes = alive(on as string, "android");
    // Forms with one branch only have the marker of one side.
    assert.equal(code.includes(`mk-${form}-${yes ? "no" : "yes"}`), false, `dead ${form}`);
    assert.equal(code.includes(`mk-${form}-${yes ? "yes" : "no"}`), true, `live ${form}`);
  }
  // What depends on a signal stays a condition; `on() && false` is decided by the build.
  assert.match(code, /on\(\) && true/);
  assert.match(code, /mk-signal-and/);
  assert.match(code, /mk-signal-or/);
  for (const dead of ["mk-signal-off", "mk-signal-foreign"]) assert.equal(code.includes(dead), false, dead);
  // `gone` is a root without `fallback`: nothing is left of it here.
  assert.match(code, /mk-gone-no/);
});

test("the built Vite bundle of each web platform has the strings of its branches only", async context => {
  const app = new URL("../../fixtures/web-app/", import.meta.url);
  const require = createRequire(new URL("package.json", app));
  const load = (name: string) => import(pathToFileURL(require.resolve(name)).href);
  const vite = await load("vite");
  const solid = (await load("@solidjs/vite-plugin")).default;
  const { kiln } = await load("@plasma-media/kiln-vite-plugin");
  // The Kiln project resolves `@plasma-media/kiln` from conformance, the page resolves Solid from the web app.
  const project = workspace(context, fileURLToPath(new URL("../", import.meta.url)));
  const page = mkdtempSync(join(fileURLToPath(app), ".kiln-platform-"));
  context.after(() => rmSync(page, { force: true, recursive: true }));
  writeFileSync(join(page, "main.ts"), 'export { screens } from "virtual:kiln/screens";\n');
  for (const platform of platforms.filter(name => name !== "android")) {
    const dist = join(page, `dist-${platform}`);
    // The plugin runs the CLI with its `platform` option, as an application does.
    await vite.build({
      root: page, configFile: false, logLevel: "silent",
      plugins: [kiln({ config: join(project, "kiln.config.json"), out: `kiln-${platform}`, platform }), solid()],
      build: { outDir: dist, emptyOutDir: true, minify: true, cssMinify: false, lib: { entry: "main.ts", formats: ["es"], fileName: "screens" } },
    });
    const bundle = readdirSync(dist).filter(name => /\.m?js$/.test(name)).map(name => readFileSync(join(dist, name), "utf8")).join("\n");
    for (const [form, on] of [...Object.entries(markupForms), ...Object.entries(handlerForms)]) {
      const yes = alive(on as string, platform);
      assert.equal(bundle.includes(`mk-${form}-${yes ? "no" : "yes"}`), false, `${platform}: dead ${form}`);
      assert.equal(bundle.includes(`mk-${form}-${yes ? "yes" : "no"}`), true, `${platform}: live ${form}`);
    }
    // `flag() && false` removes its branch, `flag() || false` keeps both.
    assert.ok(bundle.includes("mk-signal-off") && bundle.includes("mk-signal-or"), platform);
    assert.equal(bundle.includes("mk-signal-and"), false, platform);
    assert.equal(bundle.includes("mk-signal-foreign"), platform === "web", platform);
    // The dead `case` is gone from the printed source too, not only after the minifier.
    const printed = readFileSync(join(page, `kiln-${platform}`, "dom/ui/screens/Forms.tsx"), "utf8");
    assert.equal(printed.includes(`mk-h-switch-${alive("tv", platform) ? "no" : "yes"}`), false, `${platform}: dead case`);
  }
});

test("a capability which the target lacks is an error in its own branches only", context => {
  const root = mkdtempSync(join(tmpdir(), ".kiln-platform-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  writePlatformProject(root, { Forms: [
    'import { Box, Button, Image, Show, logFrame, usePlatform } from "@plasma-media/kiln";',
    "export function Forms(props: { src: string }) {",
    "  const p = usePlatform();",
    "  return <Box>",
    '    <Show when={p === "web"}><Image src={props.src} /></Show>',
    '    <Button onClick={() => { if (p === "web") logFrame("a", "b"); }} />',
    "  </Box>;",
    "}",
  ].join("\n") });
  const target: KilnTarget = {
    ...compose, platforms: ["android", "web"],
    capabilities: { ...compose.capabilities, Image: { unsupported: "no" }, logFrame: { unsupported: "no" } },
  };
  const publicTypes = ["../types.d.ts", "../package.json"].map(file => new URL(file, import.meta.resolve("@plasma-media/kiln/cli")));
  const parsed = analyze(join(root, "kiln.config.json"), [...apiTypeUrls, ...publicTypes]);
  assert.deepEqual(parsed.diagnostics, []);
  const input = { ir: parsed.ir, css: parsed.css, views: parsed.ui!, logic: parsed.logic, contractsPackage: "c", sources: {} };
  assert.deepEqual(checkTarget(target, input, "android"), []);
  assert.deepEqual(checkTarget(target, input, "web").map(d => [d.code, d.line]).sort(), [["KTGT0001", 5], ["KTGT0001", 6]]);
});
