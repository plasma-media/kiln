// KILN-34: the screens of `fixtures/kiln34` in Chromium through Vite. `node kiln34.mjs` writes where every
// text is, `--check` compares; CompiledKiln34Test holds Android to the same file.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";
import { CLICKS, SCREENS, writeKiln34Project } from "./scripts/kiln34-project.mjs";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = async name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const solid = (await load("@solidjs/vite-plugin")).default;

const root = fileURLToPath(new URL(".kiln34-generated/", app));
// Under conformance, where `@plasma-media/kiln` resolves from.
const project = fileURLToPath(new URL(".kiln34-generated/", import.meta.url));
rmSync(root, { recursive: true, force: true });
rmSync(project, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
mkdirSync(project, { recursive: true });
writeKiln34Project(project);
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<style>body { margin: 0; width: 960px; height: 540px; font-family: sans-serif } #app { height: 100% }</style>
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
    page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      // `VirtualList` itself writes its window from an effect and Solid says so; it did before the remote.
      if (["error", "warning"].includes(message.type()) && !message.text().startsWith("[EFFECT_RELAY_TEAR]")) errors.push(message.text());
    });
  };
  const open = async hash => {
    await newTab();
    await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/#${hash}`, { timeout: 120_000 });
    await page.waitForLoadState("networkidle");
    await settle();
  };

  const found = {};
  for (const name of SCREENS) {
    await newTab();
    await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/#${name}`, { timeout: 120_000 });
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(300);
    // Every text which is at least partly on screen, with the top left corner of its element.
    const read = () => page.evaluate(() => [...document.querySelectorAll("span, p, h1, h2")].flatMap(element => {
      const rect = element.getBoundingClientRect();
      if (!element.textContent || !rect.width) return [];
      let [left, top, right, bottom] = [rect.left, rect.top, rect.right, rect.bottom];
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (getComputedStyle(parent).overflow === "visible") continue;
        const clip = parent.getBoundingClientRect();
        [left, top, right, bottom] = [Math.max(left, clip.left), Math.max(top, clip.top), Math.min(right, clip.right), Math.min(bottom, clip.bottom)];
      }
      return right > left && bottom > top && left < 960 && top < 540
        ? [[element.textContent, Math.round(rect.left), Math.round(rect.top)]] : [];
    }));
    found[name] = await read();
    // KILN-39: the caret of each field while it has the focus; CaretTest holds Android to it.
    if (name === "Caret") {
      found["Caret.fields"] = [];
      for (const field of await page.locator("input").all()) {
        await field.focus();
        await page.waitForTimeout(100);
        found["Caret.fields"].push(await field.evaluate(element => [element.id, getComputedStyle(element).caretColor]));
      }
    }
    if (CLICKS[name]) {
      for (const id of CLICKS[name]) {
        await page.click(`#${id}`);
        await page.waitForTimeout(50);
        // KILN-39: every step of the dialogs is a layout of its own.
        if (name === "Dialogs") found[`${name}.${id}`] = await read();
      }
      await page.waitForTimeout(100);
      found[name + "!"] = await read();
    }
    // KILN-38 r3: dynamic % inside flex: 1 row and inside <dialog>, plus custom font width inside <dialog>.
    if (name === "Rich") {
      await page.reload();
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(200);
      const widthOf = id => page.locator(`#${id}`).evaluate(el => Math.round(el.getBoundingClientRect().width));
      const barBefore = await widthOf("bar");
      const flexBefore = await widthOf("flexBar");
      await page.click("#openDlg");
      await page.waitForTimeout(100);
      const dlgBarBefore = await widthOf("dlgBar");
      const dlgFontW = await widthOf("dlgFont");
      await page.click("#dlgBump");
      await page.waitForTimeout(100);
      const dlgBarAfter = await widthOf("dlgBar");
      const barAfter = await widthOf("bar");
      const flexAfter = await widthOf("flexBar");
      found["Rich.seams"] = [barBefore, flexBefore, dlgBarBefore, dlgFontW, dlgBarAfter, barAfter, flexAfter];
    }
    assert.ok(found[name].length, `${name} shows nothing; ${errors.join("; ")}`);
  }
  assert.deepEqual(errors, []);
  const golden = new URL("kiln34.golden.json", import.meta.url);
  const text = JSON.stringify(found) + "\n";
  if (process.argv.includes("--check")) assert.equal(text, readFileSync(golden, "utf8"));
  else writeFileSync(golden, text);
  console.log(`KILN-34: ${SCREENS.length} screens in Chromium`);
} finally {
  await browser?.close();
  await vite.close();
  rmSync(root, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
}
