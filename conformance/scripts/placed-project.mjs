// KILN-74: an absolute component root whose geometry its own state selects. Three screens: `Placed`, every
// geometry under every change of state; `Around`, what holds the root and what the root is; `Sources`, where
// the state comes from. `conformance/placed.mjs` has them in Chromium, CompiledPlacedRootTest holds Android to it.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** The root at rest; `position: absolute` goes with each. */
export const GEOMETRY = {
  autoX: "left: 0; right: 0; margin: auto; top: 2px; width: 40px; height: 16px",
  autoY: "top: 0; bottom: 0; margin: auto; left: 3px; width: 40px; height: 16px",
  autoXY: "inset: 0; margin: auto; width: 40px; height: 16px",
  near: "left: 7px; top: 5px; width: 40px; height: 16px",
  far: "right: 7px; bottom: 5px; width: 40px; height: 16px",
  percent: "left: 10%; top: 25%; width: 50%; height: 40%",
  between: "left: 5px; right: 9px; top: 3px; height: 16px",
  inset: "top: 4px; right: 6px; bottom: 8px; left: 10px",
  none: "width: 40px; height: 16px",
  content: "left: 4px; top: 6px",
  negative: "left: -10px; right: 0; margin: auto; top: -4px; width: 40px; height: 16px",
  margins: "left: 20px; top: 8px; margin-left: -8px; margin-top: 4px; width: 40px; height: 16px",
  ratio: "left: 6px; right: 6px; top: 2px; aspect-ratio: 4",
  bounded: "left: 0; right: 0; top: 0; margin: auto; min-width: 20%; max-width: 50%; height: 16px",
  wide: "left: 0; right: 0; top: 0; margin: auto; width: 130px; height: 16px",
  aligned: "top: 0; bottom: 0; left: 2px; width: 40px; height: 16px; align-self: center",
  padded: "left: 0; right: 0; top: 0; margin: auto; width: 50%; height: 16px; padding: 0 6px",
};

/** What the state of the component adds. */
export const STATES = {
  color: "background-color: #ff8800",
  move: "left: auto; right: 2px",
  narrow: "width: 40%",
  centred: "top: 0; right: 0; bottom: 0; left: 0; margin: auto",
  raised: "z-index: 2",
  hidden: "display: none",
  sized: "width: 44px; height: 12px",
  limited: "min-width: 30%; max-height: 10px",
};

const INNER = ".inner { width: 30px; height: 8px; background-color: #222222; }";
const CELL = "position: relative; width: 110px; height: 44px";

function placed() {
  const css = [".screen { display: flex; flex-direction: column; width: 960px; height: 760px; }",
    ".row { display: flex; flex-direction: row; }", `.cell { ${CELL}; }`, INNER];
  const components = [];
  const rows = [];
  for (const [geometry, rest] of Object.entries(GEOMETRY)) {
    const cells = [];
    for (const [state, change] of Object.entries(STATES)) {
      const name = `${geometry}_${state}`;
      // A ratio with a `min-` and a `max-` size of the other side is an error of the build.
      const added = geometry === "ratio" && state === "limited" ? "max-height: 25%" : change;
      css.push(`.${name} { position: absolute; ${rest}; background-color: #2288ff; }`, `.${name}On { ${added}; }`);
      components.push(`function C_${name}(props: { on: boolean }) {\n  return <div id="${name}" class={[s.${name}, ` +
        `{ [s.${name}On]: props.on }]}><div id="${name}_in" class={s.inner} /></div>;\n}`);
      cells.push(`<div class={s.cell}><C_${name} on={on()} /></div>`);
    }
    // A row of its own: one screen of all the cells is a method too large for the JVM.
    components.push(`function R_${geometry}(props: { on: boolean }) {\n  return <div class={s.row}>` +
      `${cells.join("").replaceAll("on={on()}", "on={props.on}")}</div>;\n}`);
    rows.push(`    <R_${geometry} on={on()} />`);
  }
  return { css, source: `${components.join("\n")}

export function Placed() {
  const [on, setOn] = createSignal(false);
  return <div class={s.screen}>
    <button id="go" class={s.go} onClick={() => setOn(!on())} />
${rows.join("\n")}
  </div>;
}
` , extra: [".go { width: 100px; height: 10px; }"] };
}

/** Geometry of the root in `Around`: one which needs the slot, moved and resized by the state. */
const AROUND = ".a { position: absolute; left: 0; right: 0; margin: auto; top: 2px; width: 40px; height: 16px; background-color: #2288ff; }\n" +
  ".b { left: auto; width: 50%; }";

export const HOLDERS = ["relative", "framed", "column", "rowed", "scrolled", "shown", "looped", "switched", "nested",
  "slotted", "listed", "fragment", "styled", "moving", "animated", "framing", "spanned", "labelled", "typed", "pictured", "drawn"];

function around() {
  const css = [".screen { display: flex; flex-direction: row; flex-wrap: wrap; width: 960px; height: 720px; }",
    `.relative { ${CELL}; }`, `.framed { ${CELL}; padding: 6px 10px; border: 3px solid #000000; }`,
    `.column { ${CELL}; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; }`,
    `.rowed { ${CELL}; display: flex; flex-direction: row; align-items: center; justify-content: center; }`,
    `.scrolled { ${CELL}; overflow-y: auto; }`, ".tall { height: 90px; }", `.list { ${CELL}; display: flex; }`,
    `.item { position: relative; width: 110px; height: 44px; }`, ".go { width: 100px; height: 20px; }",
    INNER, AROUND,
    ".stat { position: absolute; margin: auto; width: 40px; height: 16px; background-color: #2288ff; }",
    ".statOn { width: 60px; }",
    "@keyframes slide { from { width: 20px; } to { width: 60px; } }",
    ".play { animation: slide 1000ms linear forwards; }",
    ".t { transition: width 2000ms linear, left 2000ms linear; }",
    ".text { font-size: 10px; line-height: 12px; }", ".flex { display: flex; }"];
  const root = (id, extra = "") => `id="${id}" class={[s.a, { [s.b]: props.on }]}${extra}`;
  const inner = id => `<div id="${id}_in" class={s.inner} />`;
  const holder = (name, body) => `<div class={s.${name}}>${body}</div>`;
  const use = (component, extra = "") => `<${component} on={on()}${extra} />`;
  const components = [
    ...["relative", "framed", "column", "rowed", "shown", "looped", "switched"].map(name =>
      `function C_${name}(props: { on: boolean }) { return <div ${root(name)}>${inner(name)}</div>; }`),
    `function C_scrolled(props: { on: boolean }) { return <div ${root("scrolled")}>${inner("scrolled")}</div>; }`,
    `function Inner(props: { on: boolean }) { return <div ${root("nested")}>${inner("nested")}</div>; }`,
    `function C_nested(props: { on: boolean }) { return <Inner on={props.on} />; }`,
    `function C_slotted(props: { on: boolean; children?: Children }) { return <div ${root("slotted")}>{props.children}</div>; }`,
    `function C_listed(props: { on: boolean }) { return <div ${root("listed")}>${inner("listed")}</div>; }`,
    `function C_fragment(props: { on: boolean }) { return <><div ${root("fragment")}>${inner("fragment")}</div></>; }`,
    `function C_styled(props: { on: boolean; w: number }) { return <div ${root("styled", " style={{ width: `${props.w}px` }}")}>${inner("styled")}</div>; }`,
    `function C_moving(props: { on: boolean }) { return <div id="moving" class={[s.a, s.t, { [s.b]: props.on }]}>${inner("moving")}</div>; }`,
    `function C_animated(props: { on: boolean }) { return <div id="animated" class={[s.a, { [s.b]: props.on, [s.play]: props.on }]}>${inner("animated")}</div>; }`,
    `function C_framing(props: { on: boolean }) { return <div id="framing" class={[s.stat, { [s.statOn]: props.on }]}>${inner("framing")}</div>; }`,
    `function C_spanned(props: { on: boolean }) { return <div id="spanned" class={[s.a, s.flex, { [s.b]: props.on }]}><span class={s.text}>{String(1)}</span></div>; }`,
    `function C_labelled(props: { on: boolean }) { return <span id="labelled" class={[s.a, s.text, { [s.b]: props.on }]}>{String(2)}</span>; }`,
    `function C_typed(props: { on: boolean }) { return <input ${root("typed")} value="" />; }`,
    `function C_pictured(props: { on: boolean }) { return <img ${root("pictured")} src="/none.png" alt="" />; }`,
    `function C_drawn(props: { on: boolean }) { return <svg ${root("drawn")} viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="5" /></svg>; }`,
  ];
  const cells = {
    relative: holder("relative", use("C_relative")),
    framed: holder("framed", use("C_framed")),
    column: holder("column", use("C_column")),
    rowed: holder("rowed", use("C_rowed")),
    scrolled: holder("scrolled", `<div class={s.tall} />${use("C_scrolled")}`),
    shown: holder("relative", `<Show when={true}>${use("C_shown")}</Show>`),
    looped: holder("relative", `<For each={["x"]}>{item => ${use("C_looped")}}</For>`),
    switched: holder("relative", `<Switch><Match when={true}>${use("C_switched")}</Match></Switch>`),
    nested: holder("relative", use("C_nested")),
    slotted: holder("relative", `<C_slotted on={on()}>${inner("slotted")}</C_slotted>`),
    listed: `<VirtualList class={s.list} direction="horizontal" items={["x"]} keyed={(item: string) => item}>\n` +
      `      {item => <div class={s.item}>${use("C_listed")}</div>}\n    </VirtualList>`,
    fragment: holder("relative", use("C_fragment")),
    styled: holder("relative", use("C_styled", " w={30}")),
    moving: holder("relative", use("C_moving")),
    animated: holder("relative", use("C_animated")),
    framing: holder("column", use("C_framing")),
    spanned: holder("relative", use("C_spanned")),
    labelled: holder("relative", use("C_labelled")),
    typed: holder("relative", use("C_typed")),
    pictured: holder("relative", use("C_pictured")),
    drawn: holder("relative", use("C_drawn")),
  };
  return { css, source: `${components.join("\n")}

export function Around() {
  const [on, setOn] = createSignal(false);
  return <div class={s.screen}>
    <button id="go" class={s.go} onClick={() => setOn(!on())} />
${HOLDERS.map(name => "    " + cells[name]).join("\n")}
  </div>;
}
` };
}

/** The state of a component from itself and from the world, not from a property. */
function sources() {
  const css = [".screen { display: flex; flex-direction: row; flex-wrap: wrap; width: 960px; height: 720px; }",
    `.cell { ${CELL}; }`, INNER, AROUND,
    // A button keeps its own look off; what is measured is the box.
    ".k { border: 0; padding: 0; }",
    // No focus state: nothing but its `z-index` differs between the states of `Lift`.
    ".flat { border: 0; padding: 0; }",
    ".k:focus-visible { left: auto; width: 60px; }",
    ".h:hover { left: auto; width: 70px; }",
    "@media (min-width: 500px) { .m { left: auto; width: 80px; } }",
    "@media (min-width: 5000px) { .m { width: 10px; } }",
    ".c { top: auto; bottom: 1px; }", ".d { height: 24px; }",
    ".under { position: absolute; left: 0; top: 0; width: 110px; height: 44px; z-index: 1; }",
    ".lift { position: absolute; left: 0; right: 0; top: 0; margin: auto; width: 60px; height: 30px; background-color: #2288ff; }",
    ".lifted { z-index: 2; }"];
  return { css, source: `function Own() {
  const [on, setOn] = createSignal(false);
  return <button id="own" class={[s.a, s.k, { [s.b]: on() }]} onClick={() => setOn(!on())}><div id="own_in" class={s.inner} /></button>;
}
function Focused(props: { count: (value: number) => void }) {
  return <button id="focused" class={[s.a, s.k]} onClick={() => props.count(1)}><div id="focused_in" class={s.inner} /></button>;
}
function Hovered() { return <div id="hovered" class={[s.a, s.h]} />; }
function Media() { return <div id="media" class={[s.a, s.m]} />; }
function Several(props: { on: boolean; low: boolean }) {
  return <div id="several" class={[s.a, s.m, { [s.b]: props.on, [s.c]: props.low, [s.d]: props.on && props.low }]} />;
}
function Grouped() {
  const [on, setOn] = createSignal(false);
  return <button id="grouped" class={[s.a, s.k, { [s.b]: on() }]} onClick={() => setOn(!on())}><div id="grouped_in" class={s.inner} /></button>;
}
function Lift(props: { on: boolean }) {
  return <button id="lift" class={[s.lift, s.flat, { [s.lifted]: props.on }]} onClick={() => {}} />;
}

export function Sources() {
  const [on, setOn] = createSignal(false);
  const [low, setLow] = createSignal(false);
  const [hits, setHits] = createSignal(0);
  const [under, setUnder] = createSignal(0);
  return <div class={s.screen}>
    <button id="go" class={s.go} onClick={() => setOn(!on())} />
    <button id="low" class={s.go} onClick={() => setLow(!low())} />
    <span id="hits">{String(hits())}</span>
    <span id="under">{String(under())}</span>
    <div class={s.cell}><Own /></div>
    <FocusGroup id="g" kind="shelf" targets={["grouped"]} initialFocus="grouped" class={s.cell}><Grouped /></FocusGroup>
    <div class={s.cell}><Focused count={value => setHits(hits() + value)} /></div>
    <div class={s.cell}><Hovered /></div>
    <div class={s.cell}><Media /></div>
    <div class={s.cell}><Several on={on()} low={low()} /></div>
    <div class={s.cell}><Lift on={on()} /><button id="cover" class={[s.under, s.flat]} onClick={() => setUnder(under() + 1)} /></div>
  </div>;
}
`, extra: [".go { width: 100px; height: 20px; }"] };
}

/** A dialog holds the root. */
function sheet() {
  const css = [".screen { width: 960px; height: 720px; }", ".sheet { position: absolute; inset: 0; }", `.cell { ${CELL}; }`,
    INNER, AROUND, ".go { width: 100px; height: 20px; }"];
  return { css, source: `function Sheeted(props: { on: boolean }) {
  return <div id="sheeted" class={[s.a, { [s.b]: props.on }]}><div id="sheeted_in" class={s.inner} /></div>;
}

export function Sheet() {
  const [on, setOn] = createSignal(false);
  return <div class={s.screen}>
    <dialog class={s.sheet}>
      <button id="go" class={s.go} onClick={() => setOn(!on())} />
      <div class={s.cell}><Sheeted on={on()} /></div>
    </dialog>
  </div>;
}
` };
}

export function writePlacedProject(directory) {
  const source = join(directory, "src");
  mkdirSync(source, { recursive: true });
  const screens = { Placed: placed(), Around: around(), Sources: sources(), Sheet: sheet() };
  for (const [name, screen] of Object.entries(screens)) {
    const file = name.toLowerCase();
    writeFileSync(join(source, `${file}.module.css`), [...screen.css, ...screen.extra ?? []].join("\n") + "\n");
    writeFileSync(join(source, `${name}.tsx`), `import { createSignal, type Children, For, FocusGroup, Match, Show, Switch, VirtualList } from "@plasma-media/kiln";
import s from "./${file}.module.css";

${screen.source}`);
  }
  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", lib: ["ES2023", "DOM"], module: "ESNext", moduleResolution: "bundler", jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(directory, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }));
  return Object.keys(screens);
}
