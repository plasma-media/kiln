import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";

const cases = JSON.parse(readFileSync(new URL("granularity.json", import.meta.url), "utf8"));
const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const { default: solid } = await load("@solidjs/vite-plugin");
const project = fileURLToPath(new URL("kiln85-project/", import.meta.url));
const build = fileURLToPath(new URL("build/", app));
mkdirSync(build, { recursive: true });
const root = mkdtempSync(join(build, "granularity-"));
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<style>body { margin: 0 }</style><div id="app"></div><script type="module" src="/main.tsx"></script>`);
writeFileSync(join(root, "main.tsx"), `
import { render } from "@solidjs/web";
import { screens, setLocale, createRouter, RouteOutlet } from "virtual:kiln/screens";
import { events, setRootMode } from "./kiln-web/dom/ui/state/audit85.ts";
const [name, root, routed] = location.hash.slice(1).split("/");
const Screen = Object.entries(screens).find(([key]) => key.endsWith("#" + name))![1] as any;
setRootMode(root === "root");
Object.assign(window, { events, setLocale });
render(() => routed ? <RouteOutlet router={createRouter()} /> : <Screen />, document.getElementById("app")!);
`);

const vite = await createServer({
  root, configFile: false, logLevel: "error", cacheDir: join(root, ".vite"),
  plugins: [kiln({ config: join(project, "kiln.config.json"), out: "kiln-web", platform: "web" }), solid()],
  server: { host: "127.0.0.1", port: 0, fs: { allow: [searchForWorkspaceRoot(root), project] } },
});
let browser;
try {
  await vite.listen();
  browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const base = `http://127.0.0.1:${vite.httpServer.address().port}/`;
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const take = () => page.evaluate(() => window.events.splice(0));
  const click = id => page.locator("#" + id).evaluate(element => element.click());
  const found = {};
  for (const [name, test] of Object.entries(cases)) {
    await page.setViewportSize({ width: 960, height: 540 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(base + (test.routed ? "?from=a" : "") + "#" + test.screen + "/" +
      (test.root ? "root" : "inner") + (test.routed ? "/routed" : ""), { timeout: 120_000 });
    // Changing only a hash does not mount the project a second time.
    await page.mouse.move(900, 500);
    await page.reload({ timeout: 120_000 });
    await page.locator("#" + test.ready).waitFor({ state: "attached" }).catch(error => {
      throw new Error(name + ": " + errors.join(", "), { cause: error });
    });
    if (test.initialText) {
      for (const [id, expected] of Object.entries(test.initialText)) {
        await page.waitForFunction(
          ([tag, val]) => document.getElementById(tag)?.textContent === val,
          [id, expected],
          { timeout: 10_000 },
        );
      }
    }
    await settle();
    if (test.action !== "mount") await take();
    const counts = {};
    const count = (events, prefix = "") => {
      for (const event of events) counts[prefix + event] = (counts[prefix + event] ?? 0) + 1;
    };
    switch (test.action) {
      case "mount": break;
      case "language": await page.evaluate(() => window.setLocale("en")); break;
      case "width": await page.setViewportSize({ width: 540, height: 540 }); break;
      case "reduced": await page.emulateMedia({ reducedMotion: "reduce" }); break;
      case "scroll":
        await page.locator("#scroll").evaluate(element => { element.scrollTop = 32; });
        break;
      case "frames":
        await (test.focus ? page.locator("#motion").focus() : click("motion"));
        await page.evaluate(() => document.getAnimations().forEach(animation => animation.pause()));
        await settle();
        count(await take());
        for (let frame = 1; frame <= 6; frame++) {
          await page.evaluate(frame => document.getAnimations().forEach(animation => { animation.currentTime = frame * 16; }), frame);
          await settle();
          count(await take(), `frame.${frame}.`);
        }
        assert.equal(await page.locator("#moving-width").evaluate(element => Math.round(element.getBoundingClientRect().width)), test.still ? 60 : 84, name);
        break;
      // KILN-91: two steps, counted apart, as the pseudo-class table of the KILN-85 audit does.
      case "focus":
      case "hover": {
        for (const [step, id] of [["1.", "#first"], ["2.", "#second"]]) {
          await (test.action === "focus" ? page.locator(id).focus() : page.hover(id));
          await settle();
          count(await take(), step);
        }
        break;
      }
      case "press":
        await page.hover("#first");
        await take();
        await page.mouse.down();
        await settle();
        count(await take(), "1.");
        await page.mouse.up();
        await settle();
        count(await take(), "2.");
        break;
      // Several clicks in one action run one after another.
      default: for (const id of test.action.split(" ")) { await click(id); await settle(); }
    }
    await settle();
    if (test.waitText) {
      for (const [id, expected] of Object.entries(test.waitText)) {
        await page.waitForFunction(
          ([tag, val]) => document.getElementById(tag)?.textContent === val,
          [id, expected],
          { timeout: 10_000 },
        );
      }
      await settle();
    }
    count(await take());
    if (test.text !== undefined) assert.equal(await page.locator("#" + test.ready).textContent(), test.text, name);
    if (test.action === "scroll") assert.equal(await page.locator("#scroll").evaluate(element => element.scrollTop), 32);
    if (test.action === "language" && test.screen === "EnvironmentAudit") assert.equal(await page.locator("#language").textContent(), "Row 1");
    if (test.action === "width") assert.equal(await page.locator("#window-class").textContent(), "compact");
    if (test.action === "theme") {
      assert.equal(await page.locator("[data-theme]").evaluate(element =>
        getComputedStyle(element).getPropertyValue("--t-audit-fill").trim()), "#ffeecc");
    }
    found[name] = counts;
    console.log("KILN-85 web", name, JSON.stringify(counts));
  }
  assert.deepEqual(errors, [], "browser errors");
  assert.deepEqual(found, Object.fromEntries(Object.entries(cases).map(([name, test]) => [name, test.now.web])));

  // KILN-87: same-source behavioral parity for translations and queries in Chromium.
  await page.setViewportSize({ width: 960, height: 540 });
  await page.goto(base + "#HookBehaviorAudit/inner", { timeout: 120_000 });
  await page.reload({ timeout: 120_000 });
  await page.locator("#beh-ready").waitFor({ state: "attached", timeout: 120_000 });
  await page.waitForFunction(() => document.getElementById("beh-err-msg")?.textContent === "boom87", null, { timeout: 10_000 });
  await page.waitForFunction(() => document.getElementById("beh-peer-1")?.textContent === "shared-1", null, { timeout: 10_000 });
  assert.equal(await page.locator("#beh-peer-2").textContent(), "shared-1");
  assert.equal(await page.locator("#beh-memo").textContent(), "Ряд m/0 элементов");
  assert.equal(await page.locator("#beh-effect").textContent(), "Ряд e");
  assert.equal(await page.locator("#beh-custom").textContent(), "Ряд c");
  assert.equal(await page.locator("#beh-prop-tr").textContent(), "Ряд p");
  assert.equal(await page.locator("#beh-aria").getAttribute("aria-label"), "Ряд a");
  assert.equal(await page.locator("#beh-input").getAttribute("placeholder"), "Поиск по name");
  await click("beh-aria");
  await settle();
  assert.equal(await page.locator("#beh-handler").textContent(), "Ряд h");

  await page.evaluate(() => window.setLocale("en"));
  await settle();
  assert.equal(await page.locator("#beh-memo").textContent(), "Row m/no items");
  assert.equal(await page.locator("#beh-effect").textContent(), "Row e");
  assert.equal(await page.locator("#beh-custom").textContent(), "Row c");
  assert.equal(await page.locator("#beh-prop-tr").textContent(), "Row p");
  assert.equal(await page.locator("#beh-aria").getAttribute("aria-label"), "Row a");
  assert.equal(await page.locator("#beh-input").getAttribute("placeholder"), "Search name");
  await click("beh-aria");
  await settle();
  assert.equal(await page.locator("#beh-handler").textContent(), "Row h");
  await click("beh-plural-1");
  await settle();
  assert.equal(await page.locator("#beh-memo").textContent(), "Row m/1 item");
  await click("beh-plural-2");
  await settle();
  assert.equal(await page.locator("#beh-memo").textContent(), "Row m/2 items");
  await page.evaluate(() => window.setLocale("ru"));
  await settle();
  assert.equal(await page.locator("#beh-memo").textContent(), "Ряд m/2 элемента");
  await click("beh-plural-5");
  await settle();
  assert.equal(await page.locator("#beh-memo").textContent(), "Ряд m/5 элементов");

  // Errored reset -> refetch -> recovered; Loading keepPrevious + invalidateQueries + untrack
  await click("beh-err-reset");
  await page.waitForFunction(() => document.getElementById("beh-err-ok")?.textContent === "recovered", null, { timeout: 10_000 });
  assert.equal(await page.locator("#beh-keep-data").textContent(), "keep-1");
  await click("beh-untrack-read");
  await settle();
  assert.equal(await page.locator("#beh-untracked").textContent(), "keep-1");
  await click("beh-invalidate");
  await page.waitForFunction(() => document.getElementById("beh-keep-data")?.textContent === "keep-2", null, { timeout: 10_000 });
  assert.equal(await page.locator("#beh-untracked").textContent(), "keep-1");
  assert.deepEqual(errors, [], "browser errors after HookBehaviorAudit");
} finally {
  await browser?.close();
  await vite.close();
  rmSync(root, { recursive: true, force: true });
}
