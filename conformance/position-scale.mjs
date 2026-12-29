// KILN-80: single-value positions (pixels) and `transform-origin` / `scale(0)` (bounds) in Chromium.
// `node position-scale.mjs` writes `position-scale.golden.json`, `--check` compares.
// CompiledPositionScaleTest holds Android to the same file.
import { capture } from "./screenshot.mjs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";
import { writePositionScaleProject } from "./scripts/position-scale-project.mjs";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = async name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const solid = (await load("@solidjs/vite-plugin")).default;

const root = fileURLToPath(new URL(".position-scale-generated/", app));
const project = fileURLToPath(new URL(".position-scale-generated/", import.meta.url));
rmSync(root, { recursive: true, force: true });
rmSync(project, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
mkdirSync(project, { recursive: true });
writePositionScaleProject(project);
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<style>body { margin: 0; width: 960px; height: 1200px; font-family: sans-serif; background: #fff } #app { height: 100% }</style>
<div id="app"></div><script type="module" src="/main.tsx"></script>`);
writeFileSync(join(root, "main.tsx"), `import { render } from "@solidjs/web";
import { screens } from "virtual:kiln/screens";

const name = location.hash.slice(1);
render(() => { const Screen = screens[name + ".tsx#" + name] as any; return <Screen />; }, document.getElementById("app")!);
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
  const errors = [];
  const openPage = async (viewport, hash) => {
    const page = await browser.newPage({ viewport });
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (["error", "warning"].includes(message.type()) && !message.text().startsWith("[EFFECT_RELAY_TEAR]")) errors.push(message.text());
    });
    await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/#${hash}`, { timeout: 120_000 });
    await page.waitForLoadState("networkidle", { timeout: 30_000 });
    await page.waitForSelector("#app [id]", { timeout: 30_000 });
    return page;
  };

  // 1. Positions: sample pixels every 4 px inside each 80x80 box.
  const posPage = await openPage({ width: 960, height: 540 }, "Positions");
  await posPage.waitForTimeout(100);
  const posImage = "data:image/png;base64," + (await capture(posPage)).toString("base64");
  const positions = await posPage.evaluate(async source => {
    const picture = new Image();
    picture.src = source;
    await picture.decode();
    const canvas = document.createElement("canvas");
    canvas.width = picture.width;
    canvas.height = picture.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(picture, 0, 0);
    return Object.fromEntries([...document.querySelectorAll("#app [id]")].map(el => {
      const box = el.getBoundingClientRect();
      const rect = [box.left, box.top, box.width, box.height].map(Math.round);
      const rows = [];
      for (let y = 2; y < rect[3]; y += 4) {
        let row = "";
        for (let x = 2; x < rect[2]; x += 4) {
          const [r, g, b] = ctx.getImageData(rect[0] + x, rect[1] + y, 1, 1).data;
          row += [r, g, b].map(v => v.toString(16).padStart(2, "0")).join("");
        }
        rows.push(row);
      }
      return [el.id, { rect, rows }];
    }));
  }, posImage);
  await posPage.close();

  // 2. Scales & transform-origin: bounding rects in rest / on / off states.
  const scalePage = await openPage({ width: 960, height: 1200 }, "Scales");
  const finish = () => scalePage.evaluate(() => document.getAnimations().forEach(a => {
    if (a.playState !== "paused") a.finish();
  }));
  const readBoxes = () => scalePage.evaluate(() => Object.fromEntries(
    [...document.querySelectorAll("#app [id]:not(#go):not(#sc_status)")].map(el => {
      const r = el.getBoundingClientRect();
      return [el.id, [r.x, r.y, r.width, r.height].map(v => Math.round(v * 10) / 10)];
    }),
  ));
  await finish();
  const scales = { rest: await readBoxes() };
  for (const state of ["on", "off"]) {
    await scalePage.evaluate(() => document.getElementById("go").click());
    await scalePage.waitForTimeout(50);
    await finish();
    await scalePage.waitForTimeout(30);
    scales[state] = await readBoxes();
  }
  // Probe focus and click on scale(0) button in Chromium.
  await scalePage.evaluate(() => document.getElementById("sc_btn").focus());
  const focusedInChromium = await scalePage.evaluate(() => document.activeElement?.id === "sc_btn");
  await scalePage.keyboard.press("Enter");
  const statusAfterEnter = await scalePage.evaluate(() => document.getElementById("sc_status").textContent);
  await scalePage.evaluate(() => document.getElementById("sc_btn").click());
  const statusAfterDomClick = await scalePage.evaluate(() => document.getElementById("sc_status").textContent);
  const buttonProbe = { focusedInChromium, statusAfterEnter, statusAfterDomClick };
  await scalePage.close();

  assert.deepEqual(errors, []);
  const golden = { Positions: positions, Scales: scales, buttonProbe };
  const file = new URL("position-scale.golden.json", import.meta.url);
  const text = JSON.stringify(golden) + "\n";
  if (process.argv.includes("--check")) assert.equal(text, readFileSync(file, "utf8"));
  else writeFileSync(file, text);
  console.log(`KILN-80: ${Object.keys(positions).length} position boxes, ${Object.keys(scales.rest).length} scale boxes (3 states), buttonProbe=${JSON.stringify(buttonProbe)}`);
} finally {
  await browser?.close();
  await vite.close();
  rmSync(root, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
}
