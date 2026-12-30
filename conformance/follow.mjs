// KILN-89 in Chromium through Vite: the smooth scroll which follows the focus, frame by frame. The clock of
// the page is the test's: a frame is one `runFor(16)`, so the positions do not depend on the machine.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = async name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const solid = (await load("@solidjs/vite-plugin")).default;

const root = fileURLToPath(new URL(".follow-generated/", app));
const project = fileURLToPath(new URL(".follow-generated/", import.meta.url));
for (const directory of [root, project]) rmSync(directory, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
mkdirSync(join(project, "screens"), { recursive: true });

// Rows of 272px in a box of 244px, cards of 112px with an 18px gap: a card to the right is 130px,
// a row down is 272px. The card ends below the box, as on the home screen of the defect.
const screen = (name, outer, inner) => `import { For, FocusGroup, VirtualList } from "@plasma-media/kiln";
import s from "./Feed.module.css";
export function ${name}(props: { rows: string[]; cards: string[]; overscan?: number }) {
  return <main class={s.screen}>
    <For each={props.rows} keyed={(r: string) => r}>{(r, i) => <FocusGroup id={"g" + r()} kind="shelf"
      targets={props.cards.map((c: string) => r() + "-" + c)} initialFocus={i() === 0 ? r() + "-0" : undefined}
      up={i() > 0 ? "g" + props.rows[i() - 1] : undefined} down={i() < props.rows.length - 1 ? "g" + props.rows[i() + 1] : undefined}
      listId={r()} outerListId="rows" outerKey={r()} />}</For>
    ${outer}
  </main>;
}
`;
const card = `<button id={r() + "-" + c()} class={s.card} />`;
const item = row => `<div class={s.item}><div class={s.header} />${row}</div>`;
writeFileSync(join(project, "screens/Virtual.tsx"), screen("Virtual",
  `<VirtualList id="rows" class={s.vrows} items={props.rows} keyed={(r: string) => r} estimatedItemSize={272}>{(r) =>
      ${item(`<VirtualList id={r()} direction="horizontal" class={s.vlist} items={props.cards} keyed={(c: string) => c} estimatedItemSize={112} overscan={props.overscan}>{(c) => ${card}}</VirtualList>`)}
    }</VirtualList>`));
writeFileSync(join(project, "screens/Plain.tsx"), screen("Plain",
  `<div id="rows" class={s.rows}><For each={props.rows} keyed={(r: string) => r}>{(r) =>
      ${item(`<div id={r()} class={s.list}><For each={props.cards} keyed={(c: string) => c}>{(c) => ${card}}</For></div>`)}
    }</For></div>`));
writeFileSync(join(project, "screens/Bare.tsx"), `import { FocusGroup } from "@plasma-media/kiln";
import s from "./Feed.module.css";
export function Bare() {
  return <main class={s.bare}>
    <FocusGroup id="g" kind="shelf" targets={["b0", "b1", "b2", "b3"]} initialFocus="b0" />
    <button id="b0" class={s.tall} /><button id="b1" class={s.tall} /><button id="b2" class={s.tall} /><button id="b3" class={s.tall} />
  </main>;
}
`);
writeFileSync(join(project, "screens/Feed.module.css"), `.screen { display: flex; flex-direction: column; width: 800px; }
.vrows { height: 244px; scroll-snap-type: y mandatory; scroll-behavior: smooth; }
.rows { display: flex; flex-direction: column; height: 244px; overflow-y: auto; scroll-snap-type: y mandatory; scroll-behavior: smooth; }
.item { display: flex; flex-direction: column; height: 272px; flex-shrink: 0; scroll-snap-align: start; }
.header { height: 24px; flex-shrink: 0; }
.vlist { column-gap: 18px; padding: 8px 740px 4px 8px; scroll-snap-type: x mandatory; scroll-padding-left: 8px; scroll-behavior: smooth; }
.list { display: flex; column-gap: 18px; padding: 8px 740px 4px 8px; overflow-x: auto; scroll-snap-type: x mandatory; scroll-padding-left: 8px; scroll-behavior: smooth; }
.card { width: 112px; height: 226px; flex-shrink: 0; padding: 0; border-width: 0; scroll-snap-align: start; }
.bare { display: flex; flex-direction: column; width: 300px; }
.tall { height: 200px; flex-shrink: 0; }
`);
writeFileSync(join(project, "tsconfig.json"), JSON.stringify({
  compilerOptions: { jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
    target: "ES2022", module: "ESNext", moduleResolution: "Bundler", types: ["@plasma-media/kiln/prelude"] },
  include: ["screens/*.tsx"],
}));
writeFileSync(join(project, "kiln.config.json"), JSON.stringify({ sourceRoot: ".", tsconfig: "tsconfig.json", contractsPackage: "kiln.generated.follow.contracts" }));
// `#host` and the page scroll too, and are not Kiln's.
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<style>body { margin: 0; height: 3000px } #host { height: 500px; overflow: auto }</style>
<div id="host"><div id="above"></div><div id="app"></div><div style="height: 2000px"></div></div><script type="module" src="/main.tsx"></script>`);
writeFileSync(join(root, "main.tsx"), `import { createSignal } from "solid-js";
import { render } from "@solidjs/web";
import { getDomVirtualList } from "@plasma-media/kiln-runtime-web";
import { screens } from "virtual:kiln/screens";
const name = location.hash.slice(1);
const overscan = new URLSearchParams(location.search).has("idle") ? 4 : undefined;
const [rows, setRows] = createSignal(["a", "b", "c", "d"]);
const [cards, setCards] = createSignal(Array.from({ length: 12 }, (_, i) => String(i)));
Object.assign(window, { setRows, setCards, getDomVirtualList });
const Screen = screens["screens/" + name + ".tsx#" + name] as any;
render(() => <Screen rows={rows()} cards={cards()} overscan={overscan} />, document.getElementById("app")!);
`);

const vite = await createServer({
  root, configFile: false, logLevel: "error", cacheDir: join(root, ".vite"),
  plugins: [kiln({ config: join(project, "kiln.config.json"), out: "kiln-web", platform: "web" }), solid()],
  server: { host: "127.0.0.1", port: 0, fs: { allow: [searchForWorkspaceRoot(root), project] } },
});
let browser;
try {
  await vite.listen();
  // Headless hides the scroll bars, and one of the cases drags one.
  browser = await chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
  const errors = [];
  let page;

  const real = () => page.waitForTimeout(25);
  const tick = async () => {
    await page.clock.runFor(16);
    await real();
  };
  const rest = async (frames = 45) => {
    for (let i = 0; i < frames; i++) await tick();
  };
  const open = async (name, search = "") => {
    await page?.close();
    page = await browser.newPage({ viewport: { width: 960, height: 540 }, hasTouch: true });
    page.on("pageerror", error => errors.push(error.message));
    if (search === "?idle") await page.addInitScript(() => {
      const NativeObserver = ResizeObserver;
      window.ResizeObserver = class extends NativeObserver {
        constructor(callback) {
          super((entries, observer) => {
            if (window.delayFirstCard && entries.some(({ target }) => target.dataset.kilnItemKey === "0" && target.parentElement?.id === "a")) {
              window.deliverFirstCard = () => callback(entries, observer);
            } else {
              callback(entries, observer);
            }
          });
        }
      };
    });
    await page.clock.install();
    await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/${search}#${name}`, { timeout: 120_000 });
    await page.waitForLoadState("networkidle");
    await page.waitForSelector("button");
    await page.clock.pauseAt(Date.now() + 60_000);
    await rest(10);
  };
  /** Where the focused card is in the box of the rows, and everything which could have scrolled. */
  const look = () => page.evaluate(() => {
    const card = document.activeElement;
    const rows = document.getElementById("rows");
    const list = card.closest('[data-kiln-scroll="x"]');
    const a = card.getBoundingClientRect(), b = rows?.getBoundingClientRect();
    return { id: card.id, x: b ? a.left - b.left : a.left, y: b ? a.top - b.top : a.top, left: list?.scrollLeft ?? 0, top: rows?.scrollTop ?? 0,
      snap: [rows, list].map(box => box?.style.scrollSnapType ?? "").join(""), host: document.getElementById("host").scrollTop, page: window.scrollY };
  });
  const trace = async (frames, at = {}) => {
    const seen = [await look()];
    for (let i = 1; i <= frames; i++) {
      await at[i]?.();
      await tick();
      seen.push(await look());
    }
    return seen;
  };
  const press = key => page.keyboard.press(key);
  const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) <= 1, `${message}: expected ${expected}, was ${actual}`);
  /** The values go to `end` and never back, never past it. */
  const approach = (values, end, message) => {
    const sign = Math.sign(end - values[0]) || 1;
    for (let i = 1; i < values.length; i++) {
      assert.ok((values[i] - values[i - 1]) * sign >= -0.75, `${message}: back at frame ${i}: ${values.map(Math.round)}`);
      assert.ok((values[i] - end) * sign <= 0.75, `${message}: past ${end} at frame ${i}: ${values.map(Math.round)}`);
    }
    near(values.at(-1), end, `${message} ${values.map(Math.round)}`);
  };
  const steps = values => values.slice(1).map((value, i) => Math.abs(value - values[i]));
  const widen = (id, width) => page.evaluate(([id, width]) => { document.getElementById(id).style.width = width; }, [id, width]);
  const arrived = (seen, message) => {
    const last = seen.at(-1);
    near(last.x, 8, `${message} x`);
    near(last.y, 32, `${message} y`);
    assert.equal(last.snap, "", `${message}: scroll-snap-type is back`);
  };

  const failures = [];
  for (const kind of ["Plain", "Virtual"]) {
    let control;
    for (const effect of ["control", "transition", "infinite", "ancestor", "snap-area", "layout"]) {
      await open(kind);
      await page.evaluate(() => window.setCards(Array.from({ length: 70 }, (_, i) => String(i))));
      await rest(3);
      await page.evaluate(virtual => {
        if (virtual) {
          const list = window.getDomVirtualList("a");
          list.revealKey("35");
          list.settle();
        }
      }, kind === "Virtual");
      await page.waitForSelector("#a-35", { state: "attached" });
      await page.evaluate(({ effect, kind }) => {
        const target = document.getElementById("a-35");
        if (effect === "transition") {
          const style = document.createElement("style");
          style.textContent = "#a-35 { transition: transform 200ms linear } #a-35:focus { transform: scale(1.25) }";
          document.head.append(style);
          getComputedStyle(target).transform;
        }
        if (effect === "infinite") {
          const style = document.createElement("style");
          style.textContent = "@keyframes follow-transform { 0%, 100% { transform: scale(1) translateX(-35px) } 50% { transform: scale(1.25) translateX(35px) } } #a-35:focus { animation: follow-transform 32ms steps(1, end) infinite }";
          document.head.append(style);
        }
        let animated = target;
        // Move the layout position without changing the item's size, so a resize observer
        // cannot refresh the list window on behalf of the scroll animation.
        if (effect === "layout") target.style.position = "relative";
        if (effect === "ancestor" || effect === "snap-area") {
          if (kind === "Virtual") {
            animated = target.parentElement;
          } else {
            animated = document.createElement("div");
            target.before(animated);
            animated.append(target);
            animated.style.flexShrink = "0";
          }
          animated.id = "transformed-snap-area";
          if (effect === "snap-area") {
            animated.style.scrollSnapAlign = "start";
            target.style.scrollSnapAlign = "none";
          }
          const style = document.createElement("style");
          style.textContent = "#transformed-snap-area { transition: transform 200ms linear } #transformed-snap-area:focus-within { transform: translateX(40px) }";
          document.head.append(style);
          getComputedStyle(animated).transform;
        }
        target.focus({ preventScroll: true });
        const [animation] = animated.getAnimations();
        if (animation) {
          animation.pause();
          window.focusTransform = animation;
        }
        const request = requestAnimationFrame;
        window.scrollFrameRequests = 0;
        window.requestAnimationFrame = callback => {
          window.scrollFrameRequests++;
          return request(callback);
        };
      }, { effect, kind });
      const movement = [];
      for (let frame = 1; frame <= (effect === "control" ? 2 : 80); frame++) {
        await page.evaluate(({ frame, effect }) => {
          if (effect === "layout") {
            document.getElementById("a-35").style.left = (frame * 2) + "px";
          } else if (window.focusTransform) {
            const jump = effect === "ancestor" || effect === "snap-area";
            window.focusTransform.currentTime = jump ? (frame === 1 ? 0 : 200) : frame * 16;
          }
        }, { frame, effect });
        await tick();
        movement.push(await page.evaluate(() => {
          const list = document.getElementById("a");
          const moving = list.style.scrollSnapType === "none";
          return { moving, left: list.scrollLeft, middle: !!document.getElementById("a-24") };
        }));
      }
      if (effect === "control") {
        control = movement;
        continue;
      }
      const frameRequests = await page.evaluate(() => window.scrollFrameRequests);
      for (let i = 0; i < 4; i++) {
        await page.evaluate(() => {
          if (window.focusTransform) window.focusTransform.currentTime += 16;
        });
        await tick();
      }
      const name = `${kind} ${effect} on long travel`;
      try {
        assert.ok(movement[0].moving && movement[0].left < 1500, `${name}: starts near the first page`);
        assert.ok(movement.at(-1).left > 4400, `${name}: travels several pages`);
        assert.ok(!movement.at(-1).moving, `${name}: restores snap within the recorded time`);
        assert.equal(await page.evaluate(() => window.scrollFrameRequests), frameRequests, `${name}: animation frames stop`);
        if (effect === "ancestor" || effect === "snap-area") {
          assert.ok(Math.abs(movement[1].left - control[1].left) < 12,
            `${name}: translation should not be added to the scroll step (${control[1].left} -> ${movement[1].left})`);
        }
        if (kind === "Virtual") {
          assert.ok(movement.some(({ moving, left, middle }) => moving && left > 2000 && left < 4000 && middle),
            `${name}: mounts a middle card along the way`);
        }
      } catch (error) { failures.push(error.message); }
    }
  }

  await open("Virtual", "?idle");
  await widen("a-0", "299px");
  await rest(3);
  for (let i = 0; i < 3; i++) {
    await press("ArrowRight");
    await rest(i === 2 ? 40 : 6);
  }
  near((await look()).x, 8, "idle mandatory: before collapse");
  await page.evaluate(() => {
    const card = document.getElementById("a-0");
    window.delayFirstCard = true;
    card.style.transition = "width 200ms linear";
    card.style.width = "112px";
    const [animation] = card.getAnimations();
    animation.pause();
    animation.currentTime = 140;
    window.collapse = animation;
  });
  await page.clock.fastForward(96);
  await page.evaluate(() => new Promise(resolve => {
    const observer = new ResizeObserver(() => {
      observer.disconnect();
      resolve();
    });
    observer.observe(document.getElementById("a"));
  }));
  const beforeMeasurement = await look();
  near(beforeMeasurement.x, 8, "idle mandatory: Chromium has resnapped");
  await page.evaluate(() => {
    // A native scroll event can reach the engine before delayed item measurements.
    document.getElementById("a").dispatchEvent(new Event("scroll"));
    window.delayFirstCard = false;
    window.deliverFirstCard();
  });
  await rest(3);
  const afterMeasurement = await look();
  assert.equal(afterMeasurement.id, "a-3", "idle mandatory: focus remains on the third destination");
  await page.evaluate(() => window.collapse.finish());
  await rest(45);
  const afterTransition = await look();
  console.log(`idle mandatory: ${beforeMeasurement.x} -> ${afterMeasurement.x} -> ${afterTransition.x}`);
  if (Math.abs(afterMeasurement.x - 8) > 1) failures.push(`idle mandatory: measurement moved focused card to ${afterMeasurement.x}`);
  near(afterTransition.x, 8, "idle mandatory: after transition");
  assert.deepEqual(failures, []);

  // The same spring, with and without layout moving in front of its target. Comparing positions
  // in the viewport at the same times catches a restart even when the motion is still monotonic.
  for (const kind of ["Virtual", "Plain"]) {
    for (const axis of ["x", "y"]) {
      const horizontal = axis === "x";
      const key = horizontal ? "ArrowRight" : "ArrowDown";
      const prop = horizontal ? "width" : "height";
      const focus = horizontal ? "a-2" : "c-0";
      const end = horizontal ? 8 : 32;
      const wide = horizontal ? "299px" : "459px";
      const resize = (size, transition = false) => page.evaluate(({ prop, size, transition }) => {
        const node = prop === "width" ? document.getElementById("a-0") : document.getElementById("a").parentElement;
        if (transition) node.style.transition = `${prop} 96ms linear`;
        node.style[prop] = size;
        if (transition) {
          // Playwright controls timers/rAF, while Chromium runs CSS transitions on its own clock.
          const [animation] = node.getAnimations();
          animation.pause();
          animation.currentTime = 0;
          window.sizeTransition = animation;
        }
      }, { prop, size, transition });
      const replace = (insert, remove = false) => page.evaluate(({ horizontal, insert, remove }) => {
        const keys = horizontal ? Array.from({ length: 12 }, (_, i) => String(i)) : ["a", "b", "c", "d"];
        if (remove) keys.shift();
        if (insert) keys.unshift("inserted");
        (horizontal ? window.setCards : window.setRows)(keys);
      }, { horizontal, insert, remove });
      const prepare = async gap => {
        await open(kind);
        await resize(wide);
        await rest(3);
        await press(key);
        await rest(Math.floor(gap / 16));
        await page.clock.runFor(gap % 16);
        await press(key);
      };

      const verify = (changed, control, name) => {
        approach(changed.map(s => s[axis]), end, name);
        assert.equal(changed.at(-1).id, focus, name);
        arrived(changed, name);
        changed.forEach((s, i) => near(s[axis], control[i], `${name}: same trajectory at frame ${i}`));
      };
      for (const [gap, shrinkAt] of [[350, 4], [500, 2], [700, 11]]) {
        await prepare(gap);
        const control = (await trace(29)).map(s => s[axis]);
        await prepare(gap);
        verify(await trace(29, { [shrinkAt]: () => resize("") }), control, `${kind} ${axis} two presses ${gap}ms, shrink at frame ${shrinkAt}`);
        if (gap === 350) {
          await prepare(gap);
          verify(await trace(29, {
            [shrinkAt]: () => resize(""),
            [shrinkAt + 1]: () => resize(wide),
            [shrinkAt + 3]: () => resize(""),
          }), control, `${kind} ${axis} repeated resizing`);

          await prepare(gap);
          const transition = { 3: () => resize("", true) };
          for (let i = 1; i <= 6; i++) {
            transition[3 + i] = () => page.evaluate(time => { window.sizeTransition.currentTime = time; }, i * 16);
          }
          verify(await trace(29, transition), control, `${kind} ${axis} CSS transition`);

          await prepare(gap);
          verify(await trace(29, {
            3: () => replace(true),
            6: () => replace(false),
            9: () => replace(false, true),
          }), control, `${kind} ${axis} insertion and removal`);
        }
      }
    }
  }

  for (const kind of ["Plain", "Virtual"]) {
    await open(kind);
    let seen = [];
    const move = async (key, frames = 45, at) => {
      await press(key);
      seen = await trace(frames, at);
    };
    // One press each way.
    for (const [key, id] of [["ArrowRight", "a-1"], ["ArrowDown", "b-0"], ["ArrowDown", "c-0"], ["ArrowUp", "b-0"], ["ArrowUp", "a-1"], ["ArrowLeft", "a-0"]]) {
      await move(key);
      assert.equal(seen.at(-1).id, id, `${kind} ${key}`);
      const name = `${kind} ${key} ${id}`;
      approach(seen.map(s => s.x), 8, name);
      approach(seen.map(s => s.y), 32, name);
      arrived(seen, name);
      assert.ok(seen.every(s => s.host === 0 && s.page === 0), `${name}: the page stays`);
      // It is a movement, not a jump.
      if (key === "ArrowRight" || key === "ArrowDown") assert.ok(steps(seen.map(s => key === "ArrowRight" ? s.left : s.top)).filter(step => step > 1).length > 5, `${name} is smooth`);
    }

    // A second press on the way: the speed goes over to the new goal.
    await move("ArrowRight", 3);
    const first = seen.map(s => s.left);
    await move("ArrowRight");
    const second = seen.map(s => s.left);
    approach(second, 260, `${kind} again`);
    assert.ok(steps(second)[0] >= steps(first).at(-1), `${kind} again: no new start, ${steps(first)} then ${steps(second)}`);
    arrived(seen, `${kind} again`);

    // A held key: repeats faster than a move takes, and no stop between them.
    const held = [];
    await page.keyboard.down("ArrowRight");
    for (let repeat = 0; repeat < 5; repeat++) {
      if (repeat) await page.keyboard.down("ArrowRight");
      held.push(...(await trace(5)).slice(1));
    }
    await page.keyboard.up("ArrowRight");
    const tail = await trace(45);
    const left = [260, ...held.map(s => s.left), ...tail.slice(1).map(s => s.left)];
    approach(left, 910, `${kind} held`);
    assert.ok(steps(left).slice(1, 25).every(step => step >= 8), `${kind} held: never stops, ${steps(left).map(Math.round)}`);
    arrived(tail, `${kind} held`);

    // Back and forth on the way.
    await move("ArrowLeft", 6);
    const at = seen.at(-1).left;
    await move("ArrowRight");
    // The speed goes on (KILN-92): the list slows down, turns once and goes to the new goal.
    const turned = seen.map(s => s.left);
    const turn = turned.indexOf(Math.min(...turned));
    assert.ok(turn <= 4 && turned.every((left, i) => !i || (i <= turn ? left <= turned[i - 1] + 0.75 : left >= turned[i - 1] - 0.75)),
      `${kind} reversal from ${at}: ${turned.map(Math.round)}`);
    arrived(seen, `${kind} reversal`);

    // The card which was left shrinks while the list moves (before the focused one, then after it).
    await open(kind);
    for (const [key, left, end] of [["ArrowRight", "a-0", 130], ["ArrowRight", "a-1", 260], ["ArrowLeft", "a-2", 130]]) {
      await widen(left, "299px");
      await rest();
      await move(key, 45, { 3: () => widen(left, "") });
      const name = `${kind} ${left} shrinks on the way`;
      approach(seen.map(s => s.x), 8, name);
      near(seen.at(-1).left, end, `${name} left`);
      arrived(seen, name);
    }

    // The same after it arrived: the card stays where it is (a virtual list does not move it twice).
    await open(kind);
    await widen("a-0", "299px");
    await rest();
    await move("ArrowRight");
    near(seen.at(-1).left, 317, `${kind} wide neighbour`);
    await widen("a-0", "");
    seen = await trace(30);
    near(seen.at(-1).left, 130, `${kind} shrinks after`);
    assert.ok(seen.slice(2).every(s => Math.abs(s.x - 8) <= 1), `${kind} shrinks after: ${seen.map(s => Math.round(s.x))}`);

    // The focused card grows on the way.
    await move("ArrowRight", 45, { 4: () => widen("a-2", "299px") });
    approach(seen.map(s => s.x), 8, `${kind} grows`);
    arrived(seen, `${kind} grows`);
    await widen("a-2", "");
    await rest();

    // The focused card leaves the document on the way: no error, the box ends and snaps again.
    await move("ArrowRight", 30, { 4: () => page.evaluate(() => document.getElementById("a-3").remove()) });
    assert.equal(await page.evaluate(() => [...document.querySelectorAll("[data-kiln-scroll]")].map(box => box.style.scrollSnapType).join("")), "", `${kind} removed`);

    // A finger, the wheel and the scroll bar take over at once and keep what they did.
    for (const [hand, take] of [
      ["finger", () => page.locator("#host").dispatchEvent("touchstart")],
      ["wheel", () => page.locator("#host").dispatchEvent("wheel")],
      ["scroll bar", () => page.evaluate(() => document.getElementById("a").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })))],
    ]) {
      await open(kind);
      await press("ArrowRight");
      await press("ArrowRight");
      const before = (await trace(6)).at(-1).left;
      await take();
      seen = await trace(30);
      // Where the browser snaps to from there is its business; it does not go on to 260 and not back to the start.
      assert.ok(seen.every(s => Math.abs(s.left - seen.at(-1).left) <= 1), `${kind} ${hand}: still moving, ${seen.map(s => Math.round(s.left))}`);
      assert.ok(before > 20 && before < 240 && seen.at(-1).left >= 129 && seen.at(-1).left <= 261, `${kind} ${hand}: from ${before} to ${seen.at(-1).left}`);
      assert.equal(seen.at(-1).snap, "", `${kind} ${hand}: scroll-snap-type is back`);
    }

    // A real drag of the scroll bar of the rows while they move.
    await open(kind);
    await press("ArrowDown");
    await trace(5);
    const bar = await page.evaluate(() => { const r = document.getElementById("rows").getBoundingClientRect(); return { x: r.right - 5, y: r.top + 40 }; });
    await page.mouse.move(bar.x, bar.y);
    await page.mouse.down();
    await page.mouse.move(bar.x, bar.y + 90, { steps: 5 });
    await page.mouse.up();
    // The browser animates the bar on its own clock.
    await page.waitForTimeout(700);
    await rest(5);
    seen = await trace(30);
    assert.ok(seen.every(s => Math.abs(s.top - seen.at(-1).top) <= 1), `${kind} drag: ${seen.map(s => Math.round(s.top))}`);
    assert.ok(Math.abs(seen.at(-1).top - 272) > 40, `${kind} drag: the hand wins over the focus, ${seen.at(-1).top}`);
  }

  // KILN-98: a key held for 4 s, with repeats every 3 and every 6 frames, towards items which were
  // not there when it began. The limit of a move counts from the last goal, so no frame makes the rest
  // of the way at once and the move does not end between the repeats.
  for (const kind of ["Plain", "Virtual"]) {
    for (const [key, pitch] of [["ArrowRight", 130], ["ArrowDown", 272]]) {
      for (const every of [3, 6]) {
        await open(kind);
        const keys = Array.from({ length: 90 }, (_, i) => String(i));
        await page.evaluate(({ horizontal, keys }) => (horizontal ? window.setCards : window.setRows)(keys),
          { horizontal: key === "ArrowRight", keys: key === "ArrowRight" ? keys : keys.map(k => "r" + k) });
        if (key === "ArrowDown") await page.evaluate(() => document.querySelector("button").focus());
        await rest(10);
        const at = () => page.evaluate(horizontal => horizontal
          ? document.activeElement.closest('[data-kiln-scroll="x"]').scrollLeft
          : document.getElementById("rows").scrollTop, key === "ArrowRight");
        const seen = [await at()];
        let repeats = 0;
        for (let i = 0; i < 250; i++) {
          if (i % every === 0) {
            await page.keyboard.down(key);
            repeats++;
          }
          await tick();
          seen.push(await at());
        }
        await page.keyboard.up(key);
        for (let i = 0; i < 60; i++) {
          await tick();
          seen.push(await at());
        }
        const name = `${kind} ${key} held, every ${every} frames`;
        approach(seen, repeats * pitch, name);
        // Once up to speed, a repeat brings `pitch` px in `every` frames.
        const speed = pitch / every;
        const moving = steps(seen).slice(30, 250);
        assert.ok(moving.every(step => step >= speed * 0.3 && step <= speed * 2), `${name}: ${moving.map(Math.round)}`);
      }
    }
  }

  // Scrolling which is not Kiln's, around a Kiln screen: the rest of the way is made and nothing is replaced.
  await open("Plain");
  await page.evaluate(() => { document.getElementById("above").style.height = "600px"; });
  await press("ArrowDown");
  let seen = await trace(45);
  approach(seen.map(s => s.top), 272, "inside a host");
  near(seen.at(-1).y, 32, "inside a host y");
  const inside = await page.evaluate(() => {
    const card = document.activeElement.getBoundingClientRect(), host = document.getElementById("host").getBoundingClientRect();
    return { top: card.top - host.top, bottom: host.bottom - card.bottom, host: document.getElementById("host").scrollTop };
  });
  assert.ok(inside.host > 0 && inside.top >= -1 && inside.bottom >= -1, `the host shows the card: ${JSON.stringify(inside)}`);

  // A screen without a Kiln container: `scrollIntoView`, as before (KILN-33/4).
  await open("Bare");
  for (const id of ["b1", "b2", "b3"]) {
    await press("ArrowRight");
    await rest(3);
    const at = await look();
    assert.equal(at.id, id);
    assert.ok(at.y >= -1 && at.y + 200 <= 501, `${id} is in sight: ${at.y}, host ${at.host}`);
  }
  assert.ok((await look()).host > 0, "the host scrolled");
  assert.deepEqual(errors, []);
  console.log("follow: ok");
} finally {
  await browser?.close();
  await vite.close();
  for (const directory of [root, project]) rmSync(directory, { recursive: true, force: true });
}
