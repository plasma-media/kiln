// KILN-95: what a change of the window of a web VirtualList reaches, and what stays alive in it.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const { default: solid } = await load("@solidjs/vite-plugin");
const project = fileURLToPath(new URL("kiln95-project/", import.meta.url));
const build = fileURLToPath(new URL("build/", app));
mkdirSync(build, { recursive: true });
const root = mkdtempSync(join(build, "virtual-list-"));
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<style>body { margin: 0 }</style><div id="app"></div><script type="module" src="/main.tsx"></script>`);
writeFileSync(join(root, "main.tsx"), `
import { render } from "@solidjs/web";
import { screens } from "virtual:kiln/screens";
import { events } from "./kiln-web/dom/logic/state/log.mjs";
const Screen = Object.entries(screens).find(([key]) => key.endsWith("#WindowAudit"))![1] as any;
Object.assign(window, { events });
render(() => <Screen />, document.getElementById("app")!);
`);

// The memos of the primitives are counted while they are alive and each time they run.
const counted = {
  name: "count-memos", enforce: "pre",
  transform(code, id) {
    if (!id.endsWith("dom/ui-primitives.tsx")) return;
    assert.match(code, /createMemo, /);
    return code.replace("createMemo, ", "createMemo as solidMemo, ") + `
function createMemo(compute, options) {
  const count = globalThis.__memos ??= { alive: 0, made: 0, runs: 0 };
  count.alive++;
  count.made++;
  onCleanup(() => { count.alive--; });
  return solidMemo(previous => { count.runs++; return compute(previous); }, options);
}
`;
  },
};

const vite = await createServer({
  root, configFile: false, logLevel: "error", cacheDir: join(root, ".vite"),
  plugins: [kiln({ config: join(project, "kiln.config.json"), out: "kiln-web", platform: "web" }), counted, solid()],
  server: { host: "127.0.0.1", port: 0, fs: { allow: [searchForWorkspaceRoot(root), project] } },
});
let browser;
try {
  await vite.listen();
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const url = `http://127.0.0.1:${vite.httpServer.address().port}/`;
  const settle = () => page.evaluate(async () => {
    for (let i = 0; i < 3; i++) await new Promise(resolve => requestAnimationFrame(resolve));
  });
  const take = () => page.evaluate(() => window.events.splice(0));
  const open = async () => {
    await page.goto(url, { timeout: 120_000 });
    await page.locator("#fixed-n0").waitFor({ state: "attached", timeout: 120_000 });
    await settle();
    await take();
  };
  const scroll = async (id, top) => {
    await page.locator("#" + id).evaluate((element, top) => { element.scrollTop = top; }, top);
    await settle();
  };
  // Focus places the card itself, over several frames: nothing else moves while it does.
  const focus = async id => {
    await page.locator("#" + id).focus();
    await page.waitForTimeout(600);
  };
  const click = async id => {
    await page.locator("#" + id).evaluate(element => element.click());
    await settle();
  };
  // The cards of a list as the page has them: key, shown index and title, in the order of the nodes.
  const shown = (id = "window") => page.locator(`#${id} [data-kiln-item-key]`).evaluateAll(nodes => nodes.map(node =>
    node.dataset.kilnItemKey + ":" + [...node.querySelectorAll("span")].map(span => span.textContent).join(":")));
  const failures = [];
  const expect = async (name, act, events, cards) => {
    await open();
    await act();
    const got = (await take()).filter(event => !event.startsWith("measured.")).sort();
    try {
      assert.deepEqual(got, [...events].sort(), name + ": events");
      if (cards) assert.deepEqual(await shown(), cards, name + ": cards");
    } catch (error) {
      failures.push(`${name}: ${JSON.stringify(got)} ${JSON.stringify(await shown())}`);
    }
  };

  await expect("scroll by one card", () => scroll("window", 32),
    ["title.n3", "index.n3", "effect.n3=N3", "cleanup.n0", "visible.n1-n2-n3", "anchor.n1.0"],
    ["n1:N1:1", "n2:N2:2", "n3:N3:3"]);
  await expect("scroll inside the window", async () => { await scroll("window", 32); await take(); await scroll("window", 40); },
    ["visible.n1-n2-n3-n4", "title.n4", "index.n4", "effect.n4=N4", "anchor.n1.-8"]);
  await expect("scroll with the same keys", async () => { await scroll("window", 8); await take(); await scroll("window", 16); },
    ["anchor.n0.-16"]);
  await expect("insert in the middle", () => click("insert"),
    ["title.x", "index.x", "effect.x=X", "index.n1", "cleanup.n2", "visible.n0-x-n1"],
    ["n0:N0:0", "x:X:1", "n1:N1:2"]);
  await expect("reorder", () => click("swap"), ["index.n1", "index.n2", "visible.n0-n2-n1"], ["n0:N0:0", "n2:N2:1", "n1:N1:2"]);
  await expect("remove", () => click("drop"),
    ["title.n3", "index.n3", "effect.n3=N3", "index.n2", "cleanup.n1", "visible.n0-n2-n3"],
    ["n0:N0:0", "n2:N2:1", "n3:N3:2"]);
  await expect("a new object", () => click("rename"), ["title.n1", "index.n1", "effect.n1=N1!"], ["n0:N0:0", "n1:N1!:1", "n2:N2:2"]);
  await expect("the same objects", () => click("same"), []);
  await expect("focus inside", async () => { await focus("fixed-n1"); await take(); await focus("fixed-n2"); }, []);
  await expect("a kept focus far from the window", async () => {
    await focus("fixed-n1");
    await take();
    await scroll("window", 320);
    assert.equal(await page.locator('#window [data-kiln-item-key="n1"]').getAttribute("data-kiln-retained"), "true");
    assert.equal(await page.locator('#window [data-kiln-item-key="n1"]').evaluate(node => node.style.top), "32px");
  }, ["title.n10", "index.n10", "effect.n10=N10", "title.n11", "index.n11", "effect.n11=N11", "title.n12", "index.n12",
    "effect.n12=N12", "cleanup.n0", "cleanup.n2", "visible.n1-n10-n11-n12", "anchor.n10.0"]);

  await open();
  const rest = () => page.locator('#measured [data-kiln-spacer="after"]').evaluate(node => parseFloat(node.style.minHeight));
  const space = await rest();
  await click("grow");
  const late = await take();
  try {
    assert.equal(await page.locator("#measured-n0").evaluate(node => Math.round(node.getBoundingClientRect().height)), 48);
    // The same three cards are in view: the measurement moves only what is after them.
    assert.equal(await rest(), space, "late measurement: spacer");
    assert.deepEqual(late.filter(event => /^(title|index|effect)\./.test(event)), [], "late measurement: cards");
    assert.deepEqual(late.filter(event => event.includes("visible")), [], "late measurement: visible");
  } catch (error) {
    failures.push("late measurement: " + JSON.stringify(late));
  }

  // A card which stays gets no write at all: not its wrapper's style, not its attributes, not its text.
  await open();
  await page.evaluate(() => {
    const stayed = [...document.querySelectorAll("#window [data-kiln-item-key]")].slice(1);
    window.__writes = [];
    const observer = new MutationObserver(records => {
      for (const record of records) window.__writes.push(record.type + " " + (record.attributeName ?? ""));
    });
    for (const node of stayed) observer.observe(node, { attributes: true, childList: true, characterData: true, subtree: true });
  });
  await scroll("window", 32);
  const writes = await page.evaluate(() => window.__writes);
  if (writes.length) failures.push("writes to cards which stayed: " + JSON.stringify(writes));

  // KILN-98: the end is near when the last item in view, not one of `overscan`, is `prefetch` from
  // the last one. 20 cards of 32 in a box of 96: the 17th comes into view past 416.
  await open();
  await click("reach");
  await take();
  const ended = async top => {
    await scroll("ending", top);
    return (await take()).filter(event => event === "ending.end");
  };
  const early = await ended(400), near = await ended(420), again = await ended(440);
  if (early.length || near.length !== 1 || again.length) failures.push("end: " + JSON.stringify({ early, near, again }));

  // KILN-98: the defaults are those of Compose. Three cards are in view, two more are kept after
  // them, and each of the 15 others is guessed to be 100 long.
  const plain = await page.locator("#plain").evaluate(list => ({
    cards: list.querySelectorAll("[data-kiln-item-key]").length,
    after: parseFloat(list.querySelector('[data-kiln-spacer="after"]').style.minHeight),
  }));
  if (plain.cards !== 5 || plain.after !== 1500) failures.push("defaults: " + JSON.stringify(plain));

  // 1000 items pass through: what lives in the list is what its window needs.
  await open();
  const alive = () => page.evaluate(() => ({ ...window.__memos }));
  const before = await alive();
  await page.locator("#window").evaluate(async element => {
    for (let i = 1; i <= 1000; i++) {
      element.scrollTop = i * 32;
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
  });
  await settle();
  const after = await alive();
  assert.equal((await shown()).length, 3);
  assert.equal((await shown())[0], "n1000:N1000:1000");
  if (after.alive !== before.alive) failures.push(`live memos ${before.alive} -> ${after.alive} after 1000 cards`);
  if (errors.length) failures.push("browser errors: " + errors.join(", "));
  console.log("KILN-95 web memos", JSON.stringify({ before, after }));
  assert.deepEqual(failures, [], "\n" + failures.join("\n"));
  console.log("virtual-list: ok");
} finally {
  await browser?.close();
  await vite.close();
  rmSync(root, { recursive: true, force: true });
}
