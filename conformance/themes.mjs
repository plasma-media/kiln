// KILN-40: `fixtures/kiln34/src/Themes.tsx` in Chromium. `node themes.mjs` writes the colours of every
// element with an id, computed and painted, in each state; `--check` compares. CompiledThemesTest reads it.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";
import { writeKiln34Project } from "./scripts/kiln34-project.mjs";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = async name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const solid = (await load("@solidjs/vite-plugin")).default;

const root = fileURLToPath(new URL(".themes-generated/", app));
// Under conformance, where `@plasma-media/kiln` resolves from.
const project = fileURLToPath(new URL(".themes-generated/", import.meta.url));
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
import { capture } from "./screenshot.mjs";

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
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    // `VirtualList` itself writes its window from an effect and Solid says so; it did before the remote.
    if (["error", "warning"].includes(message.type()) && !message.text().startsWith("[EFFECT_RELAY_TEAR]")) errors.push(message.text());
  });
  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/#Themes`, { timeout: 120_000 });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(300);

  /** Every element with an id: its box, the computed colours and the painted pixels at fixed places. */
  async function read() {
    const shot = (await capture(page, { caret: "hide" })).toString("base64");
    return page.evaluate(async data => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [image.width, image.height];
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.drawImage(image, 0, 0);
      const hex = (x, y) => [...context.getImageData(x, y, 1, 1).data].slice(0, 3).map(v => v.toString(16).padStart(2, "0")).join("");
      const rgb = css => css.match(/[\d.]+/g).slice(0, 3).map(v => Number(v).toString(16).padStart(2, "0")).join("");
      return Object.fromEntries([...document.querySelectorAll("#app [id]")].map(element => {
        const box = element.getBoundingClientRect();
        const [x, y, w, h] = [box.left, box.top, box.width, box.height].map(Math.round);
        const style = getComputedStyle(element);
        const at = (px, py) => [px, py, hex(px, py)];
        const middle = y + Math.floor(h / 2);
        // A dialog is above the rest and can hide a part of it: the pixel is then the one on top.
        const points = { in: at(x + w - 8, y + 3), left: at(x + 3, middle), top: at(x + Math.floor(w / 2), y + 2),
          corner: at(x, y), ...(element.id === "shadow" ? { out: at(x - 2, middle) } : {}),
          ...(element.id === "grad" ? { quarter: at(x + Math.floor(w / 4), middle), most: at(x + Math.floor(w * 3 / 4), middle) } : {}) };
        const texted = element.querySelector(":scope > span") ?? (element.tagName === "SPAN" || element.tagName === "INPUT" ? element : null);
        const text = texted && getComputedStyle(texted, texted.tagName === "INPUT" ? "::placeholder" : null).color;
        // Where a letter starts there is no flat colour to compare.
        if (text || element.id === "list") delete points.left;
        return [element.id, { rect: [x, y, w, h], background: style.backgroundColor, color: style.color,
          border: style.borderTopColor, ...(text ? { text: rgb(text) } : {}), points }];
      }));
    }, shot);
  }

  const found = { start: await read() };
  await page.click("#toggle");
  await page.mouse.move(959, 539);
  // A theme with a `transition` is on its way: each one is stopped half way through.
  await page.evaluate(() => document.getAnimations().filter(a => a instanceof CSSTransition).forEach(a => { a.pause(); a.currentTime = 100; }));
  found.middle = await read();
  await page.evaluate(() => document.getAnimations().filter(a => a instanceof CSSTransition).forEach(a => a.finish()));
  await page.waitForTimeout(100);
  found.light = await read();
  await page.click("#toggle");
  await page.mouse.move(959, 539);
  await page.evaluate(() => document.getAnimations().filter(a => a instanceof CSSTransition).forEach(a => a.finish()));
  await page.waitForTimeout(100);
  found.back = await read();
  await page.click("#open");
  await page.mouse.move(959, 539);
  await page.waitForTimeout(100);
  found.open = await read();
  assert.deepEqual(errors, []);
  const golden = new URL("themes.golden.json", import.meta.url);
  const text = JSON.stringify(found) + "\n";
  if (process.argv.includes("--check")) assert.equal(text, readFileSync(golden, "utf8"));
  else writeFileSync(golden, text);
  console.log(`KILN-40: ${Object.keys(found.start).length} themed elements in Chromium`);
} finally {
  await browser?.close();
  await vite.close();
  rmSync(root, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
}
