import { readFile, readdir } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { chromium } from "playwright";
import { compileCss, emitCss } from "@plasma-media/kiln-core/style";
import { run } from "./scenario.mjs";
import { verifyFocusPaint } from "./visual.mjs";
import assert from "node:assert/strict";

const scenarios = new URL("../../spec/focus/scenarios/", import.meta.url);
const runtime = new URL("../../targets/web/runtime/src/", import.meta.url);
const urls = new Map();
for (const name of ["back", "context-menu", "focus", "dom-focus", "focus-rows"]) {
  let js = stripTypeScriptTypes(await readFile(new URL(name + ".ts", runtime), "utf8"));
  js = js.replace(/"\.\/([\w-]+)\.ts"/g, (_, dependency) => JSON.stringify(urls.get(dependency)));
  urls.set(name, `data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
}
const subset = (actual, expected) => expected && typeof expected === "object" && !Array.isArray(expected)
  ? Object.fromEntries(Object.entries(expected).map(([key, value]) => [key, subset(actual?.[key], value)]))
  : actual;
const browser = await chromium.launch();
let count = 0;
try {
  for (const file of (await readdir(scenarios)).filter(file => file.endsWith(".json")).sort()) {
    const scenario = JSON.parse(await readFile(new URL(file, scenarios), "utf8"));
    assert.equal(scenario.version, 2, `Unsupported focus schema in ${file}`);
    const page = await browser.newPage({ viewport: { width: 1000, height: 640 } });
    try {
      const trace = await page.evaluate(run, { scenario, domUrl: urls.get("dom-focus"), rowsUrl: urls.get("focus-rows") });
      const expected = [scenario.initial, ...scenario.steps.map(step => step.expect)];
      expected.forEach((state, i) => assert.deepEqual(subset(trace[i], state), state, `${scenario.id} step ${i}`));
      console.log(`${scenario.id}: ${trace.length} states`);
      count++;
    } finally {
      await page.close();
    }
  }
  console.log(`Verified ${count} focus scenarios with Chromium ${browser.version()}`);
  await verifyFocusPaint(browser, urls.get("dom-focus"));
  await verifyLeavingHitTest(browser, urls.get("dom-focus"));
} finally {
  await browser.close();
}

async function verifyLeavingHitTest(browser, domUrl) {
  const { ir, diagnostics } = compileCss([{
    file: "leaving.module.css",
    source: ".overlay { opacity: 1; } .overlay:leaving { opacity: 0; }",
  }]);
  assert.deepEqual(diagnostics, []);
  const overlayClass = ir.modules[0].classes.overlay;
  const page = await browser.newPage({ viewport: { width: 200, height: 120 } });
  try {
    await page.addStyleTag({ content: emitCss(ir) });
    await page.evaluate(async ({ domUrl, overlayClass }) => {
      const { createDomFocus } = await import(domUrl);
      const underId = "home/row/under/button";
      const overlayId = "home/overlay/panel/button";
      const under = document.createElement("button");
      under.style.cssText = "position:absolute;left:20px;top:20px;width:80px;height:40px";
      const overlay = document.createElement("button");
      overlay.style.cssText = "position:absolute;left:10px;top:10px;width:120px;height:80px";
      const cssOverlay = document.createElement("div");
      cssOverlay.className = overlayClass;
      cssOverlay.style.cssText = "position:absolute;left:10px;top:10px;width:120px;height:80px";
      document.body.append(under, overlay, cssOverlay);
      const activated = [];
      const host = createDomFocus(
        document.body,
        {
          row: { route: "home", scope: "page", kind: "shelf", targets: [underId], edges: {} },
          overlay: { route: "home", scope: "page", kind: "shelf", targets: [overlayId], edges: {} },
        },
        [
          { id: underId, zone: "row", rect: [20, 20, 80, 40] },
          { id: overlayId, zone: "overlay", rect: [10, 10, 120, 80] },
        ],
        "home",
        { activate(id) { activated.push(id); } },
      );
      host.register(underId, under);
      host.register(overlayId, overlay);
      window.leavingHitTest = { host, overlayId, cssOverlay, activated };
    }, { domUrl, overlayClass });

    // Non-focusable CSS overlay initially blocks clicks.
    await page.mouse.click(50, 40);
    assert.deepEqual(await page.evaluate(() => window.leavingHitTest.activated), []);

    // Marking the CSS-only overlay as leaving passes hits through to the focusable overlay below it.
    await page.evaluate(() => window.leavingHitTest.cssOverlay.setAttribute("data-kiln-leaving", ""));
    await page.mouse.click(50, 40);
    assert.deepEqual(await page.evaluate(() => window.leavingHitTest.activated), ["home/overlay/panel/button"]);

    // Marking the focusable overlay as leaving via controller passes hits through to the underlying control.
    await page.evaluate(() => {
      const { host, overlayId } = window.leavingHitTest;
      host.controller.updateTarget(overlayId, { leaving: true });
    });
    await page.mouse.click(50, 40);
    assert.deepEqual(await page.evaluate(() => window.leavingHitTest.activated), [
      "home/overlay/panel/button",
      "home/row/under/button",
    ]);
  } finally {
    await page.close();
  }
  console.log("Leaving hit-test: click passes through leaving overlay to underlying control");
}
