// KILN-48: scroll containers with padding and lists with `itemSize` in Chromium through Vite.
// `node kiln48.mjs` writes, for every screen at three scroll positions (or after every focus), the
// rectangles of the elements and the colour of the screen every ten pixels; `--check` compares.
// CompiledKiln48Test holds Android to the same file.
import { capture } from "./screenshot.mjs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";
import { CASES, writeKiln48Project } from "./scripts/kiln48-project.mjs";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = async name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const solid = (await load("@solidjs/vite-plugin")).default;

const root = fileURLToPath(new URL(".kiln48-generated/", app));
const project = fileURLToPath(new URL(".kiln48-generated/", import.meta.url));
rmSync(root, { recursive: true, force: true });
rmSync(project, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
writeKiln48Project(project);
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
  server: { host: "127.0.0.1", port: 0, watch: null, fs: { allow: [searchForWorkspaceRoot(root), project] } },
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
  const found = {};
  for (const entry of CASES) {
    await newTab();
    await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/#${entry.screen ?? entry.name}`, { timeout: 120_000 });
    await page.waitForLoadState("networkidle");
    await page.waitForFunction(id => document.getElementById(id), entry.scroll);
    await settle();
    const read = async () => {
      await settle();
      const rects = await page.evaluate(ids => Object.fromEntries(ids.flatMap(id => {
        const rect = document.getElementById(id)?.getBoundingClientRect();
        if (!rect || rect.right <= 0 || rect.bottom <= 0 || rect.left >= 960 || rect.top >= 540) return [];
        return [[id, [rect.left, rect.top, rect.width, rect.height].map(Math.round)]];
      })), entry.ids);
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
      const shot = { rects, grid };
      if (entry.checkExtent) {
        shot.scrollExtent = await page.evaluate(id => {
          const box = document.getElementById(id);
          return [box.scrollWidth - box.clientWidth, box.scrollHeight - box.clientHeight];
        }, entry.scroll);
      }
      return shot;
    };
    const shots = {};
    const vertical = entry.axis !== "x";
    if (entry.clicks) {
      shots.start = await read();
      for (const [step, id] of entry.clicks.entries()) {
        await page.click(`#${id}`);
        shots[`${step}-${id}`] = await read();
      }
    } else if (entry.keys) {
      // The keys of a remote; `held` sends them all before anything is looked at.
      await page.waitForFunction(() => document.activeElement !== document.body);
      shots.start = await read();
      for (const [step, key] of entry.keys.entries()) {
        await page.keyboard.press(key);
        if (!entry.held) shots[`${step}-${key}`] = await read();
        // A held key repeats with frames between.
        else await page.waitForTimeout(32);
      }
      if (entry.held) shots.held = await read();
    } else if (entry.focus) {
      for (const [step, id] of entry.focus.entries()) {
        await page.keyboard.press("Shift");
        await page.evaluate(([id, name]) => {
          const element = document.getElementById(id);
          if (!element) throw new Error(`${name}: ${id} is not there`);
          element.focus({ preventScroll: true });
        }, [id, entry.name]);
        shots[`${step}-${id}`] = await read();
      }
    } else {
      const ids = [entry.scroll, ...(entry.also ?? [])];
      const extent = await page.evaluate(([id, vertical]) => {
        const box = document.getElementById(id);
        return vertical ? box.scrollHeight - box.clientHeight : box.scrollWidth - box.clientWidth;
      }, [entry.scroll, vertical]);
      for (const at of entry.positions ?? (entry.axis ? ["start", "middle", "end"] : ["start"])) {
        if (at !== "start") {
          await page.evaluate(([ids, vertical, offset]) => {
            for (const id of ids) document.getElementById(id)[vertical ? "scrollTop" : "scrollLeft"] = offset;
          }, [ids, vertical, at === "end" ? 100000 : Math.floor(extent / 2)]);
        }
        shots[at] = await read();
      }
      if (entry.axis) shots.extent = extent;
    }
    found[entry.name] = shots;
  }
  assert.deepEqual(errors, []);
  const golden = new URL("kiln48.golden.json", import.meta.url);
  const text = "{\n" + Object.entries(found).map(([name, shots]) => `${JSON.stringify(name)}:${JSON.stringify(shots)}`).join(",\n") + "\n}\n";
  if (process.argv.includes("--check")) assert.equal(text, readFileSync(golden, "utf8"));
  else writeFileSync(golden, text);
  console.log(`KILN-48: ${CASES.length} cases in Chromium`);
} finally {
  await browser?.close();
  await vite.close();
  rmSync(root, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
}
