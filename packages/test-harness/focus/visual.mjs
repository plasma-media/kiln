import { readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { cascade, compileCss, emitCss, motion } from "../../css-compiler/src/index.ts";
import { readPixels } from "../paint.mjs";

export async function verifyFocusPaint(browser, domUrl) {
  const { tokens } = JSON.parse(await readFile(new URL("../../../spec/css/tokens-v2.json", import.meta.url), "utf8"));
  const theme = Object.fromEntries(Object.values(tokens).map(token => [token.css, token.value]));
  const source = await readFile(new URL("paint.css", import.meta.url), "utf8");
  const { ir, diagnostics } = compileCss([{ file: "focus/paint.module.css", source }], theme);
  assert.deepEqual(diagnostics, []);
  const className = ir.modules[0].classes.control;
  const normal = cascade(ir, { classes: [className] });
  const focused = cascade(ir, { classes: [className], states: ["focus-visible"] });
  const fixture = {
    focusedBackground: focused["background-color"].css,
    background: normal["background-color"].css,
    normal: normal["box-shadow"].css,
    focused: focused["box-shadow"].css,
    duration: motion(normal, []).transitions[0].durationMs,
    rect: [10, 10, 60, 40],
    points: [[9, 25], [10, 25], [11, 25], [12, 25], [70, 25]],
    pixels: {
      focused: [[255,255,255,255], [244,243,248,255], [244,243,248,255], [100,100,122,255], [255,255,255,255]],
      normal: [[255,255,255,255], [36,36,47,255], [36,36,47,255], [36,36,47,255], [255,255,255,255]],
    },
  };
  const path = new URL("paint.json", import.meta.url);
  const output = JSON.stringify(fixture, null, 2) + "\n";
  if (process.argv.includes("--write-paint")) await writeFile(path, output);
  assert.equal(await readFile(path, "utf8"), output, "Focus paint fixture differs from cascade");
  const page = await browser.newPage({ viewport: { width: 200, height: 100 } });
  try {
    await page.addStyleTag({ content: emitCss(ir) + "button { outline: none; border: 0; }" });
    await page.evaluate(async ({ domUrl, className }) => {
      const { createDomFocus } = await import(domUrl);
      const id = "page/row/control/button";
      const element = document.createElement("button");
      element.className = className;
      element.style.cssText = "position:absolute;left:10px;top:10px;width:60px;height:40px";
      document.body.append(element);
      const host = createDomFocus(document.body,
        { row: { route: "page", scope: "page", kind: "shelf", targets: [id], edges: {} } },
        [{ id, zone: "row", rect: [10, 10, 60, 40] }], "page");
      host.register(id, element);
      getComputedStyle(element).backgroundColor;
      window.focusPaint = { element, host, id };
    }, { domUrl, className });
    for (const mode of ["focused", "normal"]) {
      const state = await page.evaluate(async mode => {
        const { element, host, id } = window.focusPaint;
        if (mode === "focused") host.controller.request(id);
        else host.controller.pointerMove(id);
        getComputedStyle(element).backgroundColor;
        const animation = element.getAnimations()[0];
        if (!animation) throw new Error("Expected CSS transition");
        animation.finish();
        await animation.finished;
        const { x, y, width, height } = element.getBoundingClientRect();
        return { rect: [x, y, width, height], focus: document.activeElement === element,
          visible: element.hasAttribute("data-kiln-focus-visible") };
      }, mode);
      assert.deepEqual(state, { rect: fixture.rect, focus: true, visible: mode === "focused" });
      assert.deepEqual(await readPixels(page, fixture.points), fixture.pixels[mode]);
    }
  } finally {
    await page.close();
  }
  console.log("Focus paint: CSS transition, fixed bounds and five pixel probes on entry and exit");
}
