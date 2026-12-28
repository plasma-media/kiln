// KILN-73: the screen of `scripts/width-project.mjs` in Chromium; `node width.mjs` writes the sizes at the
// start, middle and end of every transition, `--check` compares, CompiledWidthTransitionTest holds Android to it.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";
import { writeWidthProject } from "./scripts/width-project.mjs";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = async name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const solid = (await load("@solidjs/vite-plugin")).default;

/** Every step of the screen, and the times of a transition of 2000 ms (of 1000 ms delay too). */
const STEPS = [[0, 1], [1, 2], [2, 0]];
const TIMES = [0, 1000, 2000, 3000];

const root = fileURLToPath(new URL(".width-generated/", app));
// Under conformance, where `@plasma-media/kiln` resolves from.
const project = fileURLToPath(new URL(".width-generated/", import.meta.url));
rmSync(root, { recursive: true, force: true });
rmSync(project, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
mkdirSync(project, { recursive: true });
const screens = writeWidthProject(project);
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<style>body { margin: 0; width: 960px; height: 720px; font-family: sans-serif } #app { height: 100% }</style>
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
    page = await browser.newPage({ viewport: { width: 960, height: 720 } });
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      // `VirtualList` itself writes its window from an effect and Solid says so; it did before the remote.
      if (["error", "warning"].includes(message.type()) && !message.text().startsWith("[EFFECT_RELAY_TEAR]")) errors.push(message.text());
    });
  };
  await newTab();
  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/#Widths`, { timeout: 120_000 });
  await page.waitForLoadState("networkidle");
  await page.waitForSelector("#app [id]");
  // Transitions are held by hand, so that the middle is exactly the middle.
  const at = time => page.evaluate(time => {
    for (const animation of document.getAnimations()) { animation.pause(); animation.currentTime = time; }
  }, time);
  const read = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#app [id]:not(button)")].map(element => {
    const r = element.getBoundingClientRect();
    return [element.id, [r.x, r.width, r.height].map(value => Math.round(value))];
  })));
  const click = async () => {
    await page.evaluate(() => document.getElementById("go").click());
    await page.waitForTimeout(50);
  };
  const golden = { rest: await read() };
  for (const [from, to] of STEPS) {
    await click();
    for (const time of TIMES) {
      await at(time);
      golden[`${from}${to}@${time}`] = await read();
    }
    await page.evaluate(() => document.getAnimations().forEach(animation => animation.finish()));
  }
  // A change in the middle of a transition starts from where it is.
  await click();
  await at(1000);
  await click();
  for (const time of TIMES) {
    await at(time);
    golden[`turn@${time}`] = await read();
  }
  assert.deepEqual(errors, []);
  const file = new URL("width.golden.json", import.meta.url);
  const text = JSON.stringify(golden) + "\n";
  if (process.argv.includes("--check")) assert.equal(text, readFileSync(file, "utf8"));
  else writeFileSync(file, text);
  console.log(`KILN-73: ${Object.keys(golden).length} states in Chromium`);
} finally {
  await browser?.close();
  await vite.close();
  rmSync(root, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
}
