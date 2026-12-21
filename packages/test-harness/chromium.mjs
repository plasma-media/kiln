import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const fixtures = JSON.parse(await readFile(new URL("fixtures.json", import.meta.url), "utf8"));
const fonts = await Promise.all(["regular", "medium", "semibold", "bold"].map(async (name, index) => {
  const path = new URL(`../runtime-compose/src/main/assets/inter/inter_${name}.ttf`, import.meta.url);
  const base64 = (await readFile(path)).toString("base64");
  return `@font-face {font-family: Inter; font-weight: ${400 + index * 100};
    src: url(data:font/ttf;base64,${base64}) format("truetype");}`;
}));
function hasText(node) {
  return node.text !== undefined || (node.children ?? []).some(hasText);
}
const browser = await chromium.launch();
try {
  const cases = {};
  for (const { name, viewport, root, probes = [] } of fixtures) {
    const [width, height] = viewport;
    const page = await browser.newPage({ viewport: { width, height } });
    try {
      if (hasText(root)) await page.addStyleTag({ content: fonts.join("\n") });
      cases[name] = await page.evaluate(async ({ root, probes }) => {
        document.body.style.margin = "0";
        const nodes = new Map();
        const baselines = new Map();
        function render({ id, style, children = [], intrinsic, text }) {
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
          if (text) {
            Object.assign(element.style, { fontFamily: "Inter", fontSynthesis: "style",
              fontSize: `${text.size}px`, lineHeight: `${text.lineHeight}px`, fontWeight: text.weight,
              letterSpacing: `${text.letterSpacing ?? 0}px`, whiteSpace: text.whiteSpace,
              textAlign: text.align, textOverflow: text.ellipsis ? "ellipsis" : "clip" });
            if (text.maxLines) Object.assign(element.style, {
              display: "-webkit-box", webkitBoxOrient: "vertical", webkitLineClamp: String(text.maxLines),
            });
            const marker = document.createElement("span");
            marker.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
            element.append(marker, document.createTextNode(text.value));
            baselines.set(id, marker);
          }
          element.append(...children.map(render));
          return element;
        }
        document.body.append(render(root));
        if (baselines.size) await document.fonts.ready;
        const baseline = Object.fromEntries([...baselines].map(([id, marker]) =>
          [id, marker.getBoundingClientRect().top - nodes.get(id).getBoundingClientRect().top]));
        const rects = Object.fromEntries([...nodes].map(([id, element]) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return [id, [x, y, width, height]];
        }));
        const hidden = [...nodes].filter(([, element]) => element.getClientRects().length === 0).map(([id]) => id);
        const hits = probes.map(([x, y]) => {
          const hit = document.elementFromPoint(x, y);
          return [...nodes].reverse().find(([, node]) => node.contains(hit))?.[0] ?? null;
        });
        return { rects, ...(baselines.size ? { baseline } : {}), ...(hidden.length ? { hidden } : {}), ...(probes.length ? { hits } : {}) };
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
