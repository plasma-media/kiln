// PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright node conformance/review-kiln-08b-r1.scenario.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", root));
const { createServer } = await import(require.resolve("vite"));
process.env.VITE_KILN_SCENARIO = "1";
process.env.KILN_CONFIG = "../basic/scenario.kiln.config.json";
const vite = await createServer({
  root: fileURLToPath(root),
  server: { host: "127.0.0.1", port: 0, hmr: false },
});
await vite.listen();

let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  const api = `${origin}/review-api`;
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    window.reviewFetchSignals = [];
    window.fetch = (input, init) => {
      if (String(input).includes("/review-api/catalog")) {
        window.reviewFetchSignals.push({
          page: new URL(input).searchParams.get("page"),
          signal: init?.signal ?? null,
        });
      }
      return fetch(input, init);
    };
  });
  const pageTwo = Promise.withResolvers();
  await page.route(`${api}/catalog?*`, async route => {
    const first = new URL(route.request().url()).searchParams.get("page") === "1";
    if (!first) await pageTwo.promise;
    const names = first ? ["Alpha", "Beta", "Gamma"] : ["Delta", "Epsilon"];
    await route.fulfill({ json: {
      page: first ? 1 : 2,
      nextPage: first ? 2 : null,
      items: names.map((title, index) => ({ id: `m${index + (first ? 1 : 4)}`, title, kind: "card" })),
    } });
  });
  try {
    await page.goto(`${origin}/?api=${api}`, { timeout: 120_000 });
    await page.waitForFunction(() => window.reviewFetchSignals.some(request => request.page === "2"));
    await page.locator("#m1").focus();
    await page.locator("#m1").click();
    await page.locator("#details-heading").waitFor();
    const pendingSignal = await page.evaluate(() => {
      const { signal } = window.reviewFetchSignals.find(request => request.page === "2");
      return signal ? { aborted: signal.aborted } : null;
    });
    pageTwo.resolve();
    await page.locator("#details-back").click();
    await page.locator("#m1").waitFor();
    const restored = await page.evaluate(() => ({
      active: document.activeElement.id,
      badge: document.getElementById("focus-badge").textContent,
      context: window.kilnScenarioRouter.current.context,
    }));
    console.log(JSON.stringify({ pendingSignal, restored }, null, 2));
    // Observed defects. Reverse these assertions when cancellation and Back are fixed.
    assert.equal(pendingSignal, null);
    assert.equal(restored.context.focusKey, "m1");
    assert.equal(restored.context.scrollAnchor, "m1");
    assert.equal(restored.badge, "m1");
    assert.equal(restored.active, "");
  } finally {
    pageTwo.resolve();
  }
} finally {
  await browser?.close();
  await vite.close();
}
