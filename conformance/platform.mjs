// KILN-21 in Chromium: usePlatform's TV default, useWindowClass by the table which Robolectric
// reads too (CompiledPlatformTest), setTvMode, and state kept across changes.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";
import { alive, handlerForms, markupForms, writePlatformProject } from "./scripts/platform-screens.mjs";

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
<style>#app { height: 100% }</style><div id="app"></div><script type="module" src="/main.tsx"></script>`);
writeFileSync(join(root, "main.tsx"), `import { render } from "@solidjs/web";
import { screens } from "virtual:kiln/screens";
const name = location.hash.slice(1) || "Modes";
const Screen = screens["screens/" + name + ".tsx#" + name] as any;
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
      await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/`, { timeout: 120_000 });
      await page.waitForSelector("#outer", { state: "attached" });
      const click = id => page.evaluate(id => document.getElementById(id).click(), id);
      const has = async (id, expected = true) => {
        await page.waitForFunction(([id, expected]) => Boolean(document.getElementById(id)) === expected, [id, expected], { timeout: 30_000 })
          .catch(() => assert.fail(`${platform}: #${id} expected ${expected ? "present" : "absent"}`));
        checked++;
      };
      const tv = async yes => { await has(yes ? "tv-yes" : "tv-no"); await has(yes ? "tv-no" : "tv-yes", false); };

      await tv(tvDevice);
      await click("outer");
      await click("wide");
      for (const step of steps) {
        await page.setViewportSize({ width: step.width, height: 540 });
        // `change` of a media query comes with a rendered frame: without the wait the old class would pass.
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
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

      // The forms of a condition run as this platform: elements and what the handler logs.
      const forms = await browser.newPage();
      const messages = [];
      forms.on("pageerror", error => errors.push(error.message));
      forms.on("console", message => messages.push(message.text()));
      await forms.goto(`http://127.0.0.1:${vite.httpServer.address().port}/#Forms`, { timeout: 120_000 });
      await forms.waitForSelector("#run", { state: "attached" });
      const marker = (form, on) => `mk-${form}-${alive(on, platform) ? "yes" : "no"}`;
      for (const [form, on] of Object.entries(markupForms)) {
        const ids = await forms.evaluate(form => [...document.querySelectorAll(`[id^="mk-${form}-"]`)].map(e => e.id), form);
        assert.deepEqual(ids, [marker(form, on)], `${platform}: ${form}`);
        checked++;
      }
      await forms.evaluate(() => document.getElementById("run").click());
      const expected = Object.entries(handlerForms).map(([form, on]) => marker(form, on)).sort();
      const logged = () => messages.filter(line => line.startsWith("[kiln] ")).map(line => line.slice("[kiln] ".length)).sort();
      for (let wait = 0; wait < 50 && logged().length < expected.length; wait++) await forms.waitForTimeout(20);
      await forms.waitForTimeout(50);
      assert.deepEqual(logged(), expected, `${platform}: handler`);
      assert.deepEqual(errors, [], platform);
      checked++;
      await forms.close();
    } finally {
      await vite.close();
    }
  }
} finally {
  await browser?.close();
  for (const directory of [root, project]) rmSync(directory, { recursive: true, force: true });
}
console.log(`platform: ${checked} checks passed on web, tizen and webos`);
