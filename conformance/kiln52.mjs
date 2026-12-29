// KILN-52: `.a:state .b` in Chromium through Vite. `node kiln52.mjs` writes, after every step of
// kiln52.cases.json, the rectangles of the elements and the colour of the screen every ten pixels;
// `--check` compares. CompiledKiln52Test holds Android to the same file.
import { capture } from "./screenshot.mjs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";
import { writeKiln52Project } from "./scripts/kiln52-project.mjs";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = async name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const solid = (await load("@solidjs/vite-plugin")).default;

const root = fileURLToPath(new URL(".kiln52-generated/", app));
const project = fileURLToPath(new URL(".kiln52-generated/", import.meta.url));
rmSync(root, { recursive: true, force: true });
rmSync(project, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
writeKiln52Project(project);
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<style>body { margin: 0; width: 960px; height: 540px; overflow: hidden; background: #000 } #app { height: 100% } *::-webkit-scrollbar { display: none }</style>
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
  let page;
  // A tab for each screen: one tab keeps the buffers of every module it has loaded, gigabytes of shared memory.
  const newTab = async () => {
    await page?.close();
    page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (["error", "warning"].includes(message.type()) && !message.text().startsWith("[EFFECT_RELAY_TEAR]")) errors.push(message.text());
    });
  };
  const settle = () => page.waitForTimeout(150);
  const read = async ids => {
    await settle();
    const rects = await page.evaluate(ids => Object.fromEntries(ids.flatMap(id => {
      const rect = document.getElementById(id)?.getBoundingClientRect();
      if (!rect || !rect.width) return [];
      return [[id, [rect.left, rect.top, rect.width, rect.height].map(Math.round)]];
    })), ids);
      const image = "data:image/png;base64," + (await capture(page)).toString("base64");
      // One line of text for one line of the grid: a letter for a colour.
      const grid = await page.evaluate(async source => {
        const picture = new Image();
        picture.src = source;
        await picture.decode();
        const canvas = document.createElement("canvas");
        canvas.width = picture.width;
        canvas.height = picture.height;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        context.drawImage(picture, 0, 0);
        const letters = { "000": "k", "333": "-", "0f0": "g", "00f": "b", "f00": "r", "fff": "w", "0ff": "c", "f0f": "m" };
        const rows = [];
        for (let y = 5; y < picture.height; y += 10) {
          let row = "";
          for (let x = 5; x < picture.width; x += 10) {
            const [r, g, b] = context.getImageData(x, y, 1, 1).data;
            const key = [r, g, b].map(v => (v > 224 ? "f" : v > 40 && v < 64 ? "3" : v < 24 ? "0" : "?")).join("");
            row += letters[key] ?? "?";
          }
          rows.push(row);
        }
        return rows;
      }, image);
    return { rects, grid };
  };
  const centre = async id => {
    const box = await page.locator(`#${id}`).boundingBox();
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  const cases = JSON.parse(readFileSync(new URL("kiln52.cases.json", import.meta.url), "utf8"));
  const found = {};
  const golden = new URL("kiln52.golden.json", import.meta.url);
  const recorded = process.argv.includes("--check") ? JSON.parse(readFileSync(golden, "utf8")) : null;
  // On a busy machine a state may take longer than one settling time to show: read it again until it is the recorded one.
  const shot = async (entry, step) => {
    const wanted = recorded && JSON.stringify(recorded[entry.name]?.[step]);
    const until = Date.now() + 10_000;
    for (;;) {
      const seen = await read(entry.ids);
      if (!wanted || JSON.stringify(seen) === wanted || Date.now() > until) return seen;
    }
  };
  for (const entry of cases) {
    await newTab();
    await page.mouse.move(955, 535);
    await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/#${entry.name}`, { timeout: 120_000 });
    await page.waitForLoadState("networkidle");
    await page.waitForFunction(id => document.getElementById(id), entry.ids[0]);
    const shots = { start: await shot(entry, "start") };
    for (const [index, [step, id]] of entry.steps.entries()) {
      if (step === "hover") await page.mouse.move(...await centre(id));
      else if (step === "away") await page.mouse.move(955, 535);
      else if (step === "press") { await page.mouse.move(...await centre(id)); await page.mouse.down(); }
      else if (step === "release") await page.mouse.up();
      else if (step === "activate") await page.evaluate(id => document.getElementById(id).click(), id);
      else {
        // A key, so that the focus which follows is `:focus-visible`, as after a key of a remote.
        await page.keyboard.press("Shift");
        await page.evaluate(id => document.getElementById(id).focus({ preventScroll: true }), id);
      }
      const label = `${index} ${step}${id ? " " + id : ""}`;
      shots[label] = await shot(entry, label);
    }
    found[entry.name] = shots;
  }
  // A touch leaves `:hover` on what it pressed; an ancestor is hovered by a pointer only.
  const touch = await browser.newContext({ viewport: { width: 960, height: 540 }, hasTouch: true, isMobile: true });
  const phone = await touch.newPage();
  await phone.goto(`http://127.0.0.1:${vite.httpServer.address().port}/#States`, { timeout: 120_000 });
  await phone.waitForFunction(() => document.getElementById("c1bg"));
  await phone.tap("#c1bg");
  await phone.waitForTimeout(150);
  assert.deepEqual(await phone.evaluate(() => [document.getElementById("c1bg").matches(":hover"),
    getComputedStyle(document.getElementById("c1op")).opacity]), [true, "0"]);
  assert.deepEqual(errors, []);
  const text = "{\n" + Object.entries(found).map(([name, shots]) => `${JSON.stringify(name)}:{\n` +
    Object.entries(shots).map(([step, shot]) => `${JSON.stringify(step)}:${JSON.stringify(shot)}`).join(",\n") + "}").join(",\n") + "\n}\n";
  if (process.argv.includes("--check")) assert.equal(text, readFileSync(golden, "utf8"));
  else writeFileSync(golden, text);
  console.log(`KILN-52: ${Object.values(found).reduce((sum, shots) => sum + Object.keys(shots).length, 0)} states in Chromium`);
} finally {
  await browser?.close();
  await vite.close();
  rmSync(root, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
}
