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
import { createKilnKeyBindings, getDomVirtualList, restoreDomVirtualRowBack } from "@plasma-media/kiln-runtime-web";
(window as any).list = getDomVirtualList;
(window as any).restore = restoreDomVirtualRowBack;
(window as any).keyBindings = createKilnKeyBindings;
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
  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}`, { timeout: 120_000 });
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

  // KILN-67: what a controlled field shows. The same steps run on the compiled Kotlin.
  cases.fields = async () => {
    const contract = JSON.parse(readFileSync(new URL("../spec/input/controlled-scenarios.json", import.meta.url), "utf8"));
    assert.equal(contract.version, 1);
    for (const { id, steps } of contract.scenarios) {
      await show(contract.screen, { label: null, rows: ["row"] });
      let start = 0;
      for (const [i, step] of steps.entries()) {
        const label = `${id} step ${i + 1}`;
        const field = page.locator("#" + step.field);
        await field.focus();
        if (step.select) await field.evaluate((element, [from, to]) => element.setSelectionRange(from, to), step.select);
        if (step.clear) { await page.keyboard.press("ControlOrMeta+A"); await page.keyboard.press("Backspace"); }
        if (step.type) await page.keyboard.insertText(step.type);
        if (step.submit) await page.keyboard.press("Enter");
        if (step.outside !== undefined) await set({ label: step.outside });
        await frames();
        for (const [name, text] of Object.entries(step.text ?? {})) assert.equal(await page.locator("#" + name).inputValue(), text, `${label}: ${name}`);
        if (step.caret !== undefined) assert.deepEqual(await field.evaluate(e => [e.selectionStart, e.selectionEnd]), [step.caret, step.caret], `${label}: caret`);
        if (step.seen) { const trace = await seen(); assert.deepEqual(trace.slice(start), step.seen, label); start = trace.length; }
      }
    }
  };

  // A rejected letter of a composed word goes at once; an accepted word is not touched.
  cases.composition = async () => {
    await show("Fields", { label: null, rows: ["row"] });
    const ime = await page.context().newCDPSession(page);
    const compose = async text => {
      await ime.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
      await frames();
    };
    const shows = async (field, value, label) => assert.equal(await page.locator("#" + field).inputValue(), value, `${field}: ${label}`);
    await page.locator("#cut").focus();
    await compose("ab");
    // Still composed: the next text of the keyboard replaces the word.
    await compose("abc");
    await shows("cut", "abc", "accepted");
    await compose("abcd");
    await shows("cut", "abc", "rejected");
    // The word has ended: what the keyboard composes now is new, and is rejected alone.
    await compose("e");
    await shows("cut", "abc", "the next letter");
    await page.keyboard.press("Backspace");
    await shows("cut", "ab", "Backspace");
    await page.locator("#upper").focus();
    await compose("a");
    await compose("b");
    await shows("upper", "AB", "transformed letter by letter");
    // A change from outside does not wait.
    await page.locator("#left").focus();
    await compose("ab");
    await set({ label: "other" });
    assert.equal(await page.locator("#left").inputValue(), "other", "outside change while composing");
    await ime.detach();
    // A handler which throws leaves no rejected text behind.
    await show("Fields", { label: null, rows: ["row"] });
    await page.evaluate(() => window.set({ onLoaded: () => { throw new Error("handler"); } }));
    await page.locator("#told").focus();
    await page.keyboard.insertText("ab");
    await frames();
    assert.equal(await page.locator("#told").inputValue(), "", "after a handler which throws");
    assert.ok(errors.splice(0).some(message => message.includes("handler")), "the error is not swallowed");
  };

  // KILN-68: effects of props. The same steps run on the compiled Kotlin.
  cases.effectProps = async () => {
    const contract = JSON.parse(readFileSync(new URL("../spec/effects/prop-scenarios.json", import.meta.url), "utf8"));
    assert.equal(contract.version, 1);
    for (const { id, steps } of contract.scenarios) {
      await show(contract.screen, { label: "one", shown: true, rows: ["r"] });
      const text = {};
      let start = 0;
      for (const [i, step] of steps.entries()) {
        const label = `${id} step ${i + 1}`;
        if (step.click) await page.locator("#" + step.click).evaluate(element => element.click());
        if (step.field) await page.locator("#" + step.field).fill(step.type);
        if (step.outside !== undefined) await set({ label: step.outside });
        if (step.shown !== undefined) await set({ shown: step.shown });
        // Longer than the content of `Show` takes to leave.
        await page.waitForTimeout(400);
        const trace = await seen();
        const told = {};
        for (const line of trace.slice(start)) {
          const tag = line.split(" ")[0];
          if (!contract.unordered.includes(tag)) (told[tag] ??= []).push(line);
        }
        start = trace.length;
        assert.deepEqual(told, step.seen, label);
        for (const [name, value] of Object.entries(step.text)) if (value === null) delete text[name]; else text[name] = value;
        assert.deepEqual(await page.evaluate(() => Object.fromEntries([...document.querySelectorAll("input")].map(e => [e.id, e.value]))), text, label);
      }
    }
  };

  // KILN-68/69: the order of effects. The same steps run on the compiled Kotlin.
  cases.effectOrder = async () => {
    const read = name => JSON.parse(readFileSync(new URL("../spec/effects/" + name, import.meta.url), "utf8"));
    const shared = read("order-scenarios.json"), differences = read("order-differences.json");
    assert.equal(shared.version, 2);
    assert.equal(differences.version, 1);
    for (const { screen, steps, web } of [...shared.scenarios, ...differences.scenarios]) {
      await show(screen, {});
      let start = 0;
      for (const [i, step] of (steps ?? web).entries()) {
        const label = `${screen} step ${i + 1}`;
        if (step.click) await page.locator("#" + step.click).evaluate(element => element.click());
        await frames();
        const trace = await seen();
        assert.deepEqual(trace.slice(start), step.seen, label);
        start = trace.length;
        for (const [name, value] of Object.entries(step.text ?? {})) assert.equal(await page.locator("#" + name).inputValue(), value, `${label}: ${name}`);
      }
      errors.splice(0);
    }
  };

  // KILN-71: the first press on a screen with an initial focus clicks, with nothing moved before it.
  cases.initialFocusOk = async () => {
    await show("Menu", { grouped: true, label: null, shown: true });
    await page.waitForFunction(() => document.activeElement?.id === "a");
    await page.keyboard.press("Enter");
    await frames();
    expect((await seen()).join() === "click a", `initialFocusOk: the first Enter gave ${(await seen()).join() || "nothing"}`);
  };

  // KILN-70: «retry» while a memo still throws keeps the fallback and the focus. Compose: CompiledBehaviourTest.
  cases.memoRetry = async () => {
    await show("MemoRetry", {});
    await page.locator("#reset").focus();
    for (let press = 1; press <= 3; press++) {
      await page.keyboard.press("Enter");
      await frames();
      assert.equal(await page.locator("#caught").count(), 1, `memoRetry: fallback after press ${press}`);
      assert.equal(await page.evaluate(() => document.activeElement?.id), "reset", `memoRetry: focus after press ${press}`);
    }
    await page.locator("#two").evaluate(element => element.click());
    await frames();
    assert.equal(await page.locator("#second").inputValue(), "v2!");
    assert.equal(await page.locator("#caught").count(), 0);
    errors.splice(0);
  };

  cases.keys = async () => {
    const contract = JSON.parse(readFileSync(new URL("../spec/focus/key-scenarios.json", import.meta.url), "utf8"));
    assert.equal(contract.version, 1);
    await page.clock.install();
    for (const { id, steps } of contract.scenarios) {
      await show(contract.screen, { shown: true });
      await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 250));
      let start = 0;
      for (const [i, step] of steps.entries()) {
        if (step.focusTo) await page.locator("#" + step.focusTo).focus();
        if (step.wait) await page.clock.runFor(step.wait);
        if (step.leave) await page.evaluate(() => window.set({ shown: false }));
        if (step.down || step.up) {
          const key = step.down ?? step.up;
          const mods = step.mods ?? [];
          if (key.startsWith("Media")) {
            await page.evaluate(({ key, down, repeat, mods }) => {
              (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", {
                key, repeat, bubbles: true, cancelable: true,
                ctrlKey: mods.includes("Control"), altKey: mods.includes("Alt"), metaKey: mods.includes("Meta"),
              }));
            }, { key, down: !!step.down, repeat: !!step.repeat, mods });
          } else {
            for (const mod of mods) await page.keyboard.down(mod);
            await page.keyboard[step.down ? "down" : "up"](key);
            for (const mod of mods) await page.keyboard.up(mod);
          }
        }
        await page.clock.runFor(32);
        const label = `${id} step ${i + 1}`;
        if (step.seen) {
          const trace = await seen();
          assert.deepEqual(trace.slice(start), step.seen, label);
          start = trace.length;
        }
        if (step.focus) assert.equal(await page.evaluate(() => document.activeElement?.id), step.focus, label);
      }
      await page.clock.resume();
    }
  };

  // KILN-58: what the focus reaches. The same steps run on the compiled Kotlin.
  cases.reach = async () => {
    const contract = JSON.parse(readFileSync(new URL("../spec/focus/reach-scenarios.json", import.meta.url), "utf8"));
    assert.equal(contract.version, 1);
    const far = Array.from({ length: 40 }, (_, i) => "i" + i);
    for (const scenario of contract.scenarios) {
      await show(scenario.screen, { items: far, start: scenario.start ?? "go", entry: "i30", mode: scenario.mode ?? "auto" });
      await page.waitForTimeout(300);
      // A press which the previous screen left is over.
      await page.keyboard.up("Enter");
      await page.evaluate(() => { window.seen.length = 0; });
      let start = 0;
      for (const [i, step] of scenario.steps.entries()) {
        const label = `${scenario.id} step ${i + 1}`;
        if (step.focusTo) await page.locator("#" + step.focusTo).focus();
        if (step.listTo !== undefined) await page.evaluate(to => { document.getElementById("list").scrollLeft = to * 120; }, step.listTo);
        if (step.down) await page.keyboard.down(step.down);
        if (step.up) await page.keyboard.up(step.up);
        await page.waitForTimeout(step.wait ?? 50);
        if (step.seen) {
          const trace = await seen();
          expect(JSON.stringify(trace.slice(start)) === JSON.stringify(step.seen), `${label}: seen ${trace.slice(start)}`);
          start = trace.length;
        }
        if (step.focus) {
          const id = await page.evaluate(() => document.activeElement?.id);
          expect(id === step.focus, `${label}: focus ${id}`);
        }
        for (const [name, side] of [["left", "left"], ["height", "height"]]) {
          for (const [id, expected] of Object.entries(step[name] ?? {})) {
            const actual = await page.evaluate(([id, side]) => document.getElementById(id)?.getBoundingClientRect()[side], [id, side]);
            expect(Math.abs(actual - expected) <= 1, `${label}: ${side} of ${id} ${actual}`);
          }
        }
      }
    }
  };

  // KILN-63: a spatial group in scrolling containers. The same steps run on the compiled Kotlin.
  cases.spatial = async () => {
    const contract = JSON.parse(readFileSync(new URL("../spec/focus/spatial-scenarios.json", import.meta.url), "utf8"));
    assert.equal(contract.version, 1);
    const count = n => Array.from({ length: n }, (_, i) => String(i));
    const rows = { Sheet: count(6), Grid: count(4), Nest: count(3), Clip: count(6) };
    // Whether no ancestor cuts anything off the focused element.
    const whole = () => page.evaluate(() => {
      const element = document.activeElement;
      const box = element.getBoundingClientRect();
      for (let at = element.parentElement; at && at !== document.body; at = at.parentElement) {
        if (getComputedStyle(at).overflowX === "visible") continue;
        const view = at.getBoundingClientRect();
        // A transform may stick out of the container by a tenth of the element.
        if (box.top < view.top - 3 || box.bottom > view.bottom + 3 || box.left < view.left - 6 || box.right > view.right + 6) return false;
      }
      return true;
    });
    for (const scenario of contract.scenarios) {
      await show(scenario.screen, { rows: rows[scenario.screen] ?? [], mode: scenario.mode ?? "auto" });
      await page.waitForTimeout(300);
      for (const [i, step] of scenario.steps.entries()) {
        const label = `${scenario.id} step ${i + 1}`;
        if (step.press) await page.keyboard.press(step.press);
        // A key which is down already repeats.
        if (step.hold) await page.keyboard.down(step.hold);
        if (step.release) await page.keyboard.up(step.release);
        await page.waitForTimeout(scenario.quick ? 16 : 100);
        if (!step.focus) continue;
        const id = await page.evaluate(() => document.activeElement?.id);
        expect(id === step.focus, `${label}: focus ${id}, not ${step.focus}`);
        if (!scenario.quick && !scenario.hidden) expect(await whole(), `${label}: ${id} is cut off`);
      }
      await page.waitForTimeout(800);
      if (!scenario.hidden) expect(await whole(), `${scenario.id}: cut off at the end`);
    }
  };

  // No frame shows the list on the way: where it was, and where the focus puts it.
  cases.reachFrames = async () => {
    const far = Array.from({ length: 40 }, (_, i) => "i" + i);
    for (const mode of ["auto", "smooth"]) {
      await show("Far", { items: far, start: "go", entry: "i30", mode });
      await page.waitForTimeout(300);
      await page.evaluate(() => {
        window.frames_ = [];
        window.framesDone_ = false;
        const until = performance.now() + 15000;
        let still = 0;
        const read = () => {
          const list = document.getElementById("list");
          const shown = [...list.querySelectorAll("button")].some(b => {
            const r = b.getBoundingClientRect();
            return r.right > 0 && r.left < 500;
          });
          window.frames_.push([Math.round(list.scrollLeft), shown]);
          // Until it stands at the place: a busy machine may need more frames than an idle one.
          still = list.scrollLeft >= 3219.5 ? still + 1 : 0;
          if (still < 30 && performance.now() < until) requestAnimationFrame(read);
          else window.framesDone_ = true;
        };
        requestAnimationFrame(read);
      });
      await page.keyboard.press("ArrowDown");
      await page.waitForFunction(() => window.framesDone_, null, { timeout: 30000 });
      const trace = await page.evaluate(() => window.frames_);
      const places = [...new Set(trace.map(([at]) => at))];
      expect(trace.every(([, shown]) => shown), `reach frames ${mode}: a frame with a blank list`);
      expect(places.at(-1) === 3220 && (mode === "smooth" || places.length === 2), `reach frames ${mode}: ${places}`);
    }
  };

  cases.keysTizen = async () => {
    await show("Tint", { on: false, label: "plain" });
    const trace = await page.evaluate(() => {
      const seen = [];
      window.tizen = { tvinputdevice: {
        registerKey: name => seen.push("register " + name),
        unregisterKey: name => seen.push("unregister " + name),
      } };
      const keys = window.keyBindings({ MediaPlayPause: [[85], 10252, "media"], Enter: [[23], 13] }, "tizen");
      const scope = { live: () => true, dialog: () => undefined };
      const free = keys.hook(() => { seen.push("lower"); return false; }, 0, scope, ["MediaPlayPause"]);
      const owner = keys.hook(event => {
        seen.push([event.key, event.repeat, Object.keys(event).sort().join()].join(":"));
        return true;
      }, 1, scope, ["MediaPlayPause"]);
      const send = (type, code, repeat = false) => seen.push(!document.body.dispatchEvent(new KeyboardEvent(type, {
        key: "Unidentified", keyCode: code, repeat, bubbles: true, cancelable: true,
      })));
      send("keydown", 10009);
      send("keydown", 447);
      send("keydown", 10252);
      owner();
      send("keydown", 10252, true);
      free();
      send("keyup", 10252);
      send("keydown", 10252);
      delete window.tizen;
      return seen;
    });
    assert.deepEqual(trace, [
      "register MediaPlayPause", false, false,
      "MediaPlayPause:false:key,preventDefault,repeat", true,
      true, "unregister MediaPlayPause", true, false,
    ]);
  };

  // KILN-64: a combination is delivered to nothing and nothing about it is cancelled.
  cases.keyCombinations = async () => {
    await show("Tint", { on: false, label: "plain" });
    const trace = await page.evaluate(() => {
      const seen = [];
      const keys = window.keyBindings({ "5": [[12], 53, "editor"], "@": [[77], 0, "editor"], Enter: [[23], 13],
        MediaPlay: [[126], 415, "media"] }, "web");
      const button = document.body.appendChild(document.createElement("button"));
      button.focus();
      const scope = { live: () => true, dialog: () => undefined };
      const take = event => { seen.push("hook " + event.key + (event.repeat ? " repeat" : "")); return true; };
      const hold = () => keys.hook(take, 0, scope, []);
      const offButton = keys.button(button, {
        down: () => event => seen.push("down " + event.key), up: () => event => seen.push("up " + event.key),
      }, []);
      let remove = hold();
      /** Whether Kiln cancelled the default action. */
      const send = (type, key, init = {}) => {
        const stopped = !button.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...init }));
        if (stopped) seen.push("stopped " + type + " " + key);
      };
      const press = (key, init) => { send("keydown", key, init); send("keyup", key, init); };
      const part = name => seen.push("# " + name);
      part("combinations");
      for (const modifier of ["ctrlKey", "altKey", "metaKey"]) { press("5", { [modifier]: true }); press("Enter", { [modifier]: true }); }
      part("modifier keys");
      press("Control", { ctrlKey: true }); press("Alt", { altKey: true }); press("Meta", { metaKey: true });
      part("shift");
      press("5", { shiftKey: true });
      part("AltGr");
      press("@", { ctrlKey: true, altKey: true, modifierAltGraph: true });
      press("@", { modifierAltGraph: true });
      part("AltGr with Meta, AltGr with a named key, Ctrl+Alt");
      press("@", { metaKey: true, modifierAltGraph: true });
      press("Enter", { ctrlKey: true, altKey: true, modifierAltGraph: true });
      press("@", { ctrlKey: true, altKey: true });
      part("media");
      press("MediaPlay", { ctrlKey: true });
      part("the owner of a plain press");
      send("keydown", "5"); send("keydown", "5", { repeat: true, ctrlKey: true }); send("keyup", "5", { ctrlKey: true });
      part("plain press on the button, Ctrl later");
      remove();
      send("keydown", "5"); send("keydown", "5", { repeat: true, ctrlKey: true }); send("keyup", "5", { ctrlKey: true });
      part("the listeners stay for a held combination");
      remove = hold();
      send("keydown", "5", { ctrlKey: true });
      remove(); offButton();
      remove = hold();
      send("keydown", "5", { repeat: true }); send("keyup", "5");
      press("5");
      part("a lost release");
      send("keydown", "5", { metaKey: true });
      press("5");
      send("keydown", "5", { ctrlKey: true });
      window.dispatchEvent(new Event("blur"));
      send("keydown", "5", { repeat: true });
      remove();
      button.remove();
      return seen;
    });
    const taken = key => ["hook " + key, "stopped keydown " + key, "stopped keyup " + key];
    assert.deepEqual(trace, [
      "# combinations",
      "# modifier keys",
      "# shift", ...taken("5"),
      "# AltGr", ...taken("@"), ...taken("@"),
      "# AltGr with Meta, AltGr with a named key, Ctrl+Alt",
      "# media", ...taken("MediaPlay"),
      "# the owner of a plain press", "hook 5", "stopped keydown 5", "hook 5 repeat", "stopped keydown 5", "stopped keyup 5",
      "# plain press on the button, Ctrl later", "down 5", "down 5", "up 5",
      "# the listeners stay for a held combination", ...taken("5"),
      "# a lost release", ...taken("5"),
      // After the window lost the focus nothing is known of the press.
      "hook 5 repeat", "stopped keydown 5",
    ]);
  };

  cases.keysNoListeners = async () => {
    const added = await page.evaluate(() => {
      const add = document.addEventListener;
      const events = [];
      document.addEventListener = function (type, ...args) {
        if (type === "keydown" || type === "keyup") events.push(type);
        return add.call(this, type, ...args);
      };
      try {
        window.show("Tint", { on: false, label: "plain" });
      } finally {
        document.addEventListener = add;
      }
      return events;
    });
    assert.deepEqual(added, []);
  };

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
  // Every programmatic scroll of the page: a smooth one is moved by the runtime itself (KILN-89).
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
      // One movement: the browser is asked for none of its own, and the list never stands on the way.
      // The first frame only starts the clock of the move (KILN-92).
      const way = seen.slice(2, seen.findIndex(x => goal - x <= 5));
      expect(!scrolls.includes("smooth") && way.every((x, i) => x > seen[i + 1]), `${label}: stops on the way ${seen}`);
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
  // The content leaves by a timer of 200 ms, and a loaded machine can miss it: the scenario then starts anew.
  // A real defect fails every time.
  cases.leaving = async () => {
    const before = failures.length;
    for (let attempt = 1; attempt <= 5; attempt++) {
      failures.length = before;
      await leaving();
      if (failures.length === before) return;
      console.log(`leaving, attempt ${attempt}: ${failures.at(-1)}`);
    }
  };
  const leaving = async () => {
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
    // Two frames may pass before the first step of the transition; a leaver already gone fails below.
    await page.waitForFunction(() => !(document.getElementById("leaver")?.getBoundingClientRect().width === 200), null, { timeout: 30_000 })
      .catch(() => {});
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

  // KILN-56: `onContextMenu` — once, when the hold time passes; that press clicks nothing.
  const menuProps = grouped => ({ grouped, label: "on", shown: true });
  const open = async grouped => {
    await show("Menu", menuProps(grouped));
    // A press which the previous screen left is over.
    await page.keyboard.up("Enter");
    await page.evaluate(() => document.getElementById("a").focus());
    await page.evaluate(() => { window.seen.length = 0; });
  };
  const wait = ms => page.waitForTimeout(ms);
  const got = async () => (await seen()).join();
  const focusedId = () => page.evaluate(() => document.activeElement?.id ?? "");
  cases.menuHold = async () => {
    for (const grouped of [true, false]) {
      for (const key of ["Enter", "Space"]) {
        const label = `menu, ${grouped ? "group" : "no group"}, ${key}`;
        await open(grouped);
        await page.keyboard.down(key);
        await wait(300);
        expect(await got() === "", `${label}: before the time ${await got()}`);
        await wait(350);
        expect(await got() === "menu", `${label}: held ${await got()}`);
        await frames();
        expect(await focusedId() === "d", `${label}: the dialog has no focus, ${await focusedId()}`);
        // The key is still down and repeats into the button of the dialog.
        await page.keyboard.down(key);
        await page.keyboard.down(key);
        await page.keyboard.up(key);
        await wait(50);
        expect(await got() === "menu", `${label}: the release pressed something, ${await got()}`);
        // The next press is an ordinary one.
        await page.keyboard.press(key);
        await wait(50);
        expect(await got() === "menu,click d", `${label}: the next press ${await got()}`);
      }
      await open(grouped);
      await page.keyboard.down("Enter");
      await wait(100);
      expect(await got() === "", `menu: click before the release, ${await got()}`);
      await page.keyboard.up("Enter");
      await wait(600);
      expect(await got() === "click a", `menu: short press ${await got()}`);
    }
    // A button without the handler clicks on the press, as before.
    await open(true);
    await page.evaluate(() => document.getElementById("b").focus());
    await page.keyboard.down("Enter");
    await wait(20);
    expect(await got() === "click b", `menu: a plain button waits, ${await got()}`);
    await page.keyboard.up("Enter");
  };
  cases.menuCancel = async () => {
    const cancels = {
      arrow: () => page.keyboard.press("ArrowRight"),
      back: () => page.keyboard.press("Escape"),
      focus: () => page.evaluate(() => document.getElementById("b").focus()),
      disabled: () => set({ label: "off" }),
      unmounted: () => set({ shown: false }),
      window: () => page.evaluate(() => window.dispatchEvent(new Event("blur"))),
    };
    for (const grouped of [true, false]) {
      for (const [name, cancel] of Object.entries(cancels)) {
        await open(grouped);
        await page.keyboard.down("Enter");
        await wait(100);
        await cancel();
        await wait(550);
        await page.keyboard.up("Enter");
        await wait(50);
        expect(await got() === "", `menu cancelled by ${name}${grouped ? " in a group" : ""}: ${await got()}`);
      }
    }
    // Where the leaving content of a `Show` is inert, nothing is called.
    await open(false);
    await page.keyboard.down("Enter");
    await page.evaluate(() => { document.getElementById("a").setAttribute("data-kiln-leaving", ""); });
    await wait(600);
    await page.keyboard.up("Enter");
    expect(await got() === "", `menu of a leaving button: ${await got()}`);
  };
  cases.menuKeys = async () => {
    await page.evaluate(() => {
      window.menus = [];
      window.addEventListener("contextmenu", event => window.menus.push(event), { capture: true });
    });
    const prevented = () => page.evaluate(() => window.menus.splice(0).map(event => event.defaultPrevented).join());
    for (const grouped of [true, false]) {
      for (const key of ["ContextMenu", "Shift+F10"]) {
        await open(grouped);
        await page.keyboard.press(key);
        await wait(100);
        expect(await got() === "menu", `${key}: ${await got()}`);
      }
      await open(grouped);
      await prevented();
      await page.click("#a", { button: "right" });
      await wait(600);
      expect(await got() === "menu", `right button: ${await got()}`);
      const suppressed = await prevented();
      expect(suppressed === "true", `right button: the browser menu, ${suppressed}`);
      await open(grouped);
      await page.click("#b", { button: "right" });
      await wait(50);
      expect(await got() === "" && await prevented() === "false", `right button on a plain button: ${await got()}`);
      // The click of the mouse stays at its release, however long it is held.
      await open(grouped);
      const box = await page.locator("#a").boundingBox();
      await page.mouse.move(box.x + 10, box.y + 10);
      await page.mouse.down();
      await wait(650);
      expect(await got() === "", `held mouse button: ${await got()}`);
      await page.mouse.up();
      await wait(50);
      expect(await got() === "click a", `mouse click: ${await got()}`);
      await open(grouped);
      await set({ label: "off" });
      await page.click("#a", { button: "right", force: true });
      await wait(50);
      expect(await got() === "", `right button on a disabled button: ${await got()}`);
    }
    expect(await page.evaluate(() => getComputedStyle(document.getElementById("a")).userSelect) === "none",
      "a long touch would select text");
  };
  // Real touches, and the events of a browser which sends no `contextmenu` for a long touch (iOS).
  cases.menuTouch = async () => {
    const context = await browser.newContext({ viewport: { width: 960, height: 540 }, hasTouch: true });
    const phone = await context.newPage();
    phone.on("pageerror", error => errors.push(error.message));
    await phone.goto(page.url(), { timeout: 120_000 });
    await phone.waitForFunction(() => window.show);
    const client = await context.newCDPSession(phone);
    const read = async () => (await phone.evaluate(() => window.seen)).join();
    for (const grouped of [true, false]) {
      const start = async () => {
        await phone.evaluate(props => window.show("Menu", props), menuProps(grouped));
        await phone.waitForSelector("#a");
        await phone.waitForTimeout(50);
        const box = await phone.locator("#a").boundingBox();
        return { x: box.x + 10, y: box.y + 10 };
      };
      const touch = (type, at) => client.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
      let at = await start();
      await touch("touchStart", at);
      await phone.waitForTimeout(900);
      expect(await read() === "menu", `long touch: ${await read()}`);
      await touch("touchEnd");
      await phone.waitForTimeout(200);
      expect(await read() === "menu", `long touch, lifted: ${await read()}`);
      at = await start();
      await touch("touchStart", at);
      await touch("touchEnd");
      await phone.waitForTimeout(700);
      expect(await read() === "click a", `tap: ${await read()}`);
      at = await start();
      await touch("touchStart", at);
      await touch("touchMove", { x: at.x + 40, y: at.y });
      await phone.waitForTimeout(700);
      await touch("touchEnd");
      expect((await read()).includes("menu") === false, `touch which moved: ${await read()}`);
      // Without `contextmenu` of the browser: the timer; then the click which the browser makes of the finger.
      for (const native of [false, true]) {
        await start();
        await phone.evaluate(native => {
          const card = document.getElementById("a");
          const options = { pointerType: "touch", pointerId: 7, isPrimary: true, bubbles: true, cancelable: true };
          card.dispatchEvent(new PointerEvent("pointerdown", options));
          if (native) card.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        }, native);
        await phone.waitForTimeout(700);
        await phone.evaluate(() => {
          const card = document.getElementById("a");
          card.dispatchEvent(new PointerEvent("pointerup", { pointerType: "touch", pointerId: 7, bubbles: true }));
          (document.getElementById("d") ?? card).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
        });
        await phone.waitForTimeout(50);
        expect(await read() === "menu", `synthetic long touch, contextmenu ${native}: ${await read()}`);
      }
    }
    await context.close();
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
