// Chromium reference of the conditional CSS cases: `node variants.mjs` writes it, `--check` compares.
// Every case runs in an iframe, whose width `@media` sees and which may be fractional.
import { capture } from "./screenshot.mjs";
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { cases } from "./variants.cases.mjs";

const golden = new URL("variants.golden.json", import.meta.url);
const height = 400;
const scale = 2;
// The same reset as the DOM target (`ui-defaults.css`), for elements without authored styles.
const reset = `html, body { margin: 0; padding: 0; background: #ffffff }
:where(div, button) { display: flex; box-sizing: border-box; margin: 0; padding: 0; outline: none; font-family: Inter }
:where(input) { box-sizing: border-box; margin: 0; padding: 0; border: none; outline: none; background: none }
:where(p) { display: block; box-sizing: border-box; margin: 0; padding: 0; font-family: Inter }
:where(dialog) { display: flex; box-sizing: border-box; position: absolute; inset: 0; width: auto; height: auto; max-width: none; max-height: none; margin: 0; border: none; padding: 0; background: transparent; color: inherit; overflow: visible; }
:where(button) { font: inherit; color: inherit; background: none; border: none; text-align: left; appearance: none }`;

const fonts = (await Promise.all(["regular", "bold"].map(async (name, index) => {
  const data = await readFile(new URL(`../targets/compose/runtime/ui/src/main/assets/inter/inter_${name}.ttf`, import.meta.url));
  return `@font-face { font-family: Inter; font-weight: ${400 + index * 300};
    src: url(data:font/ttf;base64,${data.toString("base64")}) format("truetype") }`;
}))).join("\n");

/** `props.word` of the case being rendered. */
let word = "IIII";

function html(node) {
  if (node.tag === "VirtualList") {
    const inner = (node.itemChildren ?? []).map(html).join("");
    const items = Array.from({ length: node.count }, (_, i) => `<div id="i${i}" class="${node.item}">${inner}</div>`).join("");
    const direction = node.direction === "vertical" ? "; flex-direction: column" : "";
    return `<div id="${node.id}" class="${node.classes.join(" ")}" style="overflow: hidden${direction}">${items}</div>`;
  }
  if (node.each) return [0, 1, 2].map(i => html({ ...node, each: false, id: `i${i}` })).join("");
  if (node.tag === "Input") return `<input id="${node.id}" class="${node.classes.join(" ")}">`;
  const tag = node.tag === "Dialog" ? "dialog" : node.tag === "Button" ? "button" : node.tag === "Text" ? "p" : "div";
  const attributes = [node.id ? `id="${node.id}"` : "", `class="${node.classes.join(" ")}"`, node.tag === "Dialog" ? "open" : "",
    node.toggle ? `data-toggle="${node.toggle.join(" ")}"` : "",
    node.leaveWhenOn ? `data-leave="1"` : "",
    node.disabled ? "data-disabled" : ""].join(" ");
  // The words of `spaced`, as `{word} {word}` and `{word}\n{word}` in the compiled screen.
  const content = node.spaced === "both" ? `${word} ${word}` : node.spaced === "no" ? `${word}${word}`
    : node.spaced === "yes" ? `${word} ${word}` : node.title ?? (node.tag === "Text" ? word : "");
  return `<${tag} ${attributes}>${content}${(node.children ?? []).map(html).join("")}</${tag}>`;
}

const ids = node => [...(node.each ? ["i0", "i1", "i2"] : node.id ? [node.id] : []),
  ...Array.from({ length: node.count ?? 0 }, (_, i) => `i${i}`), ...(node.children ?? []).flatMap(ids),
  // A list of one item renders its content once, so that the ids inside stay unique.
  ...(node.count === 1 ? (node.itemChildren ?? []).flatMap(ids) : [])];

/**
 * Chromium rounds a fractional frame width to a whole pixel, so the reference of e.g. 599.5 px is
 * taken at 600 px with `min-width: 600px` raised: at 599.5 px that query does not match.
 */
function document_(testCase, width) {
  const whole = Math.ceil(width);
  const css = testCase.css.replaceAll(":leaving", ".kl").replace(/min-width: (\d+)px/g,
    (query, value) => Number(value) > width && Number(value) <= whole ? `min-width: ${whole + 1}px` : query);
  return `<!doctype html><meta charset="utf-8"><style>${fonts}\n${reset}\n${css}</style>${(word = testCase.word ?? "IIII", html(testCase.root))}`;
}

/** Colours of pixels, and which of `inks` occur inside each rectangle. */
async function readScreen(page, frame, points, regions) {
  const screenshot = (await capture(page.locator("iframe"), { animations: "allow" })).toString("base64");
  return frame.evaluate(async ({ screenshot, points, regions, scale }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${screenshot}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    const pixels = points.map(([x, y]) => Array.from(context.getImageData(x * scale, y * scale, 1, 1).data).slice(0, 3));
    const inks = regions.map(({ rect: [x, y, width, height], colours }) => {
      const data = context.getImageData(x * scale, y * scale, Math.max(1, width * scale), Math.max(1, height * scale)).data;
      return colours.map(colour => {
        const wanted = [1, 3, 5].map(at => Number.parseInt(colour.slice(at, at + 2), 16));
        for (let i = 0; i < data.length; i += 4) {
          if (wanted.every((value, channel) => Math.abs(data[i + channel] - value) <= 3)) return true;
        }
        return false;
      });
    });
    return { pixels, inks };
  }, { screenshot, points, regions, scale });
}

// `#00001a` is black at 0.8 opacity over `#000080`.
const inkColours = ["#ffffff", "#ffff00", "#00001a", "#ff0000", "#00ff00"];

async function run(browser, testCase) {
  const page = await browser.newPage({ viewport: { width: 1000, height }, deviceScaleFactor: scale });
  try {
    await page.setContent(`<!doctype html><style>body { margin: 0 } iframe { border: 0; display: block;
      height: ${height}px; width: 960px }</style><iframe></iframe>`);
    const frame = await (await page.$("iframe")).contentFrame();
    const load = async width => {
      await page.$eval("iframe", (element, width) => { element.style.width = `${width}px`; }, Math.ceil(width));
      await frame.setContent(document_(testCase, width));
      await frame.evaluate(async () => {
        document.addEventListener("mousedown", event => event.preventDefault());
        for (const element of document.querySelectorAll("[data-disabled]")) element.disabled = false;
        await document.fonts.ready;
      });
    };
    await load(testCase.steps[0].width);
    let loaded = testCase.steps[0].width;
    let on = false;
    let motion = null;
    const steps = [];
    for (const step of testCase.steps) {
      // Cases whose widths differ have no state: every width starts from a fresh document.
      if (step.width !== loaded) {
        await load(loaded = step.width);
        on = false;
      }
      await page.mouse.up();
      // Inside the frame and away from every element: hover does not clear outside it.
      await page.mouse.move(Math.ceil(step.width) - 5, height - 5);
      await frame.evaluate(() => document.activeElement?.blur());
      const next = Boolean(step.on);
      const changed = next !== on;
      on = next;
      if (changed || step.time !== undefined && !motion) {
        const running = await frame.evaluate(({ on }) => {
          for (const element of document.querySelectorAll("[data-toggle]")) {
            for (const name of element.dataset.toggle.split(" ")) element.classList.toggle(name, on);
          }
          for (const element of document.querySelectorAll("[data-leave]")) element.classList.toggle("kl", on);
          for (const element of document.querySelectorAll("[data-disabled]")) element.disabled = on;
          void document.body.offsetWidth;
          window.running = document.getAnimations();
          for (const animation of window.running) animation.pause();
          return window.running.length;
        }, { on });
        motion = running > 0 ? running : motion;
      }
      if (step.time !== undefined) {
        await frame.evaluate(time => { for (const animation of window.running) animation.currentTime = time; }, step.time);
      }
      for (const action of ["hover", "press"]) {
        if (!step[action]) continue;
        const bounds = await frame.locator(`#${step[action]}`).boundingBox();
        await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
        if (action === "press") await page.mouse.down();
      }
      if (step.focus) await frame.evaluate(id => document.getElementById(id).focus({ focusVisible: true }), step.focus);
      const measured = await frame.evaluate(ids => {
        const rects = {};
        const hidden = [];
        for (const id of ids) {
          const element = document.getElementById(id);
          if (!element.getClientRects().length) {
            hidden.push(id);
            continue;
          }
          const { x, y, width, height } = element.getBoundingClientRect();
          rects[id] = [x, y, width, height].map(value => Math.round(value * 100) / 100);
        }
        return { rects, hidden };
      }, ids(testCase.root));
      const points = (testCase.probes ?? []).map(([id, x, y]) => {
        // Probes are fixed places of the page: next to the element's box without its transform.
        const element = measured.rects[id] ?? [0, 0];
        return [Math.floor(element[0] + x), Math.floor(element[1] + y)];
      });
      const regions = (testCase.ink ?? []).map(({ id, from = 0, to = 1 }) => {
        const [x, y, width, height] = measured.rects[id];
        return { rect: [x + width * from, y, width * (to - from), height].map(Math.floor), colours: inkColours };
      });
      const { pixels, inks } = await readScreen(page, frame, points, regions);
      // The compiled Compose test replays the same steps from this file.
      steps.push({ step, ...measured, points, pixels, regions: regions.map(region => region.rect), inks });
    }
    const { originsOnly = [], skipRects = [], onMount = false, differsBy } = testCase;
    return { originsOnly, skipRects, onMount, differsBy, steps };
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch();
try {
  const result = { chromium: browser.version(), inkColours, cases: {} };
  for (const testCase of cases) result.cases[testCase.name] = await run(browser, testCase);
  const json = JSON.stringify(result, null, 1) + "\n";
  if (process.argv.includes("--check")) {
    if (json !== await readFile(golden, "utf8")) throw new Error("variants.golden.json differs from Chromium");
  } else {
    await writeFile(golden, json);
  }
} finally {
  await browser.close();
}
