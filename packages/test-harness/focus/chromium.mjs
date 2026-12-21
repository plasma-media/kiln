import { readFile, readdir } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { chromium } from "playwright";
import { run } from "./scenario.mjs";
import { verifyFocusPaint } from "./visual.mjs";
import assert from "node:assert/strict";

const scenarios = new URL("../../../spec/focus/scenarios/", import.meta.url);
const runtime = new URL("../../runtime-web/src/", import.meta.url);
const urls = new Map();
for (const name of ["focus", "dom-focus", "focus-rows"]) {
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
} finally {
  await browser.close();
}
