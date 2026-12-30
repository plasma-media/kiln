// KILN-23: the media row of the Plasma prototype in Chromium, on every animation frame. The card which
// lost focus must not move the new one: it shrinks only after the row has come to its place.
// Compose checks the same screen in CompiledPlasmaRowTest.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = async name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const solid = (await load("@solidjs/vite-plugin")).default;

// The plugin resolves `@plasma-media/kiln` from the config, so the sources are built from a copy here.
// `KILN_PLASMA_DIR` builds another revision of the prototype, for a comparison.
const prototype = process.env.KILN_PLASMA_DIR ?? fileURLToPath(new URL("../bench/ui-proto/kiln-plasma/", import.meta.url));
const project = fileURLToPath(new URL(".plasma-row-generated/", import.meta.url));
const root = fileURLToPath(new URL(".plasma-row-generated/", app));
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
rmSync(project, { recursive: true, force: true });
for (const entry of ["web", "kiln.config.json"]) cpSync(join(prototype, entry), join(project, entry), { recursive: true });
const api = fileURLToPath(new URL("../core/api/", import.meta.url));
writeFileSync(join(project, "web/tsconfig.json"), JSON.stringify({
  compilerOptions: {
    target: "ES2022", module: "ESNext", moduleResolution: "bundler", jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
    paths: {
      "@plasma-media/kiln": [join(api, "index.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(api, "jsx-runtime.d.ts")],
      "@plasma-media/kiln/prelude": [join(api, "prelude.d.ts")],
    },
    types: [join(api, "prelude")],
  },
  include: ["src", join(api, "css.d.ts")],
}));
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<style>body { margin: 0; background: #0a0a0f; color: #fff }</style><style>#app { height: 100% }</style><div id="app"></div><script type="module" src="/main.tsx"></script>`);
writeFileSync(join(root, "main.tsx"), `import { render } from "@solidjs/web";
import { screens } from "virtual:kiln/screens";
let dispose = () => {};
(window as any).show = () => {
  dispose();
  const Screen = screens["screens/Home.tsx#Home"] as any;
  const app = document.getElementById("app")!;
  app.innerHTML = "";
  dispose = render(() => <Screen baseUrl={location.origin + "/fixture/"} />, app);
};
`);

let count = 14;
const data = () => ({
  rows: [0, 1].map(r => ({
    id: "r" + r,
    title: "Row " + r,
    items: Array.from({ length: count }, (_, i) => ({
      id: `r${r}i${i}`, title: `Title R${r}I${i}`, year: 2020, rating: 8, overview: "Overview",
      poster: "p.svg", backdrop: "b.svg",
    })),
  })),
});
const picture = '<svg xmlns="http://www.w3.org/2000/svg" width="299" height="168"><rect width="299" height="168" fill="#345"/></svg>';

const vite = await createServer({
  root, configFile: false, logLevel: "error",
  plugins: [kiln({ config: join(project, "kiln.config.json") }), solid()],
  server: { host: "127.0.0.1", port: 0, fs: { allow: [searchForWorkspaceRoot(root)] } },
});
let browser;
const failures = [];
const expect = (ok, message) => { if (!ok) failures.push(message); };
try {
  await vite.listen();
  browser = await chromium.launch();
  const errors = [];
  let page;
  const openPage = async () => {
    await page?.close();
    page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/fixture/data.json", route => route.fulfill({ json: data() }));
    await page.route("**/fixture/*.svg", route => route.fulfill({ contentType: "image/svg+xml", body: picture }));
    await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}`, { timeout: 120_000 });
  };
  await openPage();
  // The first load may find new dependencies and reload the page once.
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(2000);
  await page.waitForFunction(() => window.show);

  const width = id => page.evaluate(id => document.getElementById(id)?.getBoundingClientRect().width, id);
  const place = id => page.evaluate(id => document.getElementById(id).getBoundingClientRect().left, id);
  const focusedId = () => page.evaluate(() => document.activeElement?.id);
  // The prototype has no host which turns arrows into focus: focus is given as scroll.mjs gives it,
  // and the rule of the container scrolls.
  const focus = id => page.evaluate(id => document.getElementById(id).focus({ preventScroll: true }), id);
  const layerOpacity = id => page.evaluate(id => {
    const layer = document.getElementById(id).firstElementChild.children[1];
    return layer && getComputedStyle(layer).opacity;
  }, id);
  const home = async (items = 14) => {
    count = items;
    // A new page for each case, with a fresh query cache and clock.
    await openPage();
    await page.waitForFunction(() => window.show);
    await page.evaluate(() => window.show());
    await page.waitForSelector("#r0i0");
    await page.waitForTimeout(300);
    await page.keyboard.press("Shift");
    await focus("r0i0");
    await page.waitForTimeout(2200);
    // The card opens by a timer and a transition: a loaded machine takes longer. One which lost its focus never opens.
    await page.waitForFunction(() => document.getElementById("r0i0")?.getBoundingClientRect().width === 309,
      undefined, { timeout: 10_000 }).catch(() => {});
    assert.equal(await width("r0i0"), 309, `r0i0 opens; focused: ${await focusedId()}`);
    assert.equal(await layerOpacity("r0i0"), "1", "the layer of the open card is seen");
  };
  const walk = async steps => {
    for (let i = 1; i <= steps; i++) {
      await focus("r0i" + i);
      await page.waitForTimeout(100);
    }
    await page.waitForTimeout(2200);
  };

  /** Focuses the cards 100 ms apart and reads the two cards on every frame for 1.5 s. */
  const record = async (ids, oldId, newId) => {
    await page.evaluate(([oldId, newId]) => {
      const renderFrame = requestAnimationFrame;
      const started = new WeakMap();
      // JS time is controlled by Playwright. Step Chromium's CSS transitions on that timeline too.
      window.advanceTransitions = (ahead = 0) => {
        const now = performance.now();
        for (const animation of document.getAnimations()) {
          if (animation.playState === "finished") continue;
          if (!started.has(animation)) {
            animation.pause();
            started.set(animation, now);
          }
          const time = now + ahead - started.get(animation);
          if (time >= animation.effect.getComputedTiming().endTime) animation.finish();
          else animation.currentTime = time;
        }
      };
      window.afterRender = () => new Promise(resolve => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
          channel.port1.close();
          channel.port2.close();
          resolve();
        };
        renderFrame(() => channel.port2.postMessage(null));
      });
      window.readCards = () => {
        const old = document.getElementById(oldId);
        const next = document.getElementById(newId);
        return {
          t: performance.now(),
          x: next?.getBoundingClientRect().left,
          w: old?.getBoundingClientRect().width,
          poster: old?.firstElementChild?.getBoundingClientRect().width,
          // The poster and, while the card is open or focused, the layer over it.
          layer: old?.firstElementChild?.children.length > 1,
        };
      };
    }, [oldId, newId]);
    await page.clock.install();
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 30_000));
    const seen = [await page.evaluate(() => window.readCards())];
    await page.evaluate(ids => {
      ids.forEach((id, i) => setTimeout(() => {
        document.getElementById(id).focus({ preventScroll: true });
      }, i * 100));
    }, ids);
    while (seen.at(-1).t - seen[0].t < 1500) {
      await page.evaluate(() => window.advanceTransitions(16));
      await page.clock.runFor(16);
      seen.push(await page.evaluate(async () => {
        window.advanceTransitions();
        await window.afterRender();
        return window.readCards();
      }));
    }
    await page.clock.resume();
    return seen;
  };

  /**
   * `atEnd`: the card which collapses is at the end of the list, so the content gets shorter and the
   * scroll meets its end: one move is allowed, but only one way (KILN-24).
   */
  const report = (name, seen, atEnd = false) => {
    const places = seen.map(frame => frame.x);
    const last = places.at(-1);
    const settled = places.findLastIndex(x => Math.abs(x - last) > 0.5) + 1;
    const shrink = seen.findIndex(frame => frame.w < seen[0].w - 0.5);
    const ms = at => at < 0 ? "never" : Math.round(seen[at].t - seen[0].t) + " ms";
    const distinct = places.filter((x, i) => i === 0 || Math.abs(x - places[i - 1]) > 0.5).map(x => Math.round(x));
    console.log(`${name}: place ${distinct.join(" ")}; arrives ${ms(settled)}, shrinks ${ms(shrink)}`);
    const shrunkAfter = shrink < 0 ? Infinity : seen[shrink].t - seen[0].t;
    if (atEnd) {
      const steps = places.slice(1).map((x, i) => x - places[i]);
      expect(!(steps.some(step => step > 1) && steps.some(step => step < -1)), `${name}: swings ${distinct.join(" ")}`);
      return shrunkAfter;
    }
    const direction = last >= places[0] ? 1 : -1;
    expect(places.every((x, i) => i === 0 || (x - places[i - 1]) * direction >= -1), `${name}: not monotonic`);
    expect(places.every(x => (x - last) * direction <= 1), `${name}: overshoots`);
    expect(shrink < 0 || shrink >= settled, `${name}: shrinks at ${ms(shrink)}, arrives at ${ms(settled)}`);
    return shrunkAfter;
  };

  const move = async (name, from, to, { items = 14, atEnd = false } = {}) => {
    await home(items);
    await walk(from);
    assert.equal(await width("r0i" + from), 309, `${name}: r0i${from} is open`);
    const seen = await record(["r0i" + to], "r0i" + from, "r0i" + to);
    report(name, seen, atEnd);
    // A CSS transition shows its first step a frame after it starts.
    expect(seen.every((frame, i) => frame.layer || (seen[i + 2] ?? frame).w < 309), `${name}: the layer leaves before the card shrinks`);
    expect(await focusedId() === "r0i" + to, `${name}: focus is on ${await focusedId()}`);
    expect(seen.at(-1).w === 122 && seen.at(-1).poster === 112, `${name}: old card ends ${seen.at(-1).w}/${seen.at(-1).poster}`);
  };

  await move("right", 2, 3);
  await move("left", 5, 4);
  await move("last card", 12, 13, { atEnd: true });
  await move("left near the end of ten", 5, 4, { items: 10, atEnd: true });

  // The last card grows at the end of the row: it moves with its growth and never crosses the
  // trailing padding (43 px).
  await home();
  await walk(12);
  await focus("r0i13");
  const edges = await page.evaluate(() => new Promise(done => {
    const seen = [];
    const from = performance.now();
    const read = () => {
      seen.push(document.getElementById("r0i13").getBoundingClientRect().right);
      if (performance.now() - from < 2600) requestAnimationFrame(read);
      else done(seen);
    };
    read();
  }));
  expect(await width("r0i13") === 309, `growth at the right edge: r0i13 is ${await width("r0i13")}`);
  // The first frames are the travel to the card, which starts past the edge.
  const inside = edges.findIndex(right => right <= 918);
  expect(inside >= 0 && edges.slice(inside).every(right => right <= 918),
    `growth at the right edge: ${[...new Set(edges.map(Math.round))].join(" ")}`);

  await home();
  await walk(2);
  const three = await record(["r0i3", "r0i4", "r0i5"], "r0i2", "r0i5");
  report("three rights", three);

  // Leftwards the old card stays on screen: every next move starts its wait anew.
  await home();
  await walk(5);
  const lefts = await record(["r0i4", "r0i3", "r0i2"], "r0i5", "r0i2");
  // The last move is at 200 ms, and the wait starts again with it.
  const shrunkAfter = report("three lefts", lefts);
  expect(shrunkAfter >= 480, `three lefts: shrinks ${Math.round(shrunkAfter)} ms after the first move`);
  // The passed cards were focused for 100 ms: they must not open when 1500 ms from that have gone.
  for (let i = 0; i < 20; i++) {
    for (const id of ["r0i3", "r0i4"]) expect(await width(id) === 122, `three lefts: ${id}, only passed by, is ${await width(id)}`);
    await page.waitForTimeout(50);
  }

  await home();
  await walk(2);
  const back = await record(["r0i3", "r0i2"], "r0i2", "r0i3");
  expect(back.every(frame => frame.w === 309 && frame.poster === 299), "return during the wait: the card changed");
  expect(await width("r0i3") === 122, "return during the wait: the neighbour changed");

  await home();
  await walk(2);
  await focus("r1i0");
  // Until the old card has collapsed: on a busy machine its transition ends later.
  await page.waitForFunction(() => (document.getElementById("r0i2")?.getBoundingClientRect().width ?? 122) === 122, null, { timeout: 10_000 })
    .catch(() => {});
  expect(await focusedId() === "r1i0", `down: focus is on ${await focusedId()}`);
  expect((await width("r0i2") ?? 122) === 122, `down: the row above keeps ${await width("r0i2")}`);

  // Does the collapse of the old card alone move the new one? Without the wait it would be at once.
  await home();
  await walk(2);
  await focus("r0i3");
  // Long enough for the smooth scroll to arrive, shorter than the wait of the screen.
  await page.waitForTimeout(400);
  // The layer of a focused card is there for its backdrop to load, and is not seen before it opens.
  const layer = await layerOpacity("r0i3");
  expect(layer === "0", `the layer of a card which is not open: opacity ${layer}`);
  const before = await place("r0i3");
  await page.waitForTimeout(600);
  console.log(`new card before and after the collapse of the old one: ${before} -> ${await place("r0i3")}`);

  assert.deepEqual(errors, [], "page errors");
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log("plasma row in Chromium: ok");
} finally {
  await browser?.close();
  await vite.close();
  for (const directory of [root, project]) rmSync(directory, { recursive: true, force: true });
}
