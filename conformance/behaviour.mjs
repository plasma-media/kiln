// KILN-24 in Chromium: the screen describes how it moves, the runtime adds nothing. The same screens
// run in Compose (CompiledBehaviourTest).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";
import { screens, writeBehaviourScreens } from "./scripts/behaviour-screens.mjs";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = async name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const solid = (await load("@solidjs/vite-plugin")).default;

const root = fileURLToPath(new URL(".behaviour-generated/", app));
const project = fileURLToPath(new URL(".behaviour-generated/", import.meta.url));
for (const directory of [root, project]) rmSync(directory, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
writeBehaviourScreens(project);
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<style>body { margin: 0 }</style><style>#app { height: 100% }</style><div id="app"></div><script type="module" src="/main.tsx"></script>`);
// Props are a store, so that a test changes them on a mounted screen.
writeFileSync(join(root, "main.tsx"), `import { render } from "@solidjs/web";
import { createStore, flush } from "solid-js";
import { screens } from "virtual:kiln/screens";
import { getDomVirtualList, restoreDomVirtualRowBack } from "@plasma-media/kiln-runtime-web";
(window as any).list = getDomVirtualList;
(window as any).restore = restoreDomVirtualRowBack;
let dispose = () => {};
(window as any).show = (name: string, initial: object) => {
  dispose();
  const app = document.getElementById("app")!;
  app.innerHTML = "";
  (window as any).seen = [];
  const Screen = screens["screens/" + name + ".tsx#" + name] as any;
  const [props, setProps] = createStore<any>({ ...initial, onLoaded: (value: string) => (window as any).seen.push(value) });
  (window as any).set = (next: object) => { setProps((draft: any) => { Object.assign(draft, next); }); flush(); };
  dispose = render(() => <Screen {...props} />, app);
};
`);

const picture = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="6"><rect width="10" height="6" fill="#f00"/></svg>';
const vite = await createServer({
  root, configFile: false, logLevel: "error",
  plugins: [kiln({ config: join(project, "kiln.config.json") }), solid()],
  server: { host: "127.0.0.1", port: 0, fs: { allow: [searchForWorkspaceRoot(root)] } },
});
let browser;
const failures = [];
const expect = (ok, message) => { if (!ok) failures.push(message); };
const only = process.env.KILN_BEHAVIOUR;
const cases = {};
try {
  await vite.listen();
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/fixture/*.svg", route => route.fulfill({
    contentType: "image/svg+xml", body: picture, headers: { "cache-control": "max-age=600" },
  }));
  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}`);
  // The first load may find new dependencies and reload the page once.
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(2000);
  await page.waitForFunction(() => window.show);
  const frames = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  const show = async (name, props) => {
    await page.evaluate(([name, props]) => window.show(name, props), [name, props]);
    await page.waitForSelector("#root, [data-kiln-ui]", { state: "attached" });
    await frames();
  };
  const set = async props => {
    await page.evaluate(props => window.set(props), props);
    await frames();
  };
  const seen = () => page.evaluate(() => window.seen);

  cases.pictures = async () => {
    await show("Pictures", { src: "/fixture/a.svg", shown: true });
    await page.waitForFunction(() => window.seen.length === 1);
    const style = await page.evaluate(() => getComputedStyle(document.querySelector("img")).opacity);
    expect(style === "1", `pictures: opacity ${style}`);
    await set({ src: "/fixture/b.svg" });
    await page.waitForFunction(() => window.seen.length === 2);
    await set({ shown: false });
    await set({ shown: true });
    await page.waitForTimeout(300);
    const loads = await seen();
    expect(loads.join() === "/fixture/a.svg,/fixture/b.svg,/fixture/b.svg", `pictures: onLoad ${loads}`);
  };

  const table = JSON.parse(readFileSync(new URL("scroll.cases.json", import.meta.url), "utf8")).behavior;
  const items = Array.from({ length: table.count }, (_, i) => "i" + i);
  // Every programmatic scroll of the page, to see that a smooth one is asked for once.
  await page.evaluate(() => {
    const own = Element.prototype.scrollTo;
    window.scrolls = [];
    Element.prototype.scrollTo = function (...args) {
      window.scrolls.push(args[0].behavior);
      return own.apply(this, args);
    };
  });
  // Focus as the keys give it, then the position on every frame.
  const travel = (ids, count = 60, gap = 80) => page.evaluate(async ([ids, count, gap]) => {
    const box = document.getElementById("c");
    window.scrolls.length = 0;
    const seen = [];
    const read = () => seen.push(box.scrollLeft);
    const frame = () => new Promise(done => requestAnimationFrame(done));
    for (const [at, id] of ids.entries()) {
      if (at) for (const end = performance.now() + gap; performance.now() < end; read()) await frame();
      document.getElementById(id).focus({ preventScroll: true });
      read();
    }
    for (let i = 0; i < count; i++) { await frame(); read(); }
    return { seen, scrolls: window.scrolls.slice() };
  }, [ids, count, gap]);
  const monotonic = seen => seen.every((x, i) => i === 0 || x >= seen[i - 1] - 1);
  const behaviour = async (name, mode, smooth) => {
    await show(name, { items, mode });
    await page.keyboard.press("Shift");
    const { seen, scrolls } = await travel(["i4"]);
    const goal = table.goals.i4;
    const label = `${name} ${mode}`;
    expect(Math.abs(seen.at(-1) - goal) <= 1, `${label}: ends at ${seen.at(-1)}`);
    expect(monotonic(seen), `${label}: ${seen}`);
    if (smooth) {
      expect(seen[0] < goal / 2 && seen[2] < goal, `${label}: does not animate ${seen.slice(0, 6)}`);
      expect(scrolls.join() === "smooth", `${label}: scrolls ${scrolls}`);
    } else {
      expect(Math.abs(seen[0] - goal) <= 1, `${label}: not at once ${seen.slice(0, 6)}`);
      expect(!scrolls.includes("smooth"), `${label}: scrolls ${scrolls}`);
    }
  };
  cases.scroll = async () => {
    for (const name of ["Row", "Strip"]) {
      await behaviour(name, "auto", false);
      await behaviour(name, "smooth", true);
      await behaviour(name, "media", true);
      await page.setViewportSize({ width: 600, height: 540 });
      await behaviour(name, "media", false);
      await page.setViewportSize({ width: 960, height: 540 });
    }
    await show("Row", { items, mode: "smooth" });
    await page.keyboard.press("Shift");
    const quick = await travel(["i2", "i4"]);
    expect(Math.abs(quick.seen.at(-1) - table.goals.i4) <= 1 && monotonic(quick.seen), `quick presses: ${quick.seen}`);
  };
  // Focus given back after Back arrives at once, though both lists are smooth.
  cases.restore = async () => {
    const rows = Array.from({ length: 8 }, (_, i) => "r" + i);
    await show("Rows", { rows, items });
    await page.keyboard.press("Shift");
    const result = await page.evaluate(async () => {
      window.scrolls.length = 0;
      const restored = await window.restore("outer", "r4", "r4", "i6");
      const box = document.getElementById("outer").getBoundingClientRect();
      const card = document.getElementById("r4i6").getBoundingClientRect();
      return { restored, x: card.left - box.left, y: card.top - box.top, scrolls: window.scrolls.slice() };
    });
    expect(result.restored.itemRestored && Math.abs(result.x) <= 1 && Math.abs(result.y) <= 1 &&
      !result.scrolls.includes("smooth"), `restore: ${JSON.stringify(result)}`);
  };

  // `prefers-reduced-motion` alone stops nothing; the `@media` rule of the screen does.
  cases.reducedMotion = async () => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await show("Motion", { shown: false });
    const widths = () => page.evaluate(() => ["moves", "stops", "runs"].map(id => document.getElementById(id).getBoundingClientRect().width));
    await set({ shown: true });
    const [moves, stops, runs] = await widths();
    expect(moves < 100 && stops === 210 && runs < 100, `reduced motion: ${[moves, stops, runs]}`);
    await page.waitForTimeout(500);
    expect((await widths()).join() === "210,210,210", `reduced motion, settled: ${await widths()}`);
    await page.emulateMedia({ reducedMotion: "no-preference" });
  };

  // `:leaving`: the element stays for the time of its transition, with its state, out of reach.
  cases.leaving = async () => {
    await show("Leaving", { shown: true, label: "one" });
    await page.evaluate(() => {
      window.kept = document.getElementById("leaver");
      window.kept.focus();
    });
    const read = () => page.evaluate(() => {
      const of = id => {
        const element = document.getElementById(id);
        if (!element) return null;
        element.focus();
        return { width: element.getBoundingClientRect().width, leaving: element.hasAttribute("data-kiln-leaving"),
          focusable: document.activeElement === element, same: element === window.kept, title: element.textContent };
      };
      return { leaver: of("leaver"), named: of("named"), plain: !!document.getElementById("plain"), fallback: !!document.getElementById("fallback") };
    });
    await set({ shown: false, label: null });
    const going = await read();
    expect(going.leaver?.leaving && !going.leaver.focusable && going.leaver.same && going.leaver.width > 0 && going.leaver.width < 200 &&
      !going.fallback && !going.plain && going.named?.leaving && going.named.title === "one", `leaving: ${JSON.stringify(going)}`);
    await page.evaluate(() => document.getElementById("leaver")?.click());
    const box = await page.evaluate(() => document.getElementById("leaver")?.getBoundingClientRect().toJSON());
    if (box) await page.mouse.click(box.x + 1, box.y + box.height / 2);
    // Back before it has left: the same element, on its way from where it was.
    await set({ shown: true, label: "two" });
    const back = await read();
    expect(back.leaver?.same && !back.leaver.leaving && back.leaver.focusable && back.leaver.width < 200 &&
      back.named.title === "two", `leaving, back: ${JSON.stringify(back)}`);
    await page.waitForTimeout(400);
    expect((await read()).leaver?.width === 200, `leaving, settled: ${JSON.stringify(await read())}`);
    await set({ shown: false });
    await page.waitForTimeout(120);
    expect((await read()).leaver?.leaving, "leaving: gone before its time");
    await page.waitForTimeout(200);
    const gone = await read();
    expect(!gone.leaver && gone.fallback, `leaving, gone: ${JSON.stringify(gone)}`);
  };

  // `createEffect` runs again for a new value of what it reads: a signal or a memo.
  cases.effects = async () => {
    await show("Effects", {});
    const press = async () => {
      await page.evaluate(() => { window.seen.length = 0; document.getElementById("more").click(); });
      await frames();
      return (await seen()).join();
    };
    expect((await seen()).join() === "small,few", `effects, mount: ${await seen()}`);
    for (const expected of ["recompute,cleanup,small", "recompute,cleanup,big", "recompute,cleanup,big,many", "recompute,cleanup,big"]) {
      const got = await press();
      expect(got === expected, `effects: ${got}, expected ${expected}`);
    }
  };

  // An item before the first visible one changes its size: what is on screen keeps its place.
  cases.anchor = async () => {
    await show("Row", { items, mode: "auto" });
    await page.keyboard.press("Shift");
    await travel(["i10"]);
    const place = () => page.evaluate(() => document.getElementById("i10").getBoundingClientRect().left);
    // Without the snap of the browser, which would keep the place by itself.
    await page.evaluate(() => { document.activeElement.blur(); document.getElementById("c").style.scrollSnapType = "none"; });
    await page.waitForTimeout(300);
    const before = await place();
    await page.evaluate(() => { document.getElementById("i2").style.width = "200px"; });
    await page.waitForTimeout(300);
    expect(Math.abs(await place() - before) <= 1, `anchor: ${before} -> ${await place()}`);
  };

  for (const [name, run] of Object.entries(cases)) {
    if (only && name !== only) continue;
    await run();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await vite.close();
  for (const directory of [root, project]) rmSync(directory, { recursive: true, force: true });
}
assert.equal(failures.length, 0, failures.join("\n"));
console.log("behaviour in Chromium: ok");
