// KILN-47: the table of `scripts/roots-project.mjs` in Chromium. Every case must be where the same markup
// written without components is; `node roots.mjs` writes the rectangles, `--check` compares, and
// CompiledRootsTest holds Android to the same file.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";
import { PRODUCT, rootCases, writeRootsProject } from "./scripts/roots-project.mjs";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = async name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const solid = (await load("@solidjs/vite-plugin")).default;

const root = fileURLToPath(new URL(".roots-generated/", app));
// Under conformance, where `@plasma-media/kiln` resolves from.
const project = fileURLToPath(new URL(".roots-generated/", import.meta.url));
rmSync(root, { recursive: true, force: true });
rmSync(project, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
mkdirSync(project, { recursive: true });
const screens = writeRootsProject(project);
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
  const found = {};
  for (const name of screens) {
    await newTab();
    await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/#${name}`, { timeout: 120_000 });
    await page.waitForLoadState("networkidle");
    await page.waitForSelector("#app [id]");
    const read = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#app [id]")].map(element => {
      const r = element.getBoundingClientRect();
      return [element.id, [r.x, r.y, r.width, r.height].map(Math.round)];
    })));
    found[name] = await read();
    if (name !== "Switching") continue;
    await page.focus("#keep");
    for (const step of [1, 2]) {
      await page.click("#keep");
      await page.waitForTimeout(100);
      found[`${name}.${step}`] = await read();
      assert.equal(await page.evaluate(() => `${document.activeElement.id} ${document.activeElement.textContent}`), `keep ${step}`);
    }
  }
  assert.deepEqual(errors, []);
  const golden = {};
  for (const name of screens.filter(name => name.startsWith("Parts"))) {
    const plain = name.replace("Parts", "Plain");
    assert.deepEqual(found[name], found[plain], `${name}: components and plain markup differ in Chromium`);
    golden[name] = found[name];
  }
  for (const name of ["Switching", "Switching.1", "Switching.2"]) golden[name] = found[name];
  const file = new URL("roots.golden.json", import.meta.url);
  const text = JSON.stringify(golden) + "\n";
  if (process.argv.includes("--check")) assert.equal(text, readFileSync(file, "utf8"));
  else writeFileSync(file, text);
  console.log(`KILN-47: ${rootCases().length} of ${PRODUCT} cases in Chromium`);
} finally {
  await browser?.close();
  await vite.close();
  rmSync(root, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
}
