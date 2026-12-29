import { capture } from "./screenshot.mjs";
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = new URL("../fixtures/web-app/", import.meta.url);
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

/**
 * A cold Vite server bundles the dependencies and compiles the whole module graph, Kiln included,
 * on the first request; on a busy machine that takes far longer than any step of the scenario. Only
 * the first load of a page gets this budget, the steps after it keep the short timeout.
 */
const coldStartMs = 120_000;
async function open(page, url, ready) {
  await page.goto(url, { timeout: coldStartMs });
  await page.waitForSelector(ready, { timeout: coldStartMs });
}

const evidenceDir = fileURLToPath(new URL("../docs/evidence/kiln-08b/", import.meta.url));
mkdirSync(evidenceDir, { recursive: true });
const scenarioRects = {};

process.env.VITE_KILN_SCENARIO = "1";
process.env.KILN_CONFIG = "../basic/scenario.kiln.config.json";
const vite = await createViteServer({ root: fileURLToPath(root), server: { host: "127.0.0.1", port: 0, hmr: false } });
await vite.listen();

let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.setDefaultTimeout(60_000);
  const errors = [];
  const strictWarnings = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => {
    const text = msg.text();
    if (text.includes("STRICT_READ_UNTRACKED")) strictWarnings.push(text);
  });

  await open(page, `http://127.0.0.1:${vite.httpServer.address().port}/?api=http://127.0.0.1:${apiPort}`, "#catalog-title");
  await page.evaluate(() => document.fonts.ready);
  const loadedFonts = await page.evaluate(() => [...document.fonts].filter(f => f.status === "loaded").map(f => `${f.family}:${f.weight}`));
  assert.ok(loadedFonts.some(f => f.includes("Inter") && f.endsWith(":400")), `Inter 400 not loaded: ${loadedFonts}`);
  assert.ok(loadedFonts.some(f => f.includes("Inter") && f.endsWith(":700")), `Inter 700 not loaded: ${loadedFonts}`);
  assert.equal(await page.locator("#catalog-title").textContent(), "Каталог");

  // Switch locale to English
  await page.evaluate(() => window.kilnScenarioSetLocale("en"));
  await page.waitForFunction(() => document.getElementById("catalog-title")?.textContent === "Catalog");

  // Infinite query loads page 1 and triggers page 2
  await page.waitForSelector("#m1");
  await page.waitForFunction(() => Boolean(document.getElementById("m4")));
  assert.ok(requestedPages.includes(1));
  assert.ok(requestedPages.includes(2));

  // Focus m1 -> expands poster (200ms transition) & saves route context
  await page.locator("#m1").focus();
  await page.waitForFunction(() => document.getElementById("focus-badge")?.textContent === "m1");
  await page.waitForFunction(() => {
    const rect = document.getElementById("card-m1")?.getBoundingClientRect();
    return rect && Math.abs(rect.width - 299) <= 1;
  });
  await page.waitForTimeout(100);

  // Record DOM rects and capture Chromium screenshot of Catalog (with focus + expanded poster)
  scenarioRects.catalog = await page.evaluate(() => {
    const ids = [
      "catalog-screen", "catalog-title", "focus-badge", "catalog-row",
      "card-m1", "m1", "card-m2", "m2", "card-m3", "m3", "card-m4", "m4", "card-m5", "m5",
    ];
    const out = {};
    for (const id of ids) {
      const el = document.getElementById(id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      out[id] = [r.x, r.y, r.width, r.height];
    }
    return out;
  });
  await capture(page, { path: `${evidenceDir}/chromium-catalog.png` });

  // Navigate to Details
  await page.locator("#m1").click();
  await page.waitForSelector("#details-heading");
  assert.equal(await page.locator("#details-heading").textContent(), "Title m1");
  await page.waitForTimeout(50);
  scenarioRects.details = await page.evaluate(() => {
    const ids = ["details-screen", "details-heading", "details-back"];
    const out = {};
    for (const id of ids) {
      const el = document.getElementById(id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      out[id] = [r.x, r.y, r.width, r.height];
    }
    return out;
  });
  await capture(page, { path: `${evidenceDir}/chromium-details.png` });

  // Back restores Catalog, saved route context, AND physical DOM focus (R2)
  await page.locator("#details-back").click();
  await page.waitForSelector("#catalog-screen");
  await page.waitForSelector("#m1");
  await page.waitForFunction(() => document.activeElement?.id === "m1");
  const restored = await page.evaluate(() => ({
    active: document.activeElement?.id ?? "",
    badge: document.getElementById("focus-badge")?.textContent ?? "",
    context: window.kilnScenarioRouter.current.context,
  }));
  assert.equal(restored.context.focusKey, "m1");
  assert.equal(restored.context.scrollAnchor, "m1");
  assert.equal(restored.badge, "m1");
  assert.equal(restored.active, "m1");

  // Verify in-flight page-2 fetch is aborted when navigating away (R6 / D4)
  const cancelPage = await browser.newPage({ viewport: { width: 960, height: 540 } });
  cancelPage.setDefaultTimeout(60_000);
  cancelPage.on("pageerror", error => errors.push(error.message));
  cancelPage.on("console", msg => {
    const text = msg.text();
    if (text.includes("STRICT_READ_UNTRACKED")) strictWarnings.push(text);
  });
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  const reviewApi = `${origin}/cancel-api`;
  await cancelPage.addInitScript(() => {
    const origFetch = window.fetch.bind(window);
    window.__kilnFetchSignals = [];
    window.fetch = (input, init) => {
      if (String(input).includes("/cancel-api/catalog")) {
        window.__kilnFetchSignals.push({
          page: new URL(input).searchParams.get("page"),
          signal: init?.signal ?? null,
        });
      }
      return origFetch(input, init);
    };
  });
  const pageTwoGate = Promise.withResolvers();
  await cancelPage.route(`${reviewApi}/catalog?*`, async route => {
    const first = new URL(route.request().url()).searchParams.get("page") === "1";
    if (!first) await pageTwoGate.promise;
    const names = first ? ["Alpha", "Beta", "Gamma"] : ["Delta", "Epsilon"];
    await route.fulfill({ json: {
      page: first ? 1 : 2,
      nextPage: first ? 2 : null,
      items: names.map((title, index) => ({ id: `m${index + (first ? 1 : 4)}`, title, kind: "card" })),
    } });
  });
  try {
    await open(cancelPage, `${origin}/?api=${reviewApi}`, "#catalog-title");
    await cancelPage.waitForFunction(() => window.__kilnFetchSignals.some(r => r.page === "2"));
    await cancelPage.locator("#m1").focus();
    await cancelPage.locator("#m1").click();
    await cancelPage.locator("#details-heading").waitFor();
    const pendingSignal = await cancelPage.evaluate(() => {
      const entry = window.__kilnFetchSignals.find(r => r.page === "2");
      return entry?.signal ? { aborted: entry.signal.aborted } : null;
    });
    assert.deepEqual(pendingSignal, { aborted: true });
  } finally {
    pageTwoGate.resolve();
    await cancelPage.close();
  }

  await page.close();
  await vite.close();

  // Capture Home expanded poster in Chromium for 3rd visual parity pair
  delete process.env.VITE_KILN_SCENARIO;
  process.env.KILN_CONFIG = "../basic/kiln.config.json";
  const homeVite = await createViteServer({ root: fileURLToPath(root), server: { host: "127.0.0.1", port: 0, hmr: false } });
  await homeVite.listen();
  try {
    const homePage = await browser.newPage({ viewport: { width: 960, height: 540 } });
    homePage.setDefaultTimeout(60_000);
    homePage.on("pageerror", error => errors.push(error.message));
    homePage.on("console", msg => {
      const text = msg.text();
      if (text.includes("STRICT_READ_UNTRACKED")) strictWarnings.push(text);
    });
    await open(homePage, `http://127.0.0.1:${homeVite.httpServer.address().port}/`, "#poster");
    await homePage.evaluate(() => document.fonts.ready);
    await homePage.waitForFunction(() => {
      const rect = document.getElementById("poster")?.getBoundingClientRect();
      return rect && Math.abs(rect.width - 299) <= 1;
    });
    await homePage.waitForTimeout(50);
    scenarioRects.home = await homePage.evaluate(() => {
      const el = document.getElementById("poster");
      if (!el) return {};
      const r = el.getBoundingClientRect();
      return { poster: [r.x, r.y, r.width, r.height] };
    });
    await capture(homePage, { path: `${evidenceDir}/chromium-home.png` });
    await homePage.close();
  } finally {
    await homeVite.close();
  }

  writeFileSync(`${evidenceDir}/chromium-scenario-rects.json`, JSON.stringify(scenarioRects, null, 2) + "\n");

  assert.deepEqual(strictWarnings, [], `Unexpected Solid STRICT_READ_UNTRACKED warnings: ${strictWarnings.join("; ")}`);
  assert.deepEqual(errors, []);
  console.log("Scenario DOM: Catalog + InfiniteQuery + Translations + Details + Back Focus + Cancel + Home + 0 STRICT_READ_UNTRACKED OK");
} finally {
  await browser?.close();
  api.close();
}
