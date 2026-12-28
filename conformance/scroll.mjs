// KILN-20 in Chromium: the table of scroll.cases.json on the screens which Compose compiles too
// (CompiledScrollTest), through the real vite plugin and web runtime.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";
import { aligns, writeScrollScreens } from "./scripts/scroll-screens.mjs";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = async name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const solid = (await load("@solidjs/vite-plugin")).default;

const root = fileURLToPath(new URL(".scroll-generated/", app));
// The Kiln project resolves `@plasma-media/kiln` from here, the page resolves Solid from the web app.
const project = fileURLToPath(new URL(".scroll-generated/", import.meta.url));
for (const directory of [root, project]) rmSync(directory, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
writeScrollScreens(project);
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<style>body { margin: 0; height: 3000px }</style><style>#app { height: 100% }</style><div id="app"></div><script type="module" src="/main.tsx"></script>`);
writeFileSync(join(root, "main.tsx"), `import { render } from "@solidjs/web";
import { getDomVirtualList } from "@plasma-media/kiln-runtime-web";
import { screens } from "virtual:kiln/screens";
let dispose = () => {};
(window as any).show = (name: string, props: object) => {
  dispose();
  const app = document.getElementById("app")!;
  app.innerHTML = "";
  const Screen = screens["screens/" + name + ".tsx#" + name] as any;
  dispose = render(() => <Screen {...props} />, app);
};
(window as any).list = getDomVirtualList;
`);

const table = JSON.parse(readFileSync(new URL("scroll.cases.json", import.meta.url), "utf8"));
const { viewport, count, itemSize, longSize } = table;
const items = Array.from({ length: count }, (_, i) => "i" + i);
const rows = items.map((_, i) => "r" + i);
const cases = table.cases.map(row => Object.fromEntries(table.columns.map((column, i) => [column, row[i]])));
const sizeOf = (item, i) => item.long && i === item.index ? longSize : itemSize;
const startOf = item => Array.from({ length: item.index }, (_, i) => sizeOf(item, i)).reduce((a, b) => a + b, 0);
const capitalized = value => value[0].toUpperCase() + value.slice(1);

const vite = await createServer({
  root, configFile: false, logLevel: "error",
  plugins: [kiln({ config: join(project, "kiln.config.json") }), solid()],
  server: { host: "127.0.0.1", port: 0, fs: { allow: [searchForWorkspaceRoot(root)] } },
});
let browser;
const failures = [];
let checked = 0;
const check = (name, expected, actual) => {
  checked++;
  if (!(Math.abs(actual - expected) <= 1)) failures.push(`${name}: expected ${expected}, was ${actual}`);
};
try {
  await vite.listen();
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}`, { timeout: 120_000 });
  // The first load may find new dependencies and reload the page once.
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(2000);
  await page.waitForFunction(() => window.show);
  const frames = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  const show = async (name, props) => {
    await page.evaluate(([name, props]) => { window.scrollTo(0, 0); window.show(name, props); }, [name, props]);
    await page.waitForSelector("button");
    await frames();
  };
  // Focus as the keys give it: the modality is the keyboard.
  const focus = async id => {
    await page.keyboard.press("Shift");
    await page.evaluate(id => document.getElementById(id).focus({ preventScroll: true }), id);
    await frames();
  };
  const place = (id, box = "c") => page.evaluate(([id, box]) => {
    const a = document.getElementById(id).getBoundingClientRect();
    const b = document.getElementById(box).getBoundingClientRect();
    return { x: a.left - b.left, y: a.top - b.top, page: window.scrollY + window.scrollX };
  }, [id, box]);

  for (const kind of ["list", "column", "scroll"]) {
    const vertical = kind === "column";
    for (const align of aligns) for (const item of cases) {
      const name = `${kind}-${align} ${item.name} pad=${item.padding} long=${item.long}`;
      const target = "i" + item.index;
      await show(capitalized(kind) + capitalized(align), { items, long: item.long ? target : "", pad: item.padding === "pad" });
      await page.evaluate(([from, vertical]) => {
        const box = document.getElementById("c");
        if (vertical) box.scrollTop = from; else box.scrollLeft = from;
      }, [item.from, vertical]);
      await frames();
      await focus(target);
      const at = await place(target);
      check(name, item[align], startOf(item) - (vertical ? at.y : at.x));
      check(name + " page", 0, at.page);
    }
  }

  // A virtual list which materializes an item by its own `scrollToKey`, as Back restoration does.
  for (const align of aligns) for (const item of cases.filter(item => item.name === "last")) {
    const target = "i" + item.index;
    await show("List" + capitalized(align), { items, long: item.long ? target : "", pad: item.padding === "pad" });
    await page.keyboard.press("Shift");
    await page.evaluate(async id => {
      window.list("c").scrollToKey(id);
      await Promise.resolve();
      window.list("c").focusKey(id);
    }, target);
    await frames();
    const at = await place(target);
    // Without snap the item arrives at the start, then only has to be inside the padding.
    const max = Array.from({ length: count }, (_, i) => sizeOf(item, i)).reduce((a, b) => a + b, 0) - viewport;
    const expected = align === "none" ? Math.min(max, startOf(item) - table.paddings[item.padding][0]) : item[align];
    check(`materialize-${align} pad=${item.padding} long=${item.long}`, expected, startOf(item) - at.x);
  }

  // The nested screens, with the positions of CompiledScrollTest.
  for (const [screen, row, item, x, y] of [
    ["Nested", 3, 3, 0, 220], ["Nested", 1, 1, 0, 120], ["NestedPlain", 4, 3, 100, 400], ["NestedPlain", 1, 3, 100, 120],
  ]) {
    await show(screen, { rows, items });
    const id = `r${row}i${item}`;
    await focus(id);
    const at = await place(id, "outer");
    check(`${screen} ${id} x`, x, at.x);
    check(`${screen} ${id} y`, y, at.y);
    check(`${screen} ${id} page`, 0, at.page);
  }

  // A row inside a column, both mandatory: the steps follow each other as keys do.
  await show("NestedSnap", { rows, items });
  for (const [name, row, item, x, y] of table.rowsInColumn.steps) {
    const id = `r${row}i${item}`;
    await focus(id);
    const at = await place(id, "outer");
    check(`NestedSnap ${name} ${id} x`, x, at.x);
    check(`NestedSnap ${name} ${id} y`, y, at.y);
    check(`NestedSnap ${name} ${id} page`, 0, at.page);
  }

  // The focused card grows while its neighbour shrinks: the place after both transitions.
  for (const align of ["none", "start"]) {
    await show("Grow" + capitalized(align), { items, long: "", pad: false });
    for (const [id, expected] of [["i1", null], ["i2", align === "start" ? 0 : 200], ["i3", null], ["i2", align === "start" ? 0 : 80]]) {
      await focus(id);
      await page.waitForTimeout(500);
      if (expected !== null) check(`grow-${align} ${id}`, expected, (await place(id)).x);
    }
  }

  // The card is visible when it gets focus and only then grows over the end: 360 + 300 gives x = 200.
  for (const align of ["none", "start"]) {
    await show("Grow" + capitalized(align), { items, long: "", pad: false });
    await focus("i3");
    await page.waitForTimeout(500);
    check(`grow-${align} fresh i3`, align === "start" ? 0 : 200, (await place("i3")).x);
  }

  // Focus by pointer does not scroll: the clipped fifth card stays where it is.
  for (const screen of ["ListStart", "ScrollStart"]) {
    await show(screen, { items, long: "", pad: false });
    const box = await page.locator('[id="i4"]').boundingBox();
    await page.mouse.click(box.x + 5, box.y + 5);
    await page.evaluate(() => document.getElementById("i4").focus({ preventScroll: true }));
    await frames();
    check(`${screen} pointer`, 480, (await place("i4")).x);
    // Keys give the place back.
    await focus("i3");
    check(`${screen} keys after pointer`, 0, (await place("i3")).x);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await vite.close();
  for (const directory of [root, project]) rmSync(directory, { recursive: true, force: true });
}
assert.equal(failures.length, 0, `${failures.length}/${checked}\n${failures.join("\n")}`);
console.log(`scroll: OK (${checked} positions)`);
