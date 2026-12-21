import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = new URL("../../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", root));
const { createServer: createViteServer } = await import(require.resolve("vite"));

const requestedPages = [];
const api = createHttpServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "application/json");
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const page = Number(url.searchParams.get("page") ?? "1");
  requestedPages.push(page);
  const payload = page === 1
    ? { page: 1, nextPage: 2, items: [
        { id: "m1", title: "Alpha", kind: "card" },
        { id: "m2", title: "Beta", kind: "card" },
        { id: "m3", title: "Gamma", kind: "card" },
      ] }
    : { page: 2, nextPage: null, items: [
        { id: "m4", title: "Delta", kind: "card" },
        { id: "m5", title: "Epsilon", kind: "card" },
      ] };
  res.end(JSON.stringify(payload));
});
await new Promise(resolve => api.listen(0, "127.0.0.1", resolve));
const apiPort = api.address().port;

process.env.VITE_KILN_SCENARIO = "1";
process.env.KILN_CONFIG = "../basic/scenario.kiln.config.json";
const vite = await createViteServer({ root: fileURLToPath(root), server: { host: "127.0.0.1", port: 0 } });
await vite.listen();

let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));

  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/?api=http://127.0.0.1:${apiPort}`);
  await page.waitForSelector("#catalog-title");
  assert.equal(await page.locator("#catalog-title").textContent(), "Каталог");

  // Switch locale to English
  await page.evaluate(() => window.kilnScenarioSetLocale("en"));
  await page.waitForFunction(() => document.getElementById("catalog-title")?.textContent === "Catalog");

  // Infinite query loads page 1 and triggers page 2
  await page.waitForSelector("#m1");
  await page.waitForFunction(() => Boolean(document.getElementById("m4")));
  assert.ok(requestedPages.includes(1));
  assert.ok(requestedPages.includes(2));

  // Focus m1 -> expands poster & saves route context
  await page.locator("#m1").focus();
  await page.waitForFunction(() => document.getElementById("focus-badge")?.textContent === "m1");

  // Capture Chromium screenshot of Catalog for visual comparison alongside Roborazzi
  const evidenceDir = fileURLToPath(new URL("../../docs/evidence/kiln-08b/", import.meta.url));
  mkdirSync(evidenceDir, { recursive: true });
  await page.screenshot({ path: `${evidenceDir}/chromium-catalog.png` });

  // Navigate to Details
  await page.locator("#m1").click();
  await page.waitForSelector("#details-heading");
  assert.equal(await page.locator("#details-heading").textContent(), "Title m1");
  await page.screenshot({ path: `${evidenceDir}/chromium-details.png` });

  // Back restores Catalog and saved route context
  await page.locator("#details-back").click();
  await page.waitForSelector("#catalog-screen");
  const restored = await page.evaluate(() => window.kilnScenarioRouter.current.context);
  assert.equal(restored.focusKey, "m1");
  assert.equal(restored.scrollAnchor, "m1");

  assert.deepEqual(errors, []);
  console.log("Scenario DOM: Catalog + InfiniteQuery + Translations + Details + Back OK");
} finally {
  await browser?.close();
  await vite.close();
  api.close();
}
