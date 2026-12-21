import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const fixtures = JSON.parse(await readFile(new URL("fixtures.json", import.meta.url), "utf8"));
const browser = await chromium.launch();
try {
  const cases = {};
  for (const { name, viewport, root, probes = [] } of fixtures) {
    const [width, height] = viewport;
    const page = await browser.newPage({ viewport: { width, height } });
    try {
      cases[name] = await page.evaluate(({ root, probes }) => {
        document.body.style.margin = "0";
        const nodes = new Map();
        function render({ id, style, children = [], intrinsic }) {
          const element = document.createElement("div");
          Object.assign(element.style, { display: "flex", boxSizing: "border-box" });
          for (const [key, value] of Object.entries(style)) element.style.setProperty(key, value);
          nodes.set(id, element);
          if (intrinsic) {
            const [width, height] = intrinsic;
            const leaf = document.createElement("div");
            leaf.style.cssText = `width:${width}px;height:${height}px;flex:none`;
            element.append(leaf);
          }
          element.append(...children.map(render));
          return element;
        }
        document.body.append(render(root));
        const rects = Object.fromEntries([...nodes].map(([id, element]) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return [id, [x, y, width, height]];
        }));
        const hidden = [...nodes].filter(([, element]) => element.getClientRects().length === 0).map(([id]) => id);
        const hits = probes.map(([x, y]) => {
          const hit = document.elementFromPoint(x, y);
          return [...nodes].reverse().find(([, node]) => node.contains(hit))?.[0] ?? null;
        });
        return { rects, ...(hidden.length ? { hidden } : {}), ...(probes.length ? { hits } : {}) };
      }, { root, probes });
    } finally {
      await page.close();
    }
  }
  const output = JSON.stringify({ chromium: browser.version(), cases }, null, 2) + "\n";
  const path = new URL("chromium.golden.json", import.meta.url);
  if (process.argv.includes("--check")) {
    if (await readFile(path, "utf8") !== output) throw new Error("Chromium golden differs");
    console.log(`Verified ${fixtures.length} cases with Chromium ${browser.version()}`);
  } else {
    await writeFile(path, output);
  }
} finally {
  await browser.close();
}
