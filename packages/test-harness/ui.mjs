import assert from "node:assert/strict";
import { createRequire, SourceMap } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = new URL("../../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", root));
const { createServer } = await import(require.resolve("vite"));
const expected = JSON.parse(readFileSync(new URL("ui-trace.json", import.meta.url), "utf8"));
process.env.VITE_KILN_UI = "1";
const vite = await createServer({ root: fileURLToPath(root), server: { host: "127.0.0.1", port: 0 } });
await vite.listen();
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}`);
  const entries = () => page.evaluate(() => window.kilnUiEntries);
  const trace = async (name, length) => {
    await page.waitForFunction(count => window.kilnUiEntries?.length >= count, length);
    const actual = await entries();
    assert.deepEqual(actual, expected[name]);
  };
  const activate = id => page.locator(id).dispatchEvent("click");
  await trace("initial", 1);
  const oldRow = await page.locator('[id="9"]').elementHandle();
  await activate("#noise");
  await trace("initial", 1);
  await activate("#advance");
  await trace("queued", 3);
  await activate("#effect");
  await trace("applied", 5);
  await activate("#branch");
  await activate("#branch");
  await trace("keyChanged", 6);
  await activate("#close");
  await trace("branchClosed", 7);
  assert.equal(await oldRow.evaluate(node => node === document.getElementById("9")), true);
  assert.equal(await page.locator('[id="0"]').count(), 0);
  await page.evaluate(() => window.kilnUiDispose());
  await trace("disposed", 9);
  await page.evaluate(() => { window.kilnUiHome(); });
  const golden = JSON.parse(readFileSync(new URL("chromium.golden.json", import.meta.url), "utf8"));
  const [, , expectedWidth, expectedHeight] = golden.cases["plasma-tv-poster-expanded"].rects.two;
  const { width, height } = await page.locator("#poster").boundingBox();
  assert.ok(Math.abs(width - expectedWidth) <= 1 && Math.abs(height - expectedHeight) <= 1);
  await page.reload();
  await trace("initial", 1);
  await activate('[id="9"]');
  await activate("#advance");
  await activate('[id="9"]');
  assert.deepEqual((await entries()).filter(([name]) => name === "row"), [["row", 1], ["row", 2]]);
  await page.reload();
  await trace("initial", 1);
  await page.evaluate(() => window.kilnUiFocus());
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => document.activeElement?.id === "noise");
  assert.deepEqual((await entries()).slice(1), expected.focus);
  await page.evaluate(() => window.kilnUiFocusDispose());
  await page.reload();
  await trace("initial", 1);
  await activate("#async");
  await page.waitForFunction(() => window.kilnUiEntries.some(([event]) => event === "started"));
  await page.evaluate(() => window.kilnUiDispose());
  await page.waitForFunction(() => window.kilnUiEntries.some(([event]) => event === "finished"));
  assert.deepEqual((await entries()).map(([name]) => name).filter(
    name => ["started", "finished", "completed"].includes(name)), ["started", "finished"]);
  const compiled = await vite.transformRequest("/build/kiln/dom/dom/ui/screens/Home.tsx");
  assert.ok(compiled?.map?.sourcesContent?.some(source => source?.includes("/* Ё😀 */ return <Box")));
  const map = new SourceMap({ ...compiled.map, sourceRoot: "" });
  const authored = compiled.map.sourcesContent.find(source => source?.includes("/* Ё😀 */ return <Box"));
  const sourceLines = authored.split("\n");
  const sourceRow = sourceLines.findIndex(line => line.includes("Ё😀"));
  const sourceColumns = new Set([...sourceLines[sourceRow].matchAll(/props\.label/g)].map(match => match.index));
  const matches = compiled.code.split("\n").flatMap((line, row) => [...line.matchAll(/props\.label/g)].map(match =>
    map.findEntry(row, match.index)));
  assert.ok(matches.some(position => position.originalSource?.endsWith("screens/Home.tsx") &&
    position.originalLine === sourceRow && sourceColumns.has(position.originalColumn)));
  assert.deepEqual(errors, []);
  console.log("UI trace: DOM equals shared fixture");
} finally {
  await browser?.close();
  await vite.close();
}
