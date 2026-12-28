// PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright node conformance/review-kiln-08b-r1.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = new URL("../fixtures/web-app/", import.meta.url);
const require = createRequire(new URL("package.json", root));
const { createServer } = await import(require.resolve("vite"));
const probePath = "/review-kiln-08b-r1-client.mjs";
const vite = await createServer({
  root: fileURLToPath(root),
  server: { host: "127.0.0.1", port: 0, hmr: false },
  plugins: [{
    name: "kiln-review-probe",
    resolveId(id) {
      if (id === probePath) return id;
    },
    load(id) {
      if (id !== probePath) return;
      return `
        import { createComponent, createSignal, flush, onCleanup } from "solid-js";
        import { render } from "@solidjs/web";
        import { Loading, Errored, VirtualList, useQuery } from "/build/kiln/dom/dom/ui-primitives.tsx";

        const mount = (component, props) => render(() => createComponent(component, props), document.querySelector("#app"));
        const element = (tag, text) => Object.assign(document.createElement(tag), {textContent: text});

        export function loading() {
          const [pending, setPending] = createSignal(false);
          let cleaned = 0;
          const dispose = mount(Loading, {
            get when() { return pending(); },
            fallback: element("p", "pending"),
            get children() {
              onCleanup(() => cleaned++);
              return element("button", "loaded");
            }
          });
          const button = document.querySelector("button");
          button.focus();
          setPending(true);
          flush();
          const result = {cleaned, sameNode: button === document.querySelector("button"), focused: button === document.activeElement};
          dispose();
          return result;
        }

        export function errored() {
          const [error, setError] = createSignal("boom");
          const dispose = mount(Errored, {
            get error() { return error(); },
            get children() { return element("p", "loaded"); },
            fallback(message, reset) {
              const button = element("button", message);
              button.onclick = reset;
              return button;
            }
          });
          document.querySelector("button").click();
          flush();
          setError(null);
          flush();
          setError("boom");
          flush();
          const text = document.querySelector("#app").textContent;
          dispose();
          return text;
        }

        export function virtual(itemWidth) {
          const cleaned = mount(VirtualList, {
            id: "probe-list",
            items: Array.from({length: 20}, (_, i) => String(i)),
            keyed: value => value,
            direction: "horizontal",
            itemSize: 100,
            overscan: 0,
            prefetch: 0,
            get children() {
              return item => {
                const button = element("button", item());
                button.style.width = itemWidth + "px";
                return button;
              };
            }
          });
          const list = document.querySelector("#probe-list");
          list.style.width = "200px";
          list.style.overflowAnchor = "none";
          return {list, cleaned};
        }

        export function query() {
          const requests = [];
          const aborted = [];
          const [key, setKey] = createSignal("ru");
          function Screen() {
            useQuery({
              get queryKey() { return ["review", key()]; },
              queryFn(signal) {
                const locale = key();
                requests.push(locale);
                return new Promise((_, reject) => signal.addEventListener("abort", () => {
                  aborted.push(locale);
                  reject(signal.reason);
                }, {once: true}));
              }
            });
            return element("div", "mounted");
          }
          const dispose = mount(Screen, {});
          setKey("en");
          flush();
          return {requests, aborted, dispose};
        }
      `;
    },
  }],
});
await vite.listen();

let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.setDefaultTimeout(60_000);
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  await page.goto(origin, { timeout: 120_000 });
  await page.waitForFunction(() => document.querySelector("#poster"));
  const results = await page.evaluate(async path => {
    document.querySelector("#app").replaceChildren();
    const probe = await import(path);
    const loading = probe.loading();
    const errored = probe.errored();
    const fixed = probe.virtual(40);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const virtualWidth = fixed.list.querySelector("[data-kiln-item-key]").getBoundingClientRect().width;
    fixed.cleaned();
    const {list, cleaned} = probe.virtual(100);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const item = list.querySelector("[data-kiln-item-key]");
    const button = item.querySelector("button");
    button.focus();
    const layout = {width: list.clientWidth, scrollWidth: list.scrollWidth,
      css: list.getAttribute("style"), keys: [...list.querySelectorAll("[data-kiln-item-key]")].map(node => node.dataset.kilnItemKey)};
    list.scrollLeft = 900;
    const requestedScroll = list.scrollLeft;
    list.dispatchEvent(new Event("scroll"));
    await new Promise(resolve => requestAnimationFrame(resolve));
    const retained = {sameNode: item.isConnected, scroll: list.scrollLeft, offset: Math.round(item.getBoundingClientRect().x - list.getBoundingClientRect().x + list.scrollLeft)};
    cleaned();
    const query = probe.query();
    await new Promise(resolve => setTimeout(resolve, 30));
    query.dispose();
    return {loading, errored, virtualWidth, layout, requestedScroll, retained, query: {requests: query.requests, aborted: query.aborted}};
  }, probePath);
  console.log(JSON.stringify(results, null, 2));
  // Observed defects. Reverse these assertions when the production behavior is fixed.
  assert.deepEqual(results.loading, { cleaned: 1, sameNode: true, focused: true });
  assert.equal(results.errored, "loaded");
  assert.equal(results.virtualWidth, 40);
  assert.equal(results.layout.width, 200);
  assert.equal(results.layout.scrollWidth, 200);
  assert.deepEqual(results.layout.keys, ["0", "1"]);
  assert.equal(results.requestedScroll, 0);
  assert.deepEqual(results.query, { requests: ["ru"], aborted: ["ru"] });
} finally {
  await browser?.close();
  await vite.close();
}
