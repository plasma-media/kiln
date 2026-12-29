// KILN-62: `<linearGradient>` in Chromium through Vite. `node svg-gradient.mjs` writes the colour of every
// drawing of fixtures/svg-gradient every four pixels, in its three states; `--check` compares.
// CompiledSvgGradientTest holds Android to the same file.
import { capture } from "./screenshot.mjs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";
import { writeSvgGradientProject } from "./scripts/svg-gradient-project.mjs";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = async name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const solid = (await load("@solidjs/vite-plugin")).default;

const root = fileURLToPath(new URL(".svg-gradient-generated/", app));
const project = fileURLToPath(new URL(".svg-gradient-generated/", import.meta.url));
rmSync(root, { recursive: true, force: true });
rmSync(project, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
writeSvgGradientProject(project);
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<style>body { margin: 0; width: 960px; height: 540px; overflow: hidden; background: #fff } #app { height: 100% }</style>
<div id="app"></div><script type="module" src="/main.tsx"></script>`);
writeFileSync(join(root, "main.tsx"), `import { render } from "@solidjs/web";
import { screens } from "virtual:kiln/screens";

const Screen = screens["Gradients.tsx#Gradients"] as any;
render(() => <Screen label="button" />, document.getElementById("app")!);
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
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (["error", "warning"].includes(message.type()) && !message.text().startsWith("[EFFECT_RELAY_TEAR]")) errors.push(message.text());
  });
  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/`, { timeout: 120_000 });
  await page.waitForFunction(() => document.getElementById("themed"));
  // An id belongs to the document: every element with a gradient has its own.
  const ids = await page.evaluate(() => [...document.querySelectorAll("linearGradient")].map(node => node.id));
  assert.equal(new Set(ids).size, ids.length, `duplicate gradient ids: ${ids}`);
  const read = async () => {
    await page.waitForTimeout(300);
    const image = "data:image/png;base64," + (await capture(page)).toString("base64");
    const state = await page.evaluate(async source => {
      const picture = new Image();
      picture.src = source;
      await picture.decode();
      const canvas = document.createElement("canvas");
      canvas.width = picture.width;
      canvas.height = picture.height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.drawImage(picture, 0, 0);
      return Object.fromEntries([...document.querySelectorAll("svg[id]")].flatMap(svg => {
        const box = svg.getBoundingClientRect();
        if (!box.width) return [];
        const rect = [box.left, box.top, box.width, box.height].map(Math.round);
        const rows = [];
        for (let y = 2; y < rect[3]; y += 4) {
          let row = "";
          for (let x = 2; x < rect[2]; x += 4) {
            const [r, g, b] = context.getImageData(rect[0] + x, rect[1] + y, 1, 1).data;
            row += [r, g, b].map(v => v.toString(16).padStart(2, "0")).join("");
          }
          rows.push(row);
        }
        return [[svg.id, { rect, rows }]];
      }));
    }, image);
    return { state, image };
  };
  const shots = {};
  const keep = async name => {
    const { state, image } = await read();
    shots[name] = state;
    if (process.env.KILN_SHOTS) writeFileSync(join(process.env.KILN_SHOTS, `chromium-${name}.png`), Buffer.from(image.split(",")[1], "base64"));
  };
  await keep("start");
  await page.evaluate(() => document.getElementById("theme").click());
  await keep("night");
  // A key, so that the focus which follows is `:focus-visible`, as after a key of a remote.
  await page.keyboard.press("Shift");
  await page.evaluate(() => document.getElementById("focus").focus({ preventScroll: true }));
  await keep("focus");
  assert.deepEqual(errors, []);
  const golden = new URL("svg-gradient.golden.json", import.meta.url);
  const text = "{\n" + Object.entries(shots).map(([name, cells]) => `${JSON.stringify(name)}:{\n` +
    Object.entries(cells).map(([id, cell]) => `${JSON.stringify(id)}:${JSON.stringify(cell)}`).join(",\n") + "}").join(",\n") + "\n}\n";
  if (process.argv.includes("--check")) assert.equal(text, readFileSync(golden, "utf8"));
  else writeFileSync(golden, text);
  console.log(`KILN-62: ${Object.keys(shots.start).length} drawings in ${Object.keys(shots).length} states in Chromium`);
} finally {
  await browser?.close();
  await vite.close();
  rmSync(root, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
}
