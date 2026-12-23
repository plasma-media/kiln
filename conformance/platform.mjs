// KILN-21 in Chromium: usePlatform's TV default, useWindowClass by the table which Robolectric
// reads too (CompiledPlatformTest), setTvMode, and state kept across changes.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";
import { writePlatformProject } from "./scripts/platform-screens.mjs";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = async name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const solid = (await load("@solidjs/vite-plugin")).default;

const root = fileURLToPath(new URL(".platform-generated/", app));
const project = fileURLToPath(new URL(".platform-generated/", import.meta.url));
const { steps } = JSON.parse(readFileSync(new URL("platform.cases.json", import.meta.url), "utf8"));
for (const directory of [root, project]) rmSync(directory, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
writePlatformProject(project);
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<div id="app"></div><script type="module" src="/main.tsx"></script>`);
writeFileSync(join(root, "main.tsx"), `import { render } from "@solidjs/web";
import { screens } from "virtual:kiln/screens";
const Screen = screens["screens/Modes.tsx#Modes"] as any;
render(() => <Screen />, document.getElementById("app")!);
`);

let browser;
let checked = 0;
try {
  browser = await chromium.launch();
  for (const [platform, tvDevice] of [["web", false], ["tizen", true], ["webos", true]]) {
    const vite = await createServer({
      root, configFile: false, logLevel: "error",
      plugins: [kiln({ config: join(project, "kiln.config.json"), out: `kiln-${platform}`, platform }), solid()],
      server: { host: "127.0.0.1", port: 0, fs: { allow: [searchForWorkspaceRoot(root)] } },
    });
    try {
      await vite.listen();
      const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
      const errors = [];
      const log = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("console", message => log.push(message.text()));
      // Vite reloads the page once while it pre-bundles the dependencies.
      page.on("framenavigated", () => { log.length = 0; });
      await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/`);
      await page.waitForSelector("#outer", { state: "attached" });
      const click = id => page.evaluate(id => document.getElementById(id).click(), id);
      const has = async (id, expected = true) => {
        await page.waitForFunction(([id, expected]) => Boolean(document.getElementById(id)) === expected, [id, expected], { timeout: 5000 })
          .catch(() => assert.fail(`${platform}: #${id} expected ${expected ? "present" : "absent"}`));
        checked++;
      };
      const tv = async yes => { await has(yes ? "tv-yes" : "tv-no"); await has(yes ? "tv-no" : "tv-yes", false); };

      await tv(tvDevice);
      await click("outer");
      await click("wide");
      for (const step of steps) {
        await page.setViewportSize({ width: step.width, height: 540 });
        await has(`size-${step.class}`);
        await has("outer-hit");
        await has("narrow", step.wide === null);
        if (step.wide) await has(`wide-${step.wide}`);
      }
      await click("force-tv");
      await tv(true);
      await click("force-phone");
      await tv(false);
      await click("force-auto");
      await tv(tvDevice);
      await has("outer-hit");

      await page.waitForTimeout(100);
      // Neither a new class nor `setTvMode` runs the component again; effects which read them do run.
      assert.equal(log.filter(line => line === "[kiln-body] Modes").length, 1, `${platform}: ${log}`);
      const effects = log.filter(line => line.startsWith("[kiln-effect] ")).map(line => line.slice("[kiln-effect] ".length));
      // The first value and one run for each of the three changes of the override.
      assert.deepEqual(effects.filter(value => value.endsWith("tv")),
        tvDevice ? ["tv", "tv", "no-tv", "tv"] : ["no-tv", "tv", "no-tv", "no-tv"], platform);
      assert.deepEqual(effects.filter(value => !value.endsWith("tv")), ["expanded", "medium", "compact", "expanded"], platform);
      assert.deepEqual(errors, [], platform);
      await page.close();
    } finally {
      await vite.close();
    }
  }
} finally {
  await browser?.close();
  for (const directory of [root, project]) rmSync(directory, { recursive: true, force: true });
}
console.log(`platform: ${checked} checks passed on web, tizen and webos`);
