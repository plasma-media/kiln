// KILN-33/4 in Chromium through Vite: compiled screens walked by the remote with no focus code in the application.
// CompiledRemoteTest walks the same screens with the same `remote.expected.json` on Android.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";
import { writeRemoteProject } from "./scripts/remote-screens.mjs";

const app = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", app));
const load = async name => import(require.resolve(name));
const { createServer, searchForWorkspaceRoot } = await load("vite");
const { kiln } = await load("@plasma-media/kiln-vite-plugin");
const solid = (await load("@solidjs/vite-plugin")).default;

const root = fileURLToPath(new URL(".remote-generated/", app));
// Under conformance, where `@plasma-media/kiln` resolves from.
const project = fileURLToPath(new URL(".remote-generated/", import.meta.url));
rmSync(root, { recursive: true, force: true });
rmSync(project, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
mkdirSync(project, { recursive: true });
writeRemoteProject(project);
writeFileSync(join(root, "index.html"), `<!doctype html><meta charset="utf-8">
<style>body { margin: 0; width: 960px; height: 540px; background: #000 }</style>
<style>#app { height: 100% }</style><div id="app"></div><script type="module" src="/main.tsx"></script>`);
// No key handling here: whatever moves the focus came with the compiled screen.
writeFileSync(join(root, "main.tsx"), `import { render } from "@solidjs/web";
import { screens } from "virtual:kiln/screens";

const rows = [..."abcdef"].map(row => ({ id: row, title: row,
  cards: Array.from({ length: 12 }, (_, i) => ({ id: row + (i + 1), title: row + (i + 1) })) }));
const name = location.hash.slice(1);
const Screen = screens[name] as any;
if (Screen) render(() => <Screen rows={rows} />, document.getElementById("app")!);
else document.getElementById("app")!.innerHTML = '<div style="height: 2000px"><input id="plain" value="abc"></div>';
`);

const vite = await createServer({
  // Removed with `root` above: every run starts from a cold cache.
  root, configFile: false, logLevel: "error", cacheDir: join(root, ".vite"),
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
  page.on("console", message => {
    // `VirtualList` itself writes its window from an effect and Solid says so; it did before the remote.
    if (["error", "warning"].includes(message.type()) && !message.text().startsWith("[EFFECT_RELAY_TEAR]")) errors.push(message.text());
  });
  const open = async hash => {
    await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/#${hash}`, { timeout: 120_000 });
    await page.reload();
    await page.waitForLoadState("networkidle");
    await settle();
  };
  const settle = () => page.waitForTimeout(150);
  const focused = () => page.evaluate(() => document.activeElement === document.body ? "" : document.activeElement.id);
  const keys = { left: "ArrowLeft", right: "ArrowRight", up: "ArrowUp", down: "ArrowDown", ok: "Enter", back: "Escape" };
  const press = async key => { await page.keyboard.press(key); await settle(); };
  const type = async (id, value) => {
    // Like `SetText` on Android, the text arrives without moving the focus.
    await page.evaluate(([id, value]) => {
      const input = document.getElementById(id);
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, [id, value]);
    await settle();
  };

  const expected = JSON.parse(readFileSync(new URL("remote.expected.json", import.meta.url), "utf8"));
  for (const [name, hash] of [["rows", "screens/Example.tsx#Example"], ["form", "Profile.tsx#Profile"], ["paths", "screens/Paths.tsx#Paths"]]) {
    await open(hash);
    const seen = [];
    for (const [action] of expected[name]) {
      if (action.startsWith("type ")) await type(...action.split(" ").slice(1));
      else if (action !== "open") await press(keys[action]);
      seen.push([action, await focused()]);
    }
    const lines = steps => steps.map((step, index) => `${index} ${step.join(" ")}`).join("\n");
    assert.equal(lines(seen), lines(expected[name]), `${name}; ${errors.join("; ")}`);
  }

  // Back closes the dialog through the screen's own handler and the focus returns.
  await open("Profile.tsx#Profile");
  await type("profile-name", "Ann");
  await type("profile-email", "a@b.c");
  await press("ArrowDown");
  await press("ArrowDown");
  await press("Enter");
  assert.equal(await focused(), "confirm-cancel");
  await press("Escape");
  assert.equal(await page.locator("dialog").count(), 0);
  assert.equal(await focused(), "profile-save");
  // With no dialog the handler refuses, and the browser keeps its Back.
  assert.equal(await page.evaluate(() => document.activeElement.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))), true);

  // The browser keeps its own: the caret in a field, Tab, the mouse.
  await press("ArrowUp");
  assert.equal(await focused(), "profile-email");
  await page.evaluate(() => document.getElementById("profile-email").setSelectionRange(2, 2));
  await press("ArrowLeft");
  assert.equal(await page.evaluate(() => document.getElementById("profile-email").selectionStart), 1);
  await press("Tab");
  assert.equal(await focused(), "profile-save");
  await press("Shift+Tab");
  assert.equal(await focused(), "profile-email");
  await page.click("#profile-name");
  await settle();
  assert.equal(await focused(), "profile-name");

  // Groups with nothing usable in them leave the arrows to the browser.
  await open("screens/Paths.tsx#Idle");
  assert.equal(await page.locator("#q1").count(), 1);
  assert.deepEqual(await page.evaluate(() => ["ArrowDown", "ArrowRight"].filter(key =>
    !document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })))), []);

  // A page without a single group is left alone.
  await open("plain");
  const prevented = await page.evaluate(() => ["ArrowDown", "Enter", "Escape"].filter(key =>
    !document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))));
  assert.deepEqual(prevented, []);
  assert.deepEqual(errors, []);
  console.log("remote: ok");
} finally {
  await browser?.close();
  await vite.close();
}
