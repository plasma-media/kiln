// KILN-32 in Chromium through Vite: custom hooks, module state, context and the shared query cache of
// `conformance/hooks-project`. Robolectric runs the same project in CompiledHooksTest.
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

const root = fileURLToPath(new URL(".hooks-generated/", app));
const project = fileURLToPath(new URL("hooks-project/", import.meta.url));
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<style>#app { height: 100% }</style><div id="app"></div><script type="module" src="/main.tsx"></script>`);
writeFileSync(join(root, "main.tsx"), `import { render } from "@solidjs/web";
import { createSignal, useContext, Show } from "solid-js";
import { screens } from "virtual:kiln/screens";
import { ThemeContext } from "./kiln-web/dom/ui/state/theme.ts";

// The pages of a router are replaced by \`Show keyed\`, as \`RouteOutlet\` does it.
function Page(props: { path: string }) {
  return <p id={"page-" + props.path}>{useContext(ThemeContext)}</p>;
}
function Host() {
  const [path, setPath] = createSignal("first");
  return <ThemeContext value="host">
    <Show when={path()} keyed>{current => <Page path={current} />}</Show>
    <button id="next" onClick={() => setPath("next")} />
    <button id="back" onClick={() => setPath("first")} />
  </ThemeContext>;
}
const [file, name] = (location.hash.slice(1) || "Hooks").split(":");
const Screen = screens["screens/" + file + ".tsx#" + (name ?? file)] as any;
render(() => file === "Host" ? <Host /> : <Screen />, document.getElementById("app")!);
`);

const vite = await createServer({
  root, configFile: false, logLevel: "error",
  plugins: [kiln({ config: join(project, "kiln.config.json"), out: "kiln-web", platform: "web" }), solid()],
  server: { host: "127.0.0.1", port: 0, fs: { allow: [searchForWorkspaceRoot(root), project] } },
});
let browser;
try {
  await vite.listen();
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const open = async (hash, ready) => {
    await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/#${hash}`, { timeout: 120_000 });
    await page.reload();
    await page.waitForSelector(ready, { state: "attached" });
  };
  const is = async (id, expected) => {
    await page.waitForFunction(([id, expected]) => document.getElementById(id)?.textContent === expected, [id, expected], { timeout: 30_000 })
      .catch(async () => assert.fail(`#${id}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(
        await page.evaluate(id => document.getElementById(id)?.textContent, id))}; ${errors.join("; ")}`));
  };
  const click = id => page.evaluate(id => document.getElementById(id).click(), id);

  await open("Hooks", "#first");
  await is("first", "1");
  await is("second", "10");
  await is("chain", "3 6");
  await is("label", "start");
  await is("title", "title 7 title 8");
  await is("picked", "40 2");
  await click("pick");
  await is("picked", "41 7");
  await click("set-step");
  await is("picked", "41 70");
  await is("heading", "Главная other");
  await is("pages", "page 1");
  await click("more");
  await is("pages", "page 1, page 2");
  await click("add");
  await is("first", "2");
  await is("second", "10");
  await is("chain", "4 8");
  await is("label", "changed");
  await is("loads", "2");
  await click("toggle");
  await page.waitForFunction(() => ["a", "b"].every(name => Number(document.getElementById(`${name}-ticks`)?.textContent) >= 3));
  await click("toggle");
  await page.waitForSelector("#a-ticks", { state: "detached" });
  const pulses = () => page.evaluate(async () => (await import("/kiln-web/dom/logic/state/log.mjs")).lines.filter(line => line.endsWith("pulse")).length);
  const stopped = await pulses();
  assert.ok(stopped > 0);
  await page.waitForTimeout(400);
  assert.equal(await pulses(), stopped, "the timers of a hook died with their component");
  await open("Session", "#one");
  await is("background", "done");
  await is("one", "guest 1 0");
  await is("two", "guest 1 0");
  await is("summary", "guest 1/1");
  await click("visit");
  await is("one", "guest 2 1");
  await is("two", "guest 2 1");
  await is("summary", "guest 2/2");
  await click("set");
  await is("one", "guest 10 1");
  await click("rename");
  await is("one", "ann 11 1");
  await is("summary", "ann 11/11");
  await click("reset");
  await is("two", "ann 0 1");
  await click("kick");
  await is("saved", "1");
  await click("save");
  await is("saved", "2");
  await click("reset");
  await click("hide");
  await page.waitForSelector("#one", { state: "detached" });
  await click("visit");
  await is("two", "ann 1 2");
  await open("Context", "#outer");
  const all = ["outer", "shown", "for-a", "list-x", "overlay"];
  for (const id of all) await is(id, "light 1");
  await is("inner", "light 100");
  await is("both", "dark 1");
  await click("add-outer");
  for (const id of all) await is(id, "light 2");
  await is("inner", "light 100");
  await is("both", "dark 2");
  await click("add-inner");
  await is("inner", "light 101");
  await click("pair-add");
  await is("pair", "6");
  // The value of a live provider is not reactive in Solid.
  await click("relabel");
  await is("label-now", "second");
  await is("named", "first");
  await click("hide");
  await is("late", "first");

  await open("Context:Missing", "#error");
  const missing = () => page.evaluate(() => document.getElementById("error")?.textContent ?? "");
  assert.match(await missing(), /^Context has no provider above this read and no default value\./);
  await is("after", "1");
  assert.equal(await page.$("#orphan"), null);
  await click("reset");
  assert.match(await missing(), /^Context has no provider/);

  // A provider of the host, around the pages: navigation does not replace it.
  await open("Host", "#page-first");
  await is("page-first", "host");
  await click("next");
  await is("page-next", "host");
  await click("back");
  await is("page-first", "host");
  await open("Shared", "#left");
  const requests = () => page.evaluate(async () => (await import("/kiln-web/dom/logic/state/log.mjs")).lines.filter(line => line === "request").length);
  await is("left", "items 1");
  await is("right", "items 1");
  assert.equal(await requests(), 1, "one request for two readers");
  await click("publish");
  await is("left", "items 2");
  await is("right", "items 2");
  assert.equal(await requests(), 2);
  await click("patch");
  await is("left", "patched");
  await is("right", "patched");
  await click("cached");
  await is("read", "patched true");
  await click("fetch");
  await is("read", "fetched");
  await click("prefetch");
  await is("read", "prefetched");
  await click("hide");
  await page.waitForSelector("#left", { state: "detached" });
  await click("show");
  await is("left", "patched");
  assert.equal(await requests(), 2, "fresh: no new request");
  await click("close");
  await is("read", "patched none");
  await click("stale");
  await is("left", "items 2");
  await is("right", "items 2");
  assert.equal(await requests(), 3);
  await open("Options", "#called");
  await is("called", "plain 3");
  await is("variable", "local");
  await is("held", "plain 5");
  await is("pages", "plain page 7");
  await click("fetch");
  await is("read", "plain 9");
  await click("hidden");
  await is("read", "a none,b default,c d,e none");
  await click("load");
  await is("read", "plain 1,declared 2,maybe 3,none,nested,one,chosen");
  await open("Once", "#frozen");
  const tv = false;
  await is("frozen", `a 10 a! title 1 ${tv}`);
  await is("live", "a 10 0");
  await is("row", "row 10 10");
  await is("setups", "1");
  for (let i = 0; i < 3; i++) await click("tap");
  await is("live", "a 13 3");
  await is("row", "row 10 13");
  await is("taps", "3");
  await click("rename");
  await is("live", "b 13 3");
  await is("frozen", `a 10 a! title 1 ${tv}`);
  // Solid does not render a plain array again: it keeps what the body put into it.
  await is("kept", "if a");
  await is("setups", "1");
  await open("Once:Root", "#on");
  await click("flip");
  await is("on", "1");
  await is("choice", "0");
  assert.deepEqual(errors, []);
  console.log("hooks: ok");
} finally {
  await browser?.close();
  await vite.close();
  rmSync(root, { recursive: true, force: true });
}
