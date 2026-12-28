// KILN-76: percentages of known and unknown sizes. `conformance/percent.mjs` has the screens in Chromium,
// CompiledPercentTest holds Android to the same file, compose/percent-wrappers.test.ts counts the wrappers.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** What holds the box, as CSS of `.p_<name>`; the screen is 960 px wide. */
export const PARENTS = {
  px: "display: flex; flex-direction: column; width: 112px",
  limits: "display: flex; flex-direction: column; width: 200px; min-width: 40px; max-width: 112px",
  edges: "display: flex; flex-direction: column; width: 112px; height: 90px; padding: 6px 8px; border: 2px solid #888888",
  content: "display: flex; flex-direction: column; box-sizing: content-box; width: 96px; padding: 4px 8px",
  fraction: "display: flex; flex-direction: column; width: 101.5px",
  row: "display: flex; width: 224px",
};

/** A box inside `PARENTS`, as the CSS of `.c_<name>`. It has one child of 10 px. */
export const CHILDREN = {
  w0: "width: 0%",
  w50: "width: 50%",
  w100: "width: 100%",
  w150: "width: 150%",
  least: "width: 10px; min-width: 50%",
  most: "width: 100%; max-width: 50%",
  padded: "padding: 10% 5%",
  basis: "flex-basis: 50%; flex-shrink: 0",
  relative: "position: relative; left: 10%; width: 50%",
  calc: "width: calc(100% - 20px)",
  tall: "height: 50%",
  both: "width: 50%; height: 100%",
  grown: "flex: 1",
  zero: "flex-grow: 1; flex-basis: 0%",
  auto: "",
};

/** The card of the report: every descendant is `width: 100%`. */
const CARDS = `import s from "./percent.module.css";

export function Fixed(props: { id: string; title: string }) {
  return <div id={props.id} class={s.card}>
    <div class={[s.box, s.fixed]}>
      <button id={props.id + "_hit"} class={[s.hit, s.fixed]} aria-label={props.title}><div id={props.id + "_art"} class={[s.art, s.fixed]} /></button>
    </div>
    <div id={props.id + "_caption"} class={[s.caption, s.fixed]}><span>{props.title}</span></div>
  </div>;
}

export function Percent(props: { id: string; title: string }) {
  return <div id={props.id} class={s.card}>
    <div class={s.box}>
      <button id={props.id + "_hit"} class={s.hit} aria-label={props.title}><div id={props.id + "_art"} class={s.art} /></button>
    </div>
    <div id={props.id + "_caption"} class={s.caption}><span>{props.title}</span></div>
  </div>;
}

export function Conditional(props: { id: string; title: string; fluid?: boolean }) {
  return <div id={props.id} class={[s.card, { [s.fluid]: props.fluid === true }]}>
    <div class={s.box}>
      <button id={props.id + "_hit"} class={s.hit} aria-label={props.title}><div id={props.id + "_art"} class={s.art} /></button>
    </div>
    <div id={props.id + "_caption"} class={s.caption}><span>{props.title}</span></div>
  </div>;
}
`;

const CSS = [
  ".screen { display: flex; flex-direction: column; align-items: flex-start; width: 960px; }",
  ".line { display: flex; column-gap: 8px; width: 700px; }",
  ".card { display: flex; flex-direction: column; width: 112px; flex-shrink: 0; }",
  ".fluid { width: 100%; }",
  ".box { position: relative; display: flex; width: 100%; }",
  ".hit { display: flex; width: 100%; color: #ffffff; }",
  ".art { position: relative; width: 100%; height: 40px; background-color: #3a3a4a; }",
  ".caption { display: flex; width: 100%; padding-top: 4px; height: 24px; }",
  ".fixed { width: 112px; }",
  ".go { width: 100px; height: 20px; }",
  ".inner { display: flex; width: 100%; height: 10px; background-color: #222222; }",
  ".mark { display: flex; width: 10px; height: 10px; }",
  ".half { display: flex; width: 50%; height: 50%; }",
  // Sizes which are not the declared ones: what is left to percentages is the declared width, as before.
  ".flexRow { display: flex; width: 300px; height: 40px; }",
  ".grows { display: flex; flex-direction: column; width: 100px; flex-grow: 1; }",
  ".shrinks { display: flex; flex-direction: column; width: 400px; }",
  ".stretching { display: flex; width: 300px; height: 60px; }",
  ".stretched { display: flex; flex-direction: column; width: 112px; }",
  ".inherits { display: flex; flex-direction: column; width: 112px; height: 60px; }",
  ".scroll { display: flex; flex-direction: column; width: 112px; height: 40px; overflow-y: auto; }",
  ".sideways { display: flex; flex-direction: row; width: 112px; height: 20px; overflow-x: auto; }",
  ".item { display: flex; flex-direction: column; width: 80px; flex-shrink: 0; }",
  ".anchor { display: flex; position: relative; width: 112px; height: 60px; }",
  ".anchored { display: flex; flex-direction: column; position: absolute; left: 10%; top: 10%; width: 50%; height: 50%; }",
  ".badged { display: flex; flex-direction: column; position: relative; width: 112px; }",
  ".badge { display: flex; position: absolute; right: 0; top: 0; width: 25%; height: 8px; }",
  ".ratio { display: flex; flex-direction: column; width: 100%; aspect-ratio: 2; }",
  ".caller { width: 50%; height: 20px; }",
  ".holder { display: flex; flex-direction: column; width: 112px; }",
  ".changing { display: flex; flex-direction: column; width: 112px; }",
  ".wide { width: 200px; }",
  ".media { display: flex; flex-direction: column; width: 112px; }",
  "@media (min-width: 500px) { .media { width: 160px; } }",
  ".moved { display: flex; flex-direction: column; width: 112px; transition: width 1000ms linear; }",
  ".half2 { display: flex; width: 50%; height: 10px; }",
  ".auto { display: flex; flex-direction: column; align-items: flex-start; width: 300px; }",
  ".shrunk { display: flex; flex-direction: column; }",
  ".rows { display: flex; flex-direction: column; align-self: stretch; height: 700px; }",
  ".rowsList { flex: 1; width: 100%; }",
  ".entry { display: flex; flex-direction: column; }",
  ".full { display: flex; flex-direction: column; width: 100%; }",
  ".shelf { display: flex; flex-direction: column; }",
  ".head { display: flex; min-height: 24px; }",
  ".title { flex: 1; height: 24px; }",
  ".action { display: flex; width: 40px; height: 24px; }",
  ".shelfList { display: flex; width: 100%; height: 72px; }",
  // A list which is not as wide as it says: its items measure their room.
  ".grownList { display: flex; flex-grow: 1; width: 100px; height: 40px; }",
  // Lists which are not as wide as they, or the boxes around them, declare: every item is `.half3`.
  ".lists { display: flex; flex-direction: column; align-self: stretch; }",
  ".half3 { display: flex; width: 50%; height: 10px; }",
  ".short { display: flex; height: 20px; }",
  ".maxed { display: flex; width: 300px; max-width: 200px; height: 20px; }",
  ".minned { display: flex; width: 100px; min-width: 200px; height: 20px; }",
  ".wider { display: flex; width: 150%; height: 20px; }",
  ".pushed { display: flex; width: 100%; margin-left: 20px; height: 20px; }",
  ".whole { display: flex; width: 100%; height: 20px; }",
  ".gliding { display: flex; width: 100%; height: 20px; transition: width 1000ms linear; }",
  ".narrowed { display: flex; width: 50%; height: 20px; }",
  ".w300 { display: flex; flex-direction: column; width: 300px; }",
  ".w200 { display: flex; flex-direction: column; width: 200px; }",
  ".filled { display: flex; flex: 1; height: 20px; }",
  ".row400 { display: flex; width: 400px; }",
  ".row200 { display: flex; width: 200px; }",
  ".grower { display: flex; flex-direction: column; flex: 1; width: 100px; }",
  ".plain { display: flex; flex-direction: column; width: 100px; flex-shrink: 0; }",
  ".growing { flex-grow: 1; }",
  ".queried { display: flex; flex-direction: column; width: 100px; }",
  "@media (min-width: 500px) { .queried { flex-grow: 1; } }",
  ".requeried { display: flex; flex-direction: column; width: 100px; }",
  "@media (min-width: 500px) { .requeried { width: 260px; } }",
  ...Object.entries(PARENTS).map(([name, css]) => `.p_${name} { ${css}; }`),
  ...Object.entries(CHILDREN).map(([name, css]) => `.c_${name} { display: flex; flex-direction: column; ${css}; }`),
];

const cell = (parent, child) => {
  const id = `${parent}_${child}`;
  return `    <div class={s.p_${parent}}><div id="${id}" class={s.c_${child}}><div id="${id}_in" class={s.mark} /></div></div>`;
};

const screen = (name, rows, extra = "", imports = "") => `import { createSignal, VirtualList, type Children } from "@plasma-media/kiln";
import s from "./percent.module.css";
${imports}${extra}
export function ${name}() {
  const [on, setOn] = createSignal(false);
  return <div class={s.screen}>
    <button id="go" class={s.go} onClick={() => setOn(value => !value)} aria-label={String("go")} />
${rows.join("\n")}
  </div>;
}
`;

/** A percentage in a box of an unknown size: every level asks for it again. */
const chain = (id, outer) => `    <div ${outer}><div id="${id}" class={s.shrunk}><div id="${id}_in" class={s.inner} /></div></div>`;

// KILN-77: `flex-basis: 0%` in containers which only the layout can size. Every case is a component of
// its own, whose root has no size it knows about, inside a box of the screen.
const ZERO_CSS = [
  ".zs { display: flex; flex-direction: column; width: 300px; }",
  ".zh { display: flex; flex-direction: column; }",
  ".zrow { display: flex; }",
  ".zcol { display: flex; flex-direction: column; }",
  ".blk { display: flex; flex-shrink: 0; width: 30px; height: 10px; background-color: #3a3a4a; }",
  ".big { display: flex; flex-shrink: 0; width: 200px; height: 10px; }",
  ".tall { display: flex; flex-shrink: 0; width: 30px; height: 30px; }",
  ".f1 { display: flex; flex-direction: column; flex: 1; }",
  ".f2 { display: flex; flex-direction: column; flex: 2; }",
  ".f000 { display: flex; flex-direction: column; flex: 0 0 0%; }",
  ".f100 { display: flex; flex-direction: column; flex: 1 0 0%; }",
  ".f001 { display: flex; flex-direction: column; flex: 0 1 0%; }",
  ".sized { width: 100px; height: 20px; }",
  ".min0 { min-width: 0; min-height: 0; }",
  ".padded { padding: 3px 6px; border: 2px solid #888888; }",
  ".cbox { box-sizing: content-box; }",
  ".gap { column-gap: 7px; row-gap: 5px; }",
  ".margins { margin: 2px 9px; }",
  ".autoleft { margin-left: auto; margin-top: auto; }",
  ".wrapped { flex-wrap: wrap; }",
  ".fixed200 { height: 200px; }",
  ".least { min-height: 90px; }",
  ".most { max-height: 25px; }",
  ".scrollx { display: flex; overflow-x: auto; width: 100%; height: 30px; }",
  ".scrolly { display: flex; flex-direction: column; overflow-y: auto; height: 60px; }",
  ".inline { display: inline-flex; }",
  ".inlinew { display: inline-flex; width: 150px; }",
  ".rel { display: flex; position: relative; width: 100%; height: 60px; }",
  ".abs { display: flex; position: absolute; left: 0; top: 0; }",
  ".switched { flex: 0 0 120px; }",
  ".media0 { display: flex; flex-direction: column; flex: 1; }",
  "@media (min-width: 500px) { .media0 { flex: 0 0 80px; } }",
  ".gliding0 { display: flex; flex-direction: column; flex: 1; transition: flex-grow 1000ms linear; }",
  ".grow3 { flex-grow: 3; }",
  ".indent { padding-left: 8px; }",
  ".gone { display: none; }",
  ".side { display: flex; height: 120px; }",
  ".listed { display: flex; width: 100%; height: 40px; }",
  ".listy { display: flex; flex-direction: column; width: 100%; height: 100px; }",
  ".badge0 { display: flex; position: absolute; right: 0; top: 0; width: 6px; height: 6px; }",
  ".start { align-items: flex-start; }",
  ".scrollgrow { display: flex; flex-direction: column; flex: 1; overflow-y: auto; }",
  ".most250 { max-width: 250px; }",
  ".host { display: flex; flex-direction: column; position: relative; }",
];

const ids = id => `id="${id}"`;
/** An item of the classes `cls` with blocks inside. */
const item = (id, cls, inside = "blk", more = "") =>
  `<div ${ids(id)} class={[${cls.split(" ").map(name => `s.${name}`).join(", ")}]}${more}>` +
  inside.split(" ").filter(Boolean).map((name, i) => `<div ${ids(`${id}_${i}`)} class={s.${name}} />`).join("") + "</div>";
const box = (id, cls, items) => `<div ${ids(id)} class={[${cls.split(" ").map(name => `s.${name}`).join(", ")}]}>${items.join("")}</div>`;
const pair = (id, a, b = "zh", inside = "blk", container = "zrow") =>
  box(id, container, [item(`${id}_a`, a, inside), item(`${id}_b`, b)]);

/** name -> what the root of the case holds. */
const ZERO_ROWS = {
  one: pair("one", "f1"),
  two: box("two", "zrow", [item("two_a", "f1"), item("two_b", "f2", "big"), item("two_c", "blk", "")]),
  rigid: pair("rigid", "f000"),
  rigidSized: pair("rigidSized", "f000 sized"),
  rigidPadded: pair("rigidPadded", "f000 padded"),
  rigidContent: pair("rigidContent", "f000 padded cbox"),
  floor: pair("floor", "f100", "zh", "tall"),
  shrinking: pair("shrinking", "f001", "big", "blk"),
  sized: pair("sized", "f1 sized"),
  automatic: pair("automatic", "f1", "zh", "big"),
  zeroMin: pair("zeroMin", "f1 min0", "zh", "big"),
  padded: box("padded", "zrow gap", [item("padded_a", "f1 padded"), item("padded_b", "f1 padded cbox"), item("padded_c", "f1")]),
  margins: box("margins", "zrow gap", [item("margins_a", "f1 margins"), item("margins_b", "blk autoleft", "")]),
  auto: box("auto", "zrow", [item("auto_a", "f000"), item("auto_b", "blk autoleft", "")]),
  wrap: box("wrap", "zrow wrapped gap", [item("wrap_a", "f1", "big"), item("wrap_b", "f1", "big"), item("wrap_c", "f1")]),
  squeezed: box("squeezed", "zrow", [item("squeezed_a", "f1"), item("squeezed_b", "zh", "big"), item("squeezed_c", "zh", "big")]),
  media: box("media", "zrow", [item("media_a", "media0"), item("media_b", "f1")]),
  classed: box("classed", "zrow", [
    `<div ${ids("classed_a")} class={[s.f1, { [s.switched]: props.on }]}><div class={s.blk} /></div>`, item("classed_b", "f1")]),
  styled: box("styled", "zrow", [item("styled_a", "f1", "blk", " style={{ width: `${props.on ? 90 : 50}px` }}"), item("styled_b", "f1")]),
  glided: box("glided", "zrow", [
    `<div ${ids("glided_a")} class={[s.gliding0, { [s.grow3]: props.on }]}><div class={s.blk} /></div>`, item("glided_b", "f1")]),
  both: `<div ${ids("both")} class={[s.zrow, { [s.indent]: props.on }]}>${item("both_a", "f1 min0")}${item("both_b", "zh")}</div>`,
  gone: box("gone", "zrow", [item("gone_a", "f1"), `<div class={[s.zh, { [s.gone]: props.on }]}><div class={s.blk} /></div>`]),
  called: box("called", "zrow", [`<Grown id={"called_a"} />`, item("called_b", "zh")]),
  held: `<Held>${item("held_a", "f1")}${item("held_b", "zh")}</Held>`,
  sideways: box("sideways", "scrollx", [pair("sideways_r", "f1")]),
  listed: box("listed", "listed", [`<VirtualList direction="horizontal" items={["listed_r"]} keyed={(key: string) => key}>` +
    `{key => <div id={key()} class={s.zrow}><div id={key() + "_a"} class={s.f1}><div class={s.blk} /></div><div id={key() + "_b"} class={s.zh}><div class={s.tall} /></div></div>}</VirtualList>`]),
  inline: pair("inline", "f1", "zh", "blk", "inline"),
  inlineSized: pair("inlineSized", "f1", "zh", "blk", "inlinew"),
  inlineUneven: box("inlineUneven", "inline", [item("inlineUneven_a", "f1"), item("inlineUneven_b", "f1", "big")]),
  inlineRigid: box("inlineRigid", "inline", [item("inlineRigid_a", "f000"), item("inlineRigid_b", "zh")]),
  scroller: box("scroller", "scrollx", [item("scroller_a", "f1"), item("scroller_b", "f1", "big")]),
  inlineFree: box("inlineFree", "zcol start", [box("inlineFree_r", "inline", [item("inlineFree_r_a", "f1"), item("inlineFree_r_b", "f1", "big")])]),
  inlineMost: box("inlineMost", "zcol start", [box("inlineMost_r", "inline most250", [item("inlineMost_r_a", "f1"), item("inlineMost_r_b", "f1", "big")])]),
  inlineAlone: box("inlineAlone", "zcol start", [box("inlineAlone_r", "inline", [item("inlineAlone_r_a", "f000"), item("inlineAlone_r_b", "zh")])]),
  floating: box("floating", "rel", [box("floating_abs", "abs", [item("floating_a", "f1"), item("floating_b", "zh")])]),
  badged: box("badged", "zrow host", [item("badged_a", "f1"), item("badged_b", "zh"), item("badged_c", "badge0", "")]),
  nested: box("nested", "zrow", [pair("nested_r", "f1"), item("nested_b", "zh")]).replace(`id="nested_r" class={[s.zrow]}`, `id="nested_r" class={[s.f1, s.zrow]}`),
};

const column = (id, extra, items) => box(id, `zcol ${extra}`.trim(), items);
const uneven = id => [item(`${id}_a`, "f1"), item(`${id}_b`, "f1", "tall")];
const ZERO_COLUMNS = {
  auto: column("auto", "", uneven("auto")),
  autoRatio: column("autoRatio", "", [item("autoRatio_a", "f1"), item("autoRatio_b", "f2", "tall"), item("autoRatio_c", "blk", "")]),
  fixed: column("fixed", "fixed200", [item("fixed_a", "f1"), item("fixed_b", "f2", "tall"), item("fixed_c", "blk", "")]),
  least: column("least", "least", uneven("least")),
  most: column("most", "most", uneven("most")),
  rigid: column("rigid", "", [item("rigid_a", "f000"), item("rigid_b", "blk", "")]),
  rigidFixed: column("rigidFixed", "fixed200", [item("rigidFixed_a", "f000 padded"), item("rigidFixed_b", "blk", "")]),
  floor: column("floor", "fixed200", [item("floor_a", "f100", "tall"), item("floor_b", "blk", "")]),
  padded: column("padded", "fixed200 gap", [item("padded_a", "f1 padded margins"), item("padded_b", "f1 padded cbox"), item("padded_c", "blk autoleft", "")]),
  scrolled: box("scrolled", "scrolly", [column("scrolled_r", "", uneven("scrolled_r"))]),
  scroller: box("scroller", "scrolly", [item("scroller_a", "f1"), item("scroller_b", "f1", "tall")]),
  scrollGrown: box("scrollGrown", "zcol fixed200", [box("scrollGrown_r", "scrollgrow", [item("scrollGrown_a", "f1"), item("scrollGrown_b", "f1", "tall")])]),
  side: box("side", "side", [column("side_r", "", uneven("side_r"))]),
  inner: column("inner", "gap", [column("inner_r", "", uneven("inner_r")), item("inner_b", "blk", "")]),
  innerFixed: column("innerFixed", "fixed200", [column("innerFixed_r", "f1", uneven("innerFixed_r")), item("innerFixed_b", "blk", "")]),
  listed: box("listed", "listy", [`<VirtualList items={["listed_r"]} keyed={(key: string) => key}>` +
    `{key => <div id={key()} class={s.zcol}><div id={key() + "_a"} class={s.f1}><div class={s.blk} /></div><div id={key() + "_b"} class={s.f1}><div class={s.tall} /></div></div>}</VirtualList>`]),
  inline: column("inline", "inline", uneven("inline")),
};

const zeroScreen = (name, cases) => screen(name,
  Object.keys(cases).map(key => `    <div class={s.zs}><Case_${key} on={on()} /></div>`),
  `function Grown(props: { id: string }) {
  return <div id={props.id} class={s.f1}><div class={s.blk} /></div>;
}

function Held(props: { children?: Children }) {
  return <div id="held" class={s.zrow}>{props.children}</div>;
}
` + Object.entries(cases).map(([key, content]) => `
function Case_${key}(props: { on: boolean }) {
  return <div class={s.zh}>${content}</div>;
}
`).join(""));

export function writePercentProject(directory) {
  const source = join(directory, "src");
  mkdirSync(source, { recursive: true });
  writeFileSync(join(source, "percent.module.css"), [...CSS, ...ZERO_CSS].join("\n") + "\n");
  writeFileSync(join(source, "Cards.tsx"), CARDS);

  writeFileSync(join(source, "Matrix.tsx"), screen("Matrix",
    Object.keys(PARENTS).flatMap(parent => Object.keys(CHILDREN).map(child => cell(parent, child)))));

  writeFileSync(join(source, "Deck.tsx"), screen("Deck", [
    `    <div class={s.line}><Fixed id="fixed" title={String("Fixed")} /><Percent id="percent" title={String("Percent")} />` +
      `<Conditional id="conditional" title={String("Conditional")} fluid={on()} /></div>`,
  ], "", `import { Conditional, Fixed, Percent } from "./Cards";\n`));

  writeFileSync(join(source, "Around.tsx"), screen("Around", [
    `    <div class={s.flexRow}><div id="grows" class={s.grows}><div id="grows_in" class={s.inner} /></div></div>`,
    `    <div class={s.flexRow}><div id="shrinks" class={s.shrinks}><div id="shrinks_in" class={s.inner} /></div></div>`,
    `    <div class={s.stretching}><div id="stretched" class={s.stretched}><div id="stretched_in" class={s.half} /></div></div>`,
    `    <div class={s.inherits}><div id="inherits"><div id="inherits_in" class={s.inner} /></div></div>`,
    `    <div class={s.scroll}><div id="scrolled" class={s.c_w100}><div id="scrolled_in" class={s.half} /></div></div>`,
    `    <div class={s.sideways}><div id="sideways" class={s.item}><div id="sideways_in" class={s.half} /></div></div>`,
    `    <div class={s.sideways}><VirtualList direction="horizontal" items={["listed"]} keyed={(item: string) => item}>\n` +
      `      {item => <div id={item()} class={s.item}><div id={item() + "_in"} class={s.half} /></div>}\n    </VirtualList></div>`,
    `    <div class={s.anchor}><div id="anchored" class={s.anchored}><div id="anchored_in" class={s.half} /></div></div>`,
    `    <div class={s.badged}><div id="badged_in" class={s.inner} /><div id="badge" class={s.badge} /></div>`,
    `    <div class={s.holder}><div id="ratio" class={s.ratio}><div id="ratio_in" class={s.half} /></div></div>`,
    `    <div class={s.holder}><Sized /></div>`,
    `    <div class={s.holder}><Held><div id="slotted" class={s.half2} /></Held></div>`,
    `    <div class={[s.changing, { [s.wide]: on() }]}><div class={s.c_w100}><div id="classed_in" class={s.inner} /></div></div>`,
    "    <div class={s.changing} style={{ width: `${on() ? 180 : 90}px` }}><div class={s.c_w100}><div id=\"styled_in\" class={s.inner} /></div></div>",
    `    <div class={s.media}><div class={s.c_w100}><div id="media_in" class={s.inner} /></div></div>`,
    `    <div class={[s.moved, { [s.wide]: on() }]}><div class={s.c_w100}><div id="moved_in" class={s.inner} /></div></div>`,
    "    <div class={s.changing} style={{ width: `${on() ? 50 : 100}%` }}><div class={s.c_w100}><div id=\"share_in\" class={s.inner} /></div></div>",
    chain("unknown", "class={s.auto}"),
    `    <div class={s.flexRow}><VirtualList class={s.grownList} items={["flexed"]} keyed={(item: string) => item}>\n` +
      `      {item => <div id={item()} class={s.entry}><div id={item() + "_in"} class={s.inner} /></div>}\n    </VirtualList></div>`,
  ], `function Sized() {
  return <div id="sized" class={s.caller}><div id="sized_in" class={s.inner} /></div>;
}

function Held(props: { children?: Children }) {
  return <div id="held" class={s.c_w100}>{props.children}</div>;
}
`));

  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", lib: ["ES2023", "DOM"], module: "ESNext", moduleResolution: "bundler", jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(directory, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }));
  // Five cards of one kind each: what a row of a catalogue costs.
  for (const kind of ["Fixed", "Percent", "Conditional"]) {
    writeFileSync(join(source, `${kind}Row.tsx`), screen(`${kind}Row`, [
      `    <div class={s.line}><For each={["a", "b", "c", "d", "e"]}>{item => <${kind} id={item} title={item} />}</For></div>`,
    ], "", `import { For } from "@plasma-media/kiln";\nimport { ${kind} } from "./Cards";\n`));
  }
  // KILN-77: the header of the report, which is as wide as its row, five times.
  writeFileSync(join(source, "SiblingRow.tsx"), screen("SiblingRow",
    ["a", "b", "c", "d", "e"].map(id => `    <div class={s.zs}><Head id="${id}" on={on()} /></div>`),
    `function Head(props: { id: string; on: boolean }) {
  return <div class={s.zcol}><div id={props.id} class={[s.head, { [s.indent]: props.on }]}>` +
      `<div id={props.id + "_a"} class={[s.f1, s.min0]}><div class={s.blk} /></div><div id={props.id + "_b"} class={s.blk} /></div></div>;
}
`));
  const list = (id, cls, extra = "") =>
    `<VirtualList class={${cls}} items={["${id}"]} keyed={(item: string) => item}${extra}>\n` +
    `        {item => <div id={item()} class={s.entry}><div id={item() + "_in"} class={s.half3} /></div>}\n      </VirtualList>`;
  const cases = [
    `<div class={s.w300}>${list("maxed", "s.maxed")}</div>`,
    `<div class={s.w300} style={{ width: \`\${props.on ? 180 : 240}px\` }}><div class={s.short}>${list("styledRow", "s.filled")}</div></div>`,
    `<div class={s.w300} style={{ width: \`\${props.on ? 180 : 240}px\` }}>${list("styled", "s.short")}</div>`,
    `<div class={s.row400}><div class={s.grower}>${list("grown", "s.short")}</div></div>`,
    `<div class={s.row200}><div class={s.w300}>${list("shrunk", "s.whole")}</div></div>`,
    `<div class={s.w300}>${list("minned", "s.minned")}</div>`,
    `<div class={s.row200}><Sized3 /></div>`,
    `<div class={s.row400}><div class={s.queried}>${list("queried", "s.whole")}</div></div>`,
    `<div class={s.w300}><div class={s.requeried}>${list("requeried", "s.whole")}</div></div>`,
    `<div class={s.row400}><div class={[s.plain, { [s.growing]: props.on }]}>${list("classed", "s.whole")}</div></div>`,
    `<div class={s.w200}>${list("wider", "s.wider")}</div>`,
    `<div class={s.w300}><div class={s.w200}>${list("pushed", "s.pushed")}</div></div>`,
    `<div class={s.w300}>${list("gliding", "[s.gliding, { [s.narrowed]: props.on }]")}</div>`,
    `<div class={s.w300}>${list("whole", "s.whole")}</div>`,
  ];
  // All inside a block which measures itself, so that widths are known from there on.
  writeFileSync(join(source, "Lists.tsx"), screen("Lists", [`    <Cases on={on()} />`], `function Sized3() {
  return <div class={s.w300}>
    ${list("called", "s.whole")}
  </div>;
}

function Cases(props: { on: boolean }) {
  return <div class={s.lists}><div class={s.full}>
    ${cases.join("\n    ")}
  </div></div>;
}
`));

  // The shape of a catalogue: a list of rows, each a component with a header and a list of cards.
  writeFileSync(join(source, "Rows.tsx"), screen("Rows", [
    `    <Catalog more={on()} />`,
  ], `function Catalog(props: { more: boolean }) {
  return <div class={s.rows}><div class={s.rowsList}><VirtualList items={props.more ? ["r1", "r2", "r3"] : ["r1", "r2"]} keyed={(row: string) => row}>
    {row => <div id={row()} class={s.entry}><div class={s.full}><Shelf id={row() + "_shelf"} /></div></div>}
  </VirtualList></div></div>;
}

function Shelf(props: { id: string }) {
  return <div id={props.id} class={s.shelf}>
    <div id={props.id + "_head"} class={s.head}><div id={props.id + "_title"} class={s.title} /><div id={props.id + "_action"} class={s.action} /></div>
    <div class={s.shelfList}><VirtualList direction="horizontal" itemSize={112} items={[props.id + "_a", props.id + "_b"]} keyed={(card: string) => card}>
      {card => <Percent id={card()} title={card()} />}
    </VirtualList></div>
  </div>;
}
`, `import { Percent } from "./Cards";\n`));
  writeFileSync(join(source, "ZeroRows.tsx"), zeroScreen("ZeroRows", ZERO_ROWS));
  writeFileSync(join(source, "ZeroColumns.tsx"), zeroScreen("ZeroColumns", ZERO_COLUMNS));
  return ["ZeroRows", "ZeroColumns", "SiblingRow", "Lists", "Rows", "Matrix", "Deck", "Around", "FixedRow", "PercentRow", "ConditionalRow"];
}
