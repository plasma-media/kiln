import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", root));
const { createServer } = await import(require.resolve("vite"));
process.env.KILN_CONFIG = "../contracts/kiln.config.json";
process.env.VITE_KILN_CONTRACTS = "1";
const vite = await createServer({ root: fileURLToPath(root), server: { host: "127.0.0.1", port: 0 } });
await vite.listen();
const address = vite.httpServer.address();
const url = `http://127.0.0.1:${address.port}`;
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.setDefaultTimeout(60_000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const click = selector => page.locator(selector).click();
  const text = (selector, value) => page.waitForFunction(([key, expected]) =>
    document.querySelector(key)?.textContent === expected, [selector, value], { timeout: 120_000 });
  const route = async path => {
    await page.waitForFunction(expected => document.querySelector("section")?.dataset.route === expected, path, { timeout: 120_000 });
    return page.locator("section").getAttribute("data-entry");
  };
  await page.goto(url, { timeout: 120_000 });
  const home = await route("/");
  const results = {
    ru: ["A: 1 результат", "A: 2 результата", "A: 5 результатов", "A: 1.5 результата", "A: 0 результатов"],
    en: ["A: 1 result", "A: 2 results", "A: 5 results", "A: 1.5 results", "A: no results"],
    uk: ["A: 1 результат", "A: 2 результати", "A: 5 результатів", "A: 1.5 результату", "A: 0 результатів"],
    kk: ["A: 1 нәтиже", "A: 2 нәтижелер", "A: 5 нәтижелер", "A: 1.5 нәтижелер", "A: 0 нәтижелер"],
  };
  for (const [locale, expected] of Object.entries(results)) {
    await page.locator("#panel").evaluate((node, value) => { node.dataset.locale = value; }, locale);
    await page.locator("#locale").dispatchEvent("click");
    for (const [index, count] of [1, 2, 5, 1.5, 0].entries()) {
      await page.locator("#panel").evaluate((node, value) => { node.dataset.count = value; }, count);
      await page.locator("#count").dispatchEvent("click");
      await text("#message", expected[index]);
    }
    assert.equal(await route("/"), home);
  }
  await page.locator("#query").fill("saved");
  await page.locator("#panel").evaluate(node => { node.scrollTop = 123; });
  await click("#save");
  await click("a");
  const detail = await route("/title/$id");
  assert.notEqual(detail, home);
  assert.match(page.url(), /\/title\/%D1%8F%20%2B%2F%25\?page=2&preview=true$/);
  await click("#arm");
  await page.evaluate(() => history.back());
  await text("#system", "false");
  await text("#modal", "true");
  await page.evaluate(() => history.back());
  await text("#modal", "false");
  await click("#inner");
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => !document.querySelector("#panel").dataset.inner);
  await text("#rail", "false");
  assert.equal(await route("/title/$id"), detail);
  // Both outer (depth=0, rail) and inner (depth=1) were active; now the next Back hits outer.
  await page.evaluate(() => history.back());
  await text("#rail", "true");
  assert.equal(await route("/title/$id"), detail);
  await click("#clear-rail");
  // Re-enter the detail from its same URL as a clean instance.
  const directUrl = page.url();
  const direct = await browser.newPage();
  await direct.goto(directUrl, { timeout: 120_000 });
  await direct.locator('section[data-route="/title/$id"]').waitFor();
  assert.equal(await direct.locator("#query").inputValue(), "");
  assert.equal(await direct.locator("#panel").evaluate(node => node.scrollTop), 0);
  await direct.close();
  // A screen can voluntarily yield Back to history.
  await page.locator("#panel").evaluate(node => { node.dataset.history = "true"; });
  await page.evaluate(() => history.back());
  assert.equal(await route("/"), home);
  assert.equal(await page.locator("#query").inputValue(), "saved");
  assert.equal(await page.locator("#panel").evaluate(node => node.scrollTop), 123);
  assert.equal(await page.evaluate(() => document.activeElement.id), "chosen");
  await page.evaluate(() => history.forward());
  assert.equal(await route("/title/$id"), detail);
  await click("#settings");
  const settings = await route("/settings");
  await page.locator("#panel").evaluate(node => { node.dataset.history = "true"; });
  await page.evaluate(() => history.back());
  assert.equal(await route("/"), home);
  await page.evaluate(() => history.forward());
  assert.equal(await route("/settings"), settings);
  await click("#player");
  await route("/player");
  await page.locator("#panel").evaluate(node => { node.dataset.history = "true"; });
  await click("#back");
  assert.equal(await route("/settings"), settings);
  await page.evaluate(() => new Promise(resolve => {
    let traversals = 0;
    const onPop = () => {
      if (++traversals === 2) {
        window.removeEventListener("popstate", onPop);
        resolve();
      }
    };
    window.addEventListener("popstate", onPop);
    history.forward();
  }));
  assert.equal(await route("/settings"), settings);
  assert.equal(new URL(page.url()).pathname, "/settings");
  await click("#player");
  await route("/player");
  await click("#home");
  assert.notEqual(await route("/"), home);
  await page.locator("#panel").evaluate(node => { node.dataset.history = "true"; });
  await page.evaluate(() => history.back());
  assert.equal(await route("/settings"), settings);
  await click("#search");
  await route("/search");
  await click("#clear-rail");
  await click("#back");
  await text("#rail", "true");
  await route("/search");
  await click("#back");
  await route("/");
  await click("#back");
  await text("#exit", "1");
  await route("/");
  const rootPage = await browser.newPage();
  await rootPage.goto(url, { timeout: 120_000 });
  await rootPage.locator("#back").click();
  await rootPage.locator("#back").click();
  assert.equal(await rootPage.locator("#exit").textContent(), "1");
  await rootPage.close();
  // Browser History API parity: replace:true on a history:false route preserves forward history.
  const transientPage = await browser.newPage();
  await transientPage.goto(url, { timeout: 120_000 });
  const tRoute = async path => {
    await transientPage.waitForFunction(expected => document.querySelector("section")?.dataset.route === expected, path, { timeout: 120_000 });
    return transientPage.locator("section").getAttribute("data-entry");
  };
  const tHome = await tRoute("/");
  await transientPage.locator("#settings-push").click();
  await tRoute("/settings");
  await transientPage.locator("#search").click();
  const tSearch = await tRoute("/search");
  await transientPage.locator("#panel").evaluate(node => { node.dataset.history = "true"; });
  await transientPage.evaluate(() => history.back());
  await tRoute("/settings");
  await transientPage.locator("#player-replace").click();
  await tRoute("/player");
  await transientPage.locator("#panel").evaluate(node => { node.dataset.history = "true"; });
  await transientPage.evaluate(() => history.back());
  assert.equal(await tRoute("/"), tHome);
  await transientPage.evaluate(() => history.forward());
  assert.equal(await tRoute("/search"), tSearch);
  await transientPage.locator("#panel").evaluate(node => { node.dataset.history = "true"; });
  await transientPage.evaluate(() => history.back());
  assert.equal(await tRoute("/"), tHome);
  // Normal navigate from a replaced transient entry also preserves forward history.
  await transientPage.locator("#settings-push").click();
  await tRoute("/settings");
  await transientPage.locator("#search").click();
  const tSearch2 = await tRoute("/search");
  await transientPage.locator("#panel").evaluate(node => { node.dataset.history = "true"; });
  await transientPage.evaluate(() => history.back());
  await tRoute("/settings");
  await transientPage.locator("#player-replace").click();
  await tRoute("/player");
  await transientPage.locator("#home").click();
  await tRoute("/");
  await transientPage.evaluate(() => history.forward());
  assert.equal(await tRoute("/search"), tSearch2);
  await transientPage.close();
  assert.deepEqual(errors, []);
  console.log("Chromium: four plural rules, reactive locale, direct URL, replace, player exclusion, browser history, Back, and entry context");
} finally {
  await browser?.close();
  await vite.close();
}
