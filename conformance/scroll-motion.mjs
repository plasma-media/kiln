// KILN-92 in Chromium: the table of scroll-motion.json on the web runtime, with the frames of the test.
// Compose goes through the same table in KilnScrollSpringTest.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const { createServer, searchForWorkspaceRoot } = await import(require.resolve("vite"));

const table = JSON.parse(readFileSync(new URL("scroll-motion.json", import.meta.url), "utf8"));
const root = fileURLToPath(new URL(".motion-generated/", app));
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
writeFileSync(`${root}index.html`, `<!doctype html><meta charset="utf-8"><body></body><script type="module" src="/main.ts"></script>`);
writeFileSync(`${root}main.ts`, `import { revealKilnFocus } from "@plasma-media/kiln-runtime-web";
(window as any).reveal = revealKilnFocus;
`);
const vite = await createServer({
  root, configFile: false, logLevel: "error", cacheDir: `${root}.vite`,
  server: { host: "127.0.0.1", port: 0, fs: { allow: [searchForWorkspaceRoot(root)] } },
});
let browser;
try {
  await vite.listen();
  browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}`, { timeout: 120_000 });
  await page.waitForFunction(() => window.reveal);

  /** The position after each frame of `frame` ms, until `end`; `presses` as in the table. */
  const move = (presses, frame, end) => page.evaluate(([presses, frame, end]) => {
    let queued = [];
    window.requestAnimationFrame = callback => queued.push(callback);
    window.cancelAnimationFrame = () => { queued = []; };
    document.body.innerHTML = `<div data-kiln-scroll="x" style="position:relative;width:500px;height:50px;overflow:hidden;scroll-behavior:smooth">
      <i style="position:absolute;left:2999px;width:1px;height:1px"></i></div>`;
    const box = document.body.firstElementChild;
    // Without snap the least movement brings an element which lies after the box to its trailing edge.
    const goTo = goal => {
      const target = document.createElement("button");
      target.style.cssText = `position:absolute;left:${goal ? goal + 400 : 0}px;width:100px;height:40px;border:0;padding:0`;
      box.append(target);
      window.reveal(target);
    };
    const seen = [];
    for (let time = 0; time <= end; time += frame) {
      const run = queued;
      queued = [];
      for (const callback of run) callback(1000 + time);
      seen.push({ time, at: box.scrollLeft, moving: queued.length > 0 });
      for (const [at, goal] of presses) if (at === time) goTo(goal);
      // The first press is followed by the frame which starts the clock.
      if (time === 0) { const first = queued; queued = []; for (const callback of first) callback(1000); }
    }
    return seen;
  }, [presses, frame, end]);

  const failures = [];
  for (const frame of table.frames) for (const { name, presses, positions } of table.cases) {
    const seen = await move(presses, frame, 1000);
    table.times.forEach((time, i) => {
      const { at } = seen.find(s => s.time === time);
      if (!(Math.abs(at - positions[i]) <= 1)) failures.push(`${name}, frames of ${frame}: at ${time} ms expected ${positions[i]}, was ${at}`);
    });
    assert.ok(!seen.at(-1).moving, `${name}, frames of ${frame}: ends`);
  }
  // Frames of 50 ms, the longest step: a long way still ends by the spring, far inside the limit of a move.
  const slow = await move([[0, 2500]], 50, 1200);
  const ended = slow.find(s => s.time > 0 && !s.moving).time;
  assert.ok(ended <= 600, `slow frames: ends at ${ended} ms`);
  assert.deepEqual(failures, []);
  assert.deepEqual(errors, []);
  console.log("scroll motion: ok");
} finally {
  await browser?.close();
  await vite.close();
  rmSync(root, { recursive: true, force: true });
}
