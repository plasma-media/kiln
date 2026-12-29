// KILN-86 in Chromium through Vite: keyed by function name in For and VirtualList.
// Robolectric runs the exact same project in CompiledKiln86Test.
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

const root = fileURLToPath(new URL(".kiln86-generated/", app));
const project = fileURLToPath(new URL("kiln86-project/", import.meta.url));
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<style>#app { height: 100% }</style><div id="app"></div><script type="module" src="/main.tsx"></script>`);
writeFileSync(join(root, "main.tsx"), `import { render } from "@solidjs/web";
import { screens } from "virtual:kiln/screens";

const Main = screens["screens/Kiln86Main.tsx#Kiln86Main"] as any;
render(() => <Main />, document.getElementById("app")!);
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
  const page = await browser.newPage({ viewport: { width: 960, height: 800 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/`, { timeout: 120_000 });
  await page.waitForSelector("#row-a", { state: "attached" });

  const is = async (id, expected) => {
    await page.waitForFunction(([id, expected]) => document.getElementById(id)?.textContent === expected, [id, expected], { timeout: 15_000 })
      .catch(async () => assert.fail(`#${id}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(
        await page.evaluate(id => document.getElementById(id)?.textContent, id))}; ${errors.join("; ")}`));
  };
  const click = id => page.evaluate(id => document.getElementById(id).click(), id);
  const focus = id => page.evaluate(id => document.getElementById(id).focus(), id);
  const activeId = () => page.evaluate(() => document.activeElement?.id ?? null);

  // Verify all initial keyed forms rendered properly
  for (const [id, text] of [
    ["row-a", "A:0@0"], ["row-b", "B:0@1"],
    ["lrow-a", "A:0@0"], ["lrow-b", "B:0@1"],
    ["vrow-a", "A:0@0"], ["vrow-b", "B:0@1"],
    ["mod-arrow-a", "A@0"], ["mod-num-10", "A@0"], ["loc-arrow-a", "A@0"],
    ["imp-fn-a", "A@0"], ["imp-arrow-a", "A@0"],
    ["re-fn-a", "A@0"], ["re-alias-a", "A@0"], ["re-arrow-a", "A@0"],
    ["re-opt-a", "A@0"], ["re-opt-idx-a", "A@0"],
    ["untyped-a", "A@0"], ["zero-arg", "Single@0"],
    ["prop-for-a", "A@0"], ["prop-vl-a", "A@0"],
    ["vl-lfn-a", "A@0"], ["vl-larrow-a", "A@0"], ["vl-opt-a", "A@0"], ["vl-num-10", "A@0"], ["vl-untyped-a", "A@0"],
    ["mode-true", "Single@0"], ["mode-bare", "Single@0"], ["mode-omit", "Single@0"], ["mode-const-true", "Single@0"],
    ["mode-false", "Single@0"], ["mode-const-false", "Single@0"],
    ["nested-g1-x", "X@0"], ["nested-g1-y", "Y@1"],
    ["fb-for", "empty-for"],
    ["in-show", "Single"], ["in-slot", "Single"],
  ]) await is(id, text);

  // Increment per-row signals and focus row-a
  await click("row-a");
  await click("row-a");
  await click("row-b");
  await click("lrow-a");
  await click("vrow-a");
  await is("row-a", "A:2@0");
  await is("row-b", "B:1@1");
  await is("lrow-a", "A:1@0");
  await is("vrow-a", "A:1@0");

  await focus("row-a");
  assert.equal(await activeId(), "row-a");

  // Reorder [b, a]: row signals and focus preserved, indices updated
  await click("act-reorder");
  await is("row-b", "B:1@0");
  await is("row-a", "A:2@1");
  await is("lrow-a", "A:1@1");
  await is("vrow-a", "A:1@1");
  assert.equal(await activeId(), "row-a", "focus stays on row-a after reorder");

  // Prepend [c, b, a]: row signals and focus preserved, indices updated
  await click("act-prepend");
  await is("row-c", "C:0@0");
  await is("row-b", "B:1@1");
  await is("row-a", "A:2@2");
  await is("lrow-a", "A:1@2");
  await is("vrow-a", "A:1@2");
  assert.equal(await activeId(), "row-a", "focus stays on row-a after prepend");

  // Replace item with same key ("a"): title updates to A2, signal & focus preserved
  await click("act-replace");
  await is("row-a", "A2:2@2");
  await is("lrow-a", "A2:1@2");
  await is("vrow-a", "A2:1@2");
  await is("prop-for-a", "A2@2");
  await is("prop-vl-a", "A2@2");
  assert.equal(await activeId(), "row-a", "focus stays on row-a after same-key replace");

  // Duplicate key shows fallback
  await click("act-dup");
  await is("fb-for", "empty-for");

  // Toggle Show off and back on
  await click("act-toggle-show");
  await page.waitForFunction(() => document.getElementById("in-show") === null, null, { timeout: 10_000 });
  await click("act-toggle-show");
  await is("in-show", "Single");

  assert.deepEqual(errors, [], `unexpected page errors: ${errors.join("; ")}`);
  console.log("kiln86 chromium: PASS");
} finally {
  await browser?.close();
  await vite.close();
  rmSync(root, { recursive: true, force: true });
}
