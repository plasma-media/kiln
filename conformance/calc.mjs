// KILN-78: the screen of `scripts/calc-project.mjs` in Chromium; `node calc.mjs` writes the boxes at rest, with a
// focused button and in both states of its classes, `--check` compares, CompiledCalcTest holds Android to it.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";
import { writeCalcProject } from "./scripts/calc-project.mjs";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = async name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const solid = (await load("@solidjs/vite-plugin")).default;

const root = fileURLToPath(new URL(".calc-generated/", app));
// Under conformance, where `@plasma-media/kiln` resolves from.
const project = fileURLToPath(new URL(".calc-generated/", import.meta.url));
rmSync(root, { recursive: true, force: true });
rmSync(project, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
mkdirSync(project, { recursive: true });
const screens = writeCalcProject(project);
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<style>body { margin: 0; width: 960px; height: 2400px; font-family: sans-serif } #app { height: 100% }</style>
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
    page = await browser.newPage({ viewport: { width: 960, height: 2400 } });
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      // `VirtualList` itself writes its window from an effect and Solid says so; it did before the remote.
      if (["error", "warning"].includes(message.type()) && !message.text().startsWith("[EFFECT_RELAY_TEAR]")) errors.push(message.text());
    });
  };
  const read = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#app [id]:not(#go)")].map(element => {
    const r = element.getBoundingClientRect();
    return [element.id, [r.x, r.y, r.width, r.height].map(value => Math.round(value * 10) / 10)];
  })));
  const golden = {};
  for (const name of screens) {
    await newTab();
    await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/#${name}`, { timeout: 120_000 });
    await page.waitForLoadState("networkidle");
    await page.waitForSelector("#app [id]");
    // The keyframes and the transitions are read where they end.
    const finish = () => page.evaluate(() => document.getAnimations().forEach(animation => animation.finish()));
    await finish();
    const states = golden[name] = { rest: await read() };
    await page.focus("#focused");
    await finish();
    states.focus = await read();
    for (const state of ["on", "off"]) {
      await page.evaluate(() => document.getElementById("go").click());
      await page.waitForTimeout(50);
      await page.evaluate(() => document.getAnimations().forEach(animation => animation.finish()));
      await page.waitForTimeout(30);
      states[state] = await read();
    }
  }
  assert.deepEqual(errors, []);
  const file = new URL("calc.golden.json", import.meta.url);
  const text = JSON.stringify(golden) + "\n";
  if (process.argv.includes("--check")) assert.equal(text, readFileSync(file, "utf8"));
  else writeFileSync(file, text);
  console.log(`KILN-78: ${Object.values(golden).reduce((sum, states) => sum + Object.keys(states).length, 0)} states in Chromium`);
} finally {
  await browser?.close();
  await vite.close();
  rmSync(root, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
}
