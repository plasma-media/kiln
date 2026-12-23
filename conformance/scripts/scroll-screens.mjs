// The screens of the scroll tests: real TSX sources for both targets. Compose compiles them with
// generate-compiled-scroll.mjs, Chromium with conformance/scroll.mjs.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const aligns = ["none", "start", "center", "end"];
/** `list` and `column` are VirtualList, `scroll` is Scroll with direct children. */
export const kinds = ["list", "column", "scroll"];

const capitalized = value => value[0].toUpperCase() + value.slice(1);
export const screenName = (kind, align) => capitalized(kind) + capitalized(align);

function screen(kind, align) {
  const name = screenName(kind, align);
  const vertical = kind === "column";
  const box = vertical ? "column" : "row";
  const axis = vertical ? "Y" : "X";
  const classes = `class={[s.${box}, { [s.pad${axis}]: props.pad, [s.snap${axis}]: ${align !== "none"} }]}`;
  const size = vertical ? "Tall" : "Wide";
  const item = `<button id={x()} class={[s.${size.toLowerCase()}, s.${align}, { [s.long${size}]: x() === props.long }]} />`;
  const list = kind === "scroll"
    ? `<div id="c" ${classes.replace("class={[", "class={[s.scroller, ")}><For each={props.items} keyed={(x: string) => x}>{(x) => ${item}}</For></div>`
    : `<VirtualList id="c" direction="${vertical ? "vertical" : "horizontal"}" ${classes} items={props.items} keyed={(x: string) => x} ` +
      `estimatedItemSize={120} overscan={8} prefetch={8}>{(x) => ${item}}</VirtualList>`;
  return [
    `import { For, VirtualList } from "@plasma-media/kiln";`,
    `import s from "./Scroll.module.css";`,
    `export function ${name}(props: { items: string[]; long: string; pad: boolean }) {`,
    `  return ${list};`,
    "}",
    "",
  ].join("\n");
}

// A row inside a column: each has its own align and padding, and neither may reach the other.
const nested = (name, outer, inner) => [
  `import { VirtualList } from "@plasma-media/kiln";`,
  `import s from "./Scroll.module.css";`,
  `export function ${name}(props: { rows: string[]; items: string[] }) {`,
  `  return <VirtualList id="outer" direction="vertical" class={[s.column, ${outer.container}]} items={props.rows} ` +
    `keyed={(r: string) => r} estimatedItemSize={120} overscan={8} prefetch={8}>{(r) =>`,
  `    <div class={[s.block, s.${outer.align}]}>`,
  `      <VirtualList id={r()} direction="horizontal" class={[s.row, ${inner.container}]} items={props.items} ` +
    `keyed={(x: string) => x} estimatedItemSize={120} overscan={8} prefetch={8}>{(x) =>`,
  `        <button id={r() + x()} class={[s.wide, s.${inner.align}]} />`,
  `      }</VirtualList>`,
  `    </div>`,
  `  }</VirtualList>;`,
  "}",
  "",
].join("\n");

export const nestedScreens = {
  // The rows of a home screen: both axes snap to the start (`rowsInColumn` of scroll.cases.json).
  NestedSnap: nested("NestedSnap", { container: "s.snapY", align: "start" }, { container: "s.snapX", align: "start" }),
  // Outer center with padding, inner start without.
  Nested: nested("Nested", { container: "s.padY, s.snapY", align: "center" }, { container: "s.snapX", align: "start" }),
  // The outer column declares nothing: rule 1, not the value of the row and not the system pivot.
  NestedPlain: nested("NestedPlain", { container: "s.column", align: "none" }, { container: "s.padX, s.snapX", align: "start" }),
};

// The focused card grows while its neighbour shrinks, as cards of a media row do.
export const growAligns = ["none", "start"];
const grow = align => {
  const name = screenName("grow", align);
  return [
    `import { VirtualList } from "@plasma-media/kiln";`,
    `import s from "./Scroll.module.css";`,
    `export function ${name}(props: { items: string[]; long: string; pad: boolean }) {`,
    `  return <VirtualList id="c" direction="horizontal" class={[s.row, { [s.padX]: props.pad, [s.snapX]: ${align !== "none"} }]} items={props.items} ` +
      `keyed={(x: string) => x} estimatedItemSize={120} overscan={8} prefetch={8}>{(x) => <button id={x()} class={[s.wide, s.grow, s.${align}]} />}</VirtualList>;`,
    "}",
    "",
  ].join("\n");
};

const css = `
.row { display: flex; width: 500px; height: 100px; }
.scroller { overflow-x: auto; }
.column { width: 500px; height: 500px; flex-direction: column; }
.snapX { scroll-snap-type: x mandatory; }
.snapY { scroll-snap-type: y mandatory; }
.padX { scroll-padding: 0 40px 0 100px; }
.padY { scroll-padding: 100px 0 40px 0; }
.wide { width: 120px; height: 100px; flex-shrink: 0; }
.tall { width: 100px; height: 120px; flex-shrink: 0; }
.longWide { width: 700px; }
.longTall { height: 700px; }
.none { scroll-snap-align: none; }
.start { scroll-snap-align: start; }
.center { scroll-snap-align: center; }
.end { scroll-snap-align: end; }
.block { width: 500px; height: 120px; flex-shrink: 0; }
.grow { transition: width 200ms linear; }
.grow:focus { width: 300px; }
`;

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

/** A whole Kiln project: `kiln.config.json`, `tsconfig.json` and the screens. */
export function writeScrollScreens(directory) {
  const screens = join(directory, "src/screens");
  mkdirSync(screens, { recursive: true });
  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", module: "ESNext", moduleResolution: "Bundler", jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repoRoot, "core/api/index.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repoRoot, "core/api/jsx-runtime.d.ts")] },
    },
    include: ["src/**/*", join(repoRoot, "core/api/css.d.ts")],
  }));
  writeFileSync(join(directory, "kiln.config.json"), JSON.stringify({
    version: 1, sourceRoot: "src", tsconfig: "tsconfig.json", outDir: "out",
  }));
  for (const kind of kinds) {
    for (const align of aligns) writeFileSync(join(screens, `${screenName(kind, align)}.tsx`), screen(kind, align));
  }
  for (const align of growAligns) writeFileSync(join(screens, `${screenName("grow", align)}.tsx`), grow(align));
  for (const [name, source] of Object.entries(nestedScreens)) writeFileSync(join(screens, `${name}.tsx`), source);
  writeFileSync(join(screens, "Scroll.module.css"), css);
}
