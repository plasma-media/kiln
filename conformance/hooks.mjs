// KILN-32 in Chromium through Vite: custom hooks, module state, context and the shared query cache of
// `conformance/hooks-project`. Robolectric runs the same project in CompiledHooksTest.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = async name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const solid = (await load("@solidjs/vite-plugin")).default;

const root = fileURLToPath(new URL(".hooks-generated/", app));
const project = fileURLToPath(new URL("hooks-project/", import.meta.url));
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<div id="app"></div><script type="module" src="/main.tsx"></script>`);
writeFileSync(join(root, "main.tsx"), `import { render } from "@solidjs/web";
import { screens } from "virtual:kiln/screens";
const [file, name] = (location.hash.slice(1) || "Hooks").split(":");
const Screen = screens["screens/" + file + ".tsx#" + (name ?? file)] as any;
render(() => <Screen />, document.getElementById("app")!);
`);

const vite = await createServer({
  root, configFile: false, logLevel: "error",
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
  const open = async (hash, ready) => {
    await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/#${hash}`);
    await page.reload();
    await page.waitForSelector(ready, { state: "attached" });
  };
  const is = async (id, expected) => {
    await page.waitForFunction(([id, expected]) => document.getElementById(id)?.textContent === expected, [id, expected], { timeout: 5000 })
      .catch(async () => assert.fail(`#${id}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(
        await page.evaluate(id => document.getElementById(id)?.textContent, id))}; ${errors.join("; ")}`));
  };
  const click = id => page.evaluate(id => document.getElementById(id).click(), id);

  await open("Hooks", "#first");
  await is("first", "1");
  await is("second", "10");
  await is("chain", "3 6");
  await is("label", "start");
  await is("title", "title 7 title 8");
  await is("pages", "page 1");
  await click("more");
  await is("pages", "page 1, page 2");
  await click("add");
  await is("first", "2");
  await is("second", "10");
  await is("chain", "4 8");
  await is("label", "changed");
  await is("loads", "2");
  await click("toggle");
  await page.waitForFunction(() => ["a", "b"].every(name => Number(document.getElementById(`${name}-ticks`)?.textContent) >= 3));
  await click("toggle");
  await page.waitForSelector("#a-ticks", { state: "detached" });
  await open("Session", "#one");
  await is("background", "done");
  await is("one", "guest 1 0");
  await is("two", "guest 1 0");
  await is("summary", "guest 1/1");
  await click("visit");
  await is("one", "guest 2 1");
  await is("two", "guest 2 1");
  await is("summary", "guest 2/2");
  await click("set");
  await is("one", "guest 10 1");
  await click("rename");
  await is("one", "ann 11 1");
  await is("summary", "ann 11/11");
  await click("reset");
  await is("two", "ann 0 1");
  await click("hide");
  await page.waitForSelector("#one", { state: "detached" });
  await click("visit");
  await is("two", "ann 1 2");
  assert.deepEqual(errors, []);
  console.log("hooks: ok");
} finally {
  await browser?.close();
  await vite.close();
  rmSync(root, { recursive: true, force: true });
}
