// KILN-74: the screens of `scripts/placed-project.mjs` in Chromium; `node placed.mjs` writes the boxes in every
// state, `--check` compares, CompiledPlacedRootTest holds Android to it.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";
import { writePlacedProject } from "./scripts/placed-project.mjs";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = async name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const solid = (await load("@solidjs/vite-plugin")).default;

const root = fileURLToPath(new URL(".placed-generated/", app));
// Under conformance, where `@plasma-media/kiln` resolves from.
const project = fileURLToPath(new URL(".placed-generated/", import.meta.url));
rmSync(root, { recursive: true, force: true });
rmSync(project, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
mkdirSync(project, { recursive: true });
const screens = writePlacedProject(project);
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<style>body { margin: 0; width: 960px; height: 800px; font-family: sans-serif } #app { height: 100% }</style>
<div id="app"></div><script type="module" src="/main.tsx"></script>`);
writeFileSync(join(root, "main.tsx"), `import { render } from "@solidjs/web";
import { screens } from "virtual:kiln/screens";

const name = location.hash.slice(1);
render(() => { const Screen = screens[name + ".tsx#" + name] as any; return <Screen />; }, document.getElementById("app")!);
`);

const vite = await createServer({
  // Removed with `root` above: every run starts from a cold cache.
  root, configFile: false, logLevel: "error", cacheDir: join(root, ".vite"),
  plugins: [kiln({ config: join(project, "kiln.config.json"), out: "kiln-web", platform: "web" }), solid()],
  server: { host: "127.0.0.1", port: 0, fs: { allow: [searchForWorkspaceRoot(root), project] } },
});
let browser;
try {
  await vite.listen();
  browser = await chromium.launch();
  const errors = [];
  let page;
  // A tab for each screen: one tab keeps the buffers of every module it has loaded, gigabytes of shared memory.
  const newTab = async () => {
    await page?.close();
    page = await browser.newPage({ viewport: { width: 960, height: 800 } });
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      // `VirtualList` itself writes its window from an effect and Solid says so; it did before the remote.
      if (["error", "warning"].includes(message.type()) && !message.text().startsWith("[EFFECT_RELAY_TEAR]")) errors.push(message.text());
    });
  };
  const read = () => page.evaluate(() => {
    const boxes = Object.fromEntries([...document.querySelectorAll("#app [id]:not(#go, #low, #hits, #under)")].map(element => {
      const r = element.getBoundingClientRect();
      return [element.id, [r.x, r.y, r.width, r.height].map(value => Math.round(value))];
    }));
    for (const id of ["hits", "under"]) {
      const element = document.getElementById(id);
      if (element) boxes[id] = element.textContent;
    }
    return boxes;
  });
  // Transitions are held by hand, so that the middle is exactly the middle.
  const at = time => page.evaluate(time => {
    for (const animation of document.getAnimations()) { animation.pause(); animation.currentTime = time; }
  }, time);
  const finish = () => page.evaluate(() => document.getAnimations().forEach(animation => animation.finish()));
  const click = async id => {
    await page.evaluate(id => document.getElementById(id).click(), id);
    await page.waitForTimeout(50);
  };
  const centre = async id => page.evaluate(id => {
    const r = document.getElementById(id).getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  }, id);
  const golden = {};
  for (const name of screens) {
    await newTab();
    await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/#${name}`, { timeout: 120_000 });
    await page.waitForLoadState("networkidle");
    await page.waitForSelector("#app [id]");
    const states = golden[name] = { rest: await read() };
    const take = async state => { await finish(); await page.waitForTimeout(30); states[state] = await read(); };
    if (name !== "Sources") {
      await click("go");
      if (name === "Around") {
        await at(1000);
        states.middle = await read();
      }
      await take("on");
      await click("go");
      await take("off");
      continue;
    }
    await click("own");
    await take("own");
    await click("grouped");
    await take("grouped");
    for (let tabs = 0; tabs < 20 && await page.evaluate(() => document.activeElement?.id !== "focused"); tabs++) {
      await page.keyboard.press("Tab");
    }
    await take("focused");
    await page.mouse.move(...await centre("hovered"));
    await take("hovered");
    await page.mouse.move(959, 799);
    await page.evaluate(() => document.activeElement.blur());
    // The centre of the raised button is under the cover, until the state of its component raises it.
    const point = await centre("lift");
    await page.mouse.click(...point);
    await take("covered");
    await click("go");
    await take("on");
    await page.mouse.click(...point);
    await take("raised");
    await click("low");
    await take("both");
    await click("go");
    await take("low");
  }
  assert.deepEqual(errors, []);
  const file = new URL("placed.golden.json", import.meta.url);
  const text = JSON.stringify(golden) + "\n";
  if (process.argv.includes("--check")) assert.equal(text, readFileSync(file, "utf8"));
  else writeFileSync(file, text);
  console.log(`KILN-74: ${Object.values(golden).reduce((sum, states) => sum + Object.keys(states).length, 0)} states in Chromium`);
} finally {
  await browser?.close();
  await vite.close();
  rmSync(root, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
}
