import assert from "node:assert/strict";
import { createRequire, SourceMap } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = new URL("../fixtures/web-app/", import.meta.url);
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
  page.setDefaultTimeout(60_000);
  const errors = [];
  const strictWarnings = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => {
    const text = msg.text();
    if (text.includes("STRICT_READ_UNTRACKED")) strictWarnings.push(text);
  });
  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}`, { timeout: 120_000 });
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
  // Verify kiln-activate event activates compiled Button (kills M-D2).
  const beforeActivate = (await entries()).length;
  await page.evaluate(() => document.getElementById("advance").dispatchEvent(new Event("kiln-activate")));
  await page.waitForFunction(n => window.kilnUiEntries.length > n, beforeActivate);
  await page.evaluate(() => window.kilnUiFocusDispose());

  // F6 runtime duplicate keys in For and VirtualList render fallback and log K201 (kills M-D1).
  await page.reload();
  await trace("initial", 1);
  const dupResult = await page.evaluate(async () => {
    window.kilnUiDispose();
    document.getElementById("app").innerHTML = "";
    const res = await window.kilnUiMountDuplicates();
    return {
      errors: res.errors,
      forFb: document.getElementById("for-dup-fb")?.textContent ?? null,
      vlistFb: document.getElementById("vlist-dup-fb")?.textContent ?? null,
    };
  });
  assert.equal(dupResult.forFb, "for-fallback");
  assert.equal(dupResult.vlistFb, "vlist-fallback");
  assert.ok(dupResult.errors.some(e => e.includes("K201")));

  // Loading keepPrevious and Errored reset in DOM.
  await page.reload();
  await trace("initial", 1);
  await page.evaluate(async () => {
    window.kilnUiDispose();
    document.getElementById("app").innerHTML = "";
    await window.kilnUiMountBoundaries();
  });
  assert.equal(await page.locator("#dom-loading-fb").count(), 1);
  await page.evaluate(() => window.kilnBoundarySetLoading(false));
  assert.equal(await page.locator("#dom-loaded-body").count(), 1);
  await page.evaluate(() => window.kilnBoundarySetLoading(true));
  assert.equal(await page.locator("#dom-loaded-body").count(), 1, "Loading keepPrevious retains previous DOM");
  await page.evaluate(() => { window.kilnBoundarySetLoading(false); window.kilnBoundarySetErr("boom"); });
  assert.equal(await page.locator("#dom-err-reset").count(), 1);
  await page.locator("#dom-err-reset").click();
  assert.equal(await page.locator("#dom-loaded-body").count(), 1);
  assert.equal(await page.evaluate(() => window.kilnBoundaryResets()), 1);

  // Input onSubmit on Enter (kills M-D3).
  await page.reload();
  await trace("initial", 1);
  await page.evaluate(async () => {
    window.kilnUiDispose();
    document.getElementById("app").innerHTML = "";
    await window.kilnUiMountInput();
  });
  await page.locator("#dom-input").focus();
  await page.keyboard.press("Enter");
  assert.deepEqual(await page.evaluate(() => window.kilnInputSubmitted), ["hello"]);

  await page.reload();
  await trace("initial", 1);
  await activate("#async");
  await page.waitForFunction(() => window.kilnUiEntries.some(([event]) => event === "started"));
  await page.evaluate(() => window.kilnUiDispose());
  await page.waitForFunction(() => window.kilnUiEntries.some(([event]) => event === "finished"));
  assert.deepEqual((await entries()).map(([name]) => name).filter(
    name => ["started", "finished", "completed"].includes(name)), ["started", "finished"]);
  const compiled = await vite.transformRequest("/build/kiln/dom/dom/ui/screens/Home.tsx");
  assert.ok(compiled?.map?.sourcesContent?.some(source => source?.includes("/* Ё😀 */ return <div")));
  const map = new SourceMap({ ...compiled.map, sourceRoot: "" });
  const authored = compiled.map.sourcesContent.find(source => source?.includes("/* Ё😀 */ return <div"));
  const sourceLines = authored.split("\n");
  const sourceRow = sourceLines.findIndex(line => line.includes("Ё😀"));
  const sourceColumns = new Set([...sourceLines[sourceRow].matchAll(/props\.label/g)].map(match => match.index));
  const matches = compiled.code.split("\n").flatMap((line, row) => [...line.matchAll(/props\.label/g)].map(match =>
    map.findEntry(row, match.index)));
  assert.ok(matches.some(position => position.originalSource?.endsWith("Home.tsx") &&
    !position.originalSource.includes("screens/screens/") &&
    position.originalLine === sourceRow && sourceColumns.has(position.originalColumn)));
  // Migrated KILN-08b-R1 DOM review probes (R1, R2 nested row Back, R3, R5b, R6, R7).
  await page.reload();
  await trace("initial", 1);
  const probes = await page.evaluate(async () => {
    window.kilnUiDispose();
    return await window.kilnUiRunReviewProbes();
  });
  assert.deepEqual(probes.loading, { cleaned: 0, sameNode: true, focused: true });
  assert.equal(probes.loadingCleanedAfterDispose, 1);
  assert.equal(probes.errored, "boom");
  assert.equal(probes.virtualWidth, 100);
  assert.equal(probes.layout.width, 200);
  assert.equal(probes.layout.scrollWidth, 2000);
  assert.deepEqual(probes.layout.keys, ["0", "1"]);
  assert.equal(probes.requestedScroll, 900);
  assert.deepEqual(probes.retained, { sameNode: true, scroll: 900, offset: 0 });
  assert.deepEqual(probes.r7Prepend, { scrollLeft: 1900, scrollWidth: 2100 });
  assert.deepEqual(probes.n2, {
    disabledResult: null,
    activeAfterDisabled: "n2-btn-0",
    enabledResult: "2",
    activeAfterEnabled: "n2-btn-2",
  });
  assert.equal(probes.nestedActiveAfterRealBack, "r2-c4");
  assert.ok(probes.nestedDisabledFallbackActive.startsWith("r2-") && probes.nestedDisabledFallbackActive !== "r2-c4",
    `Expected fallback neighbor in r2, got ${probes.nestedDisabledFallbackActive}`);
  assert.equal(probes.nestedDisabledResult.rowRestored, true);
  assert.equal(probes.nestedDisabledResult.itemRestored, false);
  assert.ok(probes.nestedDisabledResult.focusedKey !== null && probes.nestedDisabledResult.focusedKey !== "c4");
  assert.deepEqual(probes.query, { requests: ["ru", "en"], aborted: ["ru", "en"] });

  assert.deepEqual(strictWarnings, [], `Unexpected STRICT_READ_UNTRACKED: ${strictWarnings.join("; ")}`);
  assert.deepEqual(errors, []);
  console.log("UI trace: DOM equals shared fixture");
} finally {
  await browser?.close();
  await vite.close();
}
