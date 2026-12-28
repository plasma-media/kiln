// KILN-75 in Chromium through Vite: `useSearch()` of the pages of `conformance/search-project`.
// Robolectric runs the same project in CompiledSearchTest.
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

const root = fileURLToPath(new URL(".search-generated/", app));
const project = fileURLToPath(new URL("search-project/", import.meta.url));
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<style>#app { height: 100% } button { width: 20px; height: 20px }</style><div id="app"></div><script type="module" src="/main.tsx"></script>`);
// `?mode=shell` renders a component beside the outlet; `?mode=bare` renders a screen without a router.
writeFileSync(join(root, "main.tsx"), `import { render } from "@solidjs/web";
import { createRouter, RouteOutlet, screens } from "virtual:kiln/screens";
import { lines } from "./kiln-web/dom/logic/state/searchLog.mjs";

(window as any).lines = lines;
const mode = new URL(location.href).searchParams.get("mode");
const Shell = screens["screens/SearchBadge.tsx#SearchBadge"] as any;
const Bare = screens["screens/SearchItems.tsx#SearchItems"] as any;
render(() => {
  if (mode === "bare") return <Bare />;
  const router = createRouter();
  (window as any).router = router;
  return <><RouteOutlet router={router} />{mode === "shell" ? <div id="shell"><Shell tag="shell" /></div> : null}</>;
}, document.getElementById("app")!);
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
  const base = () => `http://127.0.0.1:${vite.httpServer.address().port}`;
  const open = async (url, ready = "#from") => {
    errors.length = 0;
    await page.goto(base() + url, { timeout: 120_000 });
    await page.waitForSelector(ready, { state: "attached" });
  };
  const is = async (id, expected) => {
    await page.waitForFunction(([id, expected]) => document.getElementById(id)?.textContent === expected, [id, expected], { timeout: 30_000 })
      .catch(async () => assert.fail(`#${id}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(
        await page.evaluate(id => document.getElementById(id)?.textContent, id))}; ${errors.join("; ")}`));
  };
  const all = async expected => { for (const [id, value] of Object.entries(expected)) await is(id, value); };
  const click = id => page.evaluate(id => document.getElementById(id).click(), id);
  const lines = () => page.evaluate(() => window.lines.splice(0));
  const back = () => page.goBack();

  await open("/");
  await all({ from: "none", page: "absent", inline: "none", flag: "absent", odd: "-|-|-|-", hook: "none", memo: "?/absent",
    passed: "absent", shown: "none", slot: "-", "badge-one": "-" });
  await lines();
  await click("go");
  await all({ from: "home", id: "2", flag: "no", "badge-items": "home", query: "loaded" });
  assert.deepEqual(await lines(), [], "the page which is left does not see the search of the next one");
  await click("next");
  await all({ from: "-", id: "1.5", flag: "yes", "badge-items": "-" });
  await back();
  await all({ from: "home", id: "2", flag: "no" });
  await back();
  await all({ from: "none", page: "absent" });
  await page.goForward();
  await all({ from: "home", id: "2" });

  const given = "/?from=%D1%8F+x%26&page=2&flag=false&a-b=1&class=c&object=o&__proto__=p&extra=1";
  await open(given);
  await all({ from: "я x&", page: "2", flag: "no", odd: "1|c|o|p", hook: "я x&", memo: "я x&/2", passed: "[я x&]",
    shown: "4:я x&", slot: "я x&", "badge-one": "я x&" });
  await page.reload();
  await all({ from: "я x&", page: "2" });
  await lines();
  await click("read");
  assert.deepEqual(await lines(), ["click я x&"]);
  await click("open");
  await is("in-dialog", "я x&");
  await click("open");

  await click("same");
  await all({ from: "again", page: "0", inline: "0", flag: "absent", odd: "-|-|-|-", hook: "again", memo: "again/0", slot: "again", shown: "5:again" });
  await click("push");
  await all({ from: "", page: "0", flag: "no", hook: "", passed: "[]", shown: "", "badge-one": "" });
  await back();
  await all({ from: "again", page: "0", flag: "absent" });

  await open("/?from=&page=-0&flag=true");
  await all({ from: "", page: "0", flag: "yes", passed: "[]" });
  await open("/?page=1.5");
  await is("page", "1.5");
  for (const bad of ["/?page=abc", "/?from=a&from=b", "/items?from=x&id=1", "/items?id=1&flag=yes"]) {
    errors.length = 0;
    await page.goto(base() + bad, { timeout: 120_000 });
    await page.waitForFunction(() => document.getElementById("app") !== null);
    await assert.doesNotReject(async () => { for (let i = 0; i < 50 && !errors.length; i++) await page.waitForTimeout(100); });
    assert.match(errors.join(), /URL does not match a Kiln route/, bad);
  }

  // The page which is left keeps its own parameters, of the path and of the search.
  await open("/card/zero?from=start", "#key");
  await lines();
  await click("other");
  await all({ key: "two", from: "second" });
  assert.deepEqual(await lines(), ["card two second"]);
  await click("swap");
  await all({ key: "three", from: "-" });
  assert.deepEqual(await lines(), ["card three -"]);
  await back();
  await all({ key: "zero", from: "start" });
  assert.deepEqual(await lines(), ["card zero start"]);
  // What a page which is left reads later is still its own.
  await click("leave");
  await all({ key: "late", from: "later" });
  await page.waitForFunction(() => window.lines.some(line => line.startsWith("left ")));
  assert.deepEqual((await lines()).filter(line => line.startsWith("left ")), ["left zero start"]);
  await click("home");
  await all({ from: "none" });
  assert.deepEqual((await lines()).filter(line => line.startsWith("card")), []);

  await open("/?from=a&mode=shell");
  await is("badge-shell", "a");
  await click("push");
  await is("badge-shell", "");
  await click("go");
  await is("badge-shell", "home");

  await open("/?mode=bare", "#id");
  await all({ from: "-", id: "0", flag: "no", "badge-items": "-" });
  assert.deepEqual(errors, []);
  console.log("search: Chromium ok");
} finally {
  await browser?.close();
  await vite.close();
  rmSync(root, { recursive: true, force: true });
}
