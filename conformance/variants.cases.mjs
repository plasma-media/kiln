// Conditional CSS cases shared by the Chromium reference (variants.mjs) and the compiled Compose
// screens (../runtime-compose/scripts/generate-compiled-variants.mjs).
//
// A node is rendered as <div>/<span>/<button> in TSX and as div/button in HTML. `toggle` classes
// follow the `on` prop, which the steps switch while the screen is running. Motion lasts seconds, so
// that one 16 ms frame of offset between the targets stays inside the tolerances.

import { answerCases } from "./css-answers.cases.mjs";

const box = (id, classes, extra = {}) => ({ tag: "Box", id, classes: [classes].flat(), ...extra });
const text = (id, classes, extra = {}) => ({ tag: "Text", id, classes: [classes].flat(), ...extra });
const button = (id, classes, extra = {}) => ({ tag: "Button", id, classes: [classes].flat(), ...extra });

const widths = [360, 411, 599.5, 600, 700, 960].map(width => ({ width }));
const toggled = [{ width: 960 }, { width: 960, on: true }, { width: 960 }];
/** Samples of a motion which starts when `on` becomes true. */
const timeline = (times, width = 960) => times.map(time => ({ width, on: true, time }));
const thirds = id => [[0, 0.3], [0.35, 0.65], [0.7, 1]].map(([from, to]) => ({ id, from, to }));
const red = ".r { background-color: #ff0000 } .g { background-color: #00ff00 } .b { background-color: #0000ff }";
const page = ".page { width: 320px; height: 200px; flex-direction: column; align-items: start }";
// Text colours are checked by presence: the exact colour of a glyph core inside a region.

// Content taller than the room its ancestors give it (CSS overflows, a stock Column squeezes).
const bounded = `.row { flex-direction: row; width: 300px; height: 100px } .col { flex-direction: column }
  .sq { width: 50px; height: 50px; flex-shrink: 0 } ${red}`;
const three = () => [box("s1", ["sq", "r"]), box("s2", ["sq", "g"]), box("s3", ["sq", "b"])];
const column = (extra = {}) => box("col", "col", { children: three(), ...extra });
const still = [{ width: 960 }];
const squares = [["s3", 5, 5], ["s3", 5, 45]];
const inRow = (name, css, extra) => ({
  name, css: `${bounded} ${css}`, root: box("row", "row", { children: [column(extra)] }), steps: still, probes: squares,
});

// Negative margins: the item takes size plus margin in the flow and keeps its size.
const overlapRow = `.row { flex-direction: row; width: 300px; height: 100px }
  .p { width: 60px; height: 40px; flex-shrink: 0 } .m { width: 100px; height: 40px; flex-shrink: 0 } ${red}`;
const overlap = (name, css, children, probes, extra = {}) => ({
  name: `negative-margin-${name}`, css: `${overlapRow} ${css}`, root: box("row", "row", { children }), steps: still, probes, ...extra,
});
const triple = (middle = {}) => [box("a", ["p", "r"]), box("c", ["m", "g", "n"], middle), box("e", ["p", "b"])];

// KILN-34: a list inside a container which asks the sizes of its content (flex items, stretch).
const lists = `.page { width: 320px; height: 200px; flex-direction: column; align-items: start }
  .hi { width: 60px; height: 40px; flex-shrink: 0 } .vi { width: 80px; height: 100px; flex-shrink: 0 }
  .t { width: 100px; height: 30px; flex-shrink: 0 } .c { flex-direction: column } .r { flex-direction: row }
  .g { column-gap: 8px; row-gap: 8px } .one { flex: 1 } .stretch { align-items: stretch } .center { align-items: center }
  .full { width: 300px } .tall { height: 150px } .w { width: 120px } .h { height: 60px } .pad { padding: 6px 10px }
  .red { background-color: #ff0000 } .sy { overflow-y: auto } .sx { overflow-x: auto }`;
const hList = (classes = [], extra = {}) => ({ tag: "VirtualList", id: "l", classes: ["g", ...classes], item: "hi", count: 3, ...extra });
const vList = (classes = [], extra = {}) => hList(classes, { item: "vi", direction: "vertical", ...extra });
const mark = box("m", ["t", "red"]);
const after = box("z", ["t", "red"]);
// `skipRects`: items beyond the viewport, which only the DOM reference has.
const listCase = (name, page, children, extra = {}, css = "") => ({
  name: `list-${name}`, css: `${lists} ${css}`, root: box("page", ["page", ...[page].flat().filter(Boolean)], { children }), steps: still, probes: [], ...extra,
});
// `div` with `overflow: auto`, what replaces `Scroll`.
const scroll = (id, classes, extra = {}) => box(id, [...[classes].flat(), extra.horizontal ? "sx" : "sy"], extra);
const beyond = { skipRects: ["i2"] };
const listCases = [
  listCase("max-height", "", [mark, hList(["full", "mh"]), after], {}, ".mh { max-height: 150px; }"),
  listCase("max-height-measured", "", [mark, vList([], { itemSize: null, classes: ["g", "full", "mh"] }), after], { skipRects: ["i2"] }, ".mh { max-height: 150px; }"),
  listCase("max-width", "stretch", [box("lr", "r", { children: [mark, vList(["tall", "mw"]), after] })], { skipRects: ["i2"] }, ".mw { max-width: 150px; }"),
  listCase("percent-sibling", "", [mark, box("w", ["pw"], { children: [box("half", ["ph"], { children: [box("q", ["pq","red"])] }), hList(["full"])] }), after], {}, ".pw { background-color: #111111; } .ph { background-color: #222222; } .pq { width: 50%; height: 10px; }"),
  // The list across the direction of its parent: its size there comes from its items.
  listCase("row-in-column", "", [mark, hList(["full"]), after]),
  listCase("row-in-column-stretch", "stretch", [mark, hList(), after]),
  listCase("row-in-column-center", "center", [mark, hList(["full"]), after]),
  listCase("row-nested", "", [box("a", ["c"], { children: [box("b", ["c"], { children: [mark, hList(["full", "pad"])] })] }), after]),
  listCase("row-nested-row", "", [box("a", ["r"], { children: [box("b", ["c"], { children: [hList(["w"])] }), mark] }), after], beyond),
  // The list along the direction of its parent: all its items, shrunk to the room.
  listCase("column-shrinks", "", [mark, vList(["w"]), after], beyond),
  listCase("column-grows", "", [mark, vList(["w", "one"]), after], beyond),
  listCase("column-sized", "", [mark, vList(["w", "h"]), after], { skipRects: ["i1", "i2"] }),
  listCase("column-pad", "", [mark, vList(["w", "pad"]), after], beyond),
  listCase("column-center", "center", [mark, vList(), after], beyond),
  listCase("column-nested", "stretch", [box("a", ["c"], { children: [box("b", ["c"], { children: [mark, vList()] })] }), after], beyond),
  listCase("row-shrinks", "", [box("a", ["r", "full"], { children: [mark, hList(), box("y", ["t", "red"])] }), after], beyond),
  listCase("row-grows", "", [box("a", ["r", "full"], { children: [mark, hList(["one"])] }), after]),
  listCase("row-center-height", "", [box("a", ["r", "full", "center"], { children: [mark, hList(["w"])] }), after], beyond),
  listCase("row-stretched-height", "", [box("a", ["r", "full", "tall", "stretch"], { children: [mark, vList(["w"])] })], beyond),
  listCase("row-lists-of-rows", "stretch", [mark, { tag: "VirtualList", id: "l", classes: ["g", "tall"], item: "row", count: 1, direction: "vertical",
    itemChildren: [{ tag: "VirtualList", id: "n", classes: ["g"], item: "hi", count: 3 }] }], { skipRects: ["i0", "i1", "i2"] },
    ".row { flex-direction: column; width: 300px; height: 100px; flex-shrink: 0 }"),
  // Without `itemSize` only a measurement knows the size.
  listCase("measured-short", "", [mark, vList(["w"], { itemSize: null, count: 1 }), after]),
  listCase("measured-long", "", [mark, vList(["w"], { itemSize: null }), after], beyond),
  listCase("measured-row", "center", [box("a", ["r"], { children: [hList([], { itemSize: null, count: 1 }), mark] }), after]),
  // Without a limit along the list it grows to all its items, as in a browser.
  listCase("in-scroll", "", [scroll("a", ["c", "full", "tall"], { children: [mark, vList(["w"]), after] })], { skipRects: ["i1", "i2"] }),
  listCase("in-scroll-measured", "", [scroll("a", ["c", "full", "tall"], { children: [mark, vList(["w"], { itemSize: null }), after] })], { skipRects: ["i1", "i2"] }),
  listCase("in-scroll-nested", "", [scroll("a", ["c", "full", "tall"], { children: [box("b", ["c"], { children: [mark, hList(["full"]), vList(["w"], { id: "n" })] })] })], { skipRects: ["i0", "i1", "i2"] }),
  listCase("beside-horizontal-scroll", "", [scroll("a", ["r", "full"], { horizontal: true, children: [hList(), mark] }), after]),
  listCase("scroll-instead", "stretch", [mark, scroll("a", ["c"], { children: [box("b", ["vi"]), box("d", ["vi"]), box("e", ["vi"])] }), after]),
  listCase("show-and-component", "", [box("a", ["c"], { component: true, children: [mark, hList(["full"], { leaveWhenOn: true }), after] })]),
  listCase("slot", "", [box("a", ["c"], { wrap: 2, children: [mark, hList(["full"], { component: true }), after] })]),
];

// KILN-34: the layer of a modal `dialog` is the screen, not the box of the root which holds it.
const modal = `.page { width: 320px; flex-direction: column } .short { height: 40px; width: 100px }
  .d { flex-direction: column; width: 200px; height: 240px; background-color: #112233 } .all { flex-direction: column; background-color: #112233 }
  .in { width: 100px; height: 20px } .rel { position: relative; width: 150px; height: 60px } .deep { padding: 7px }`;
const dialogCase = (name, root) => ({ name: `dialog-${name}`, css: modal, root, steps: still, probes: [] });
const inside = () => [box("c", ["in"])];
const dialogCases = [
  dialogCase("taller", box("page", "page", { children: [box("s", "short"), { tag: "Dialog", id: "d", classes: ["d"], children: inside() }] })),
  dialogCase("fills", box("page", "page", { children: [box("s", "short"), { tag: "Dialog", id: "d", classes: ["all"], children: inside() }] })),
  dialogCase("nested", box("page", "page", { children: [box("s", "short"),
    box("deep", "deep", { children: [box("s2", "short"), { tag: "Dialog", id: "d", classes: ["d"], children: inside() }] })] })),
  dialogCase("positioned", box("page", "page", { children: [box("s", "short"),
    box("rel", "rel", { children: [{ tag: "Dialog", id: "d", classes: ["d"], children: inside() }] })] })),
];

export const cases = [
  // KILN-25: an `absolute` child takes no part in the size of its parent.
  ...["center", "moved"].map(name => ({
    name: `absolute-child-size-${name}`,
    css: `${page} .c { flex-direction: row; position: relative } .k { width: 30px; height: 20px; flex-shrink: 0 }
      .a { position: absolute; left: 0; top: 0; width: 5px; height: 5px } .after { width: 10px; height: 10px } ${red}`,
    root: box("page", "page", { children: [box("c", ["c", "r"], { children: [box("k", ["k", "g"]),
      box("a", ["a", "b"], name === "moved" ? { component: true } : {})] }), box("after", "after")] }),
    steps: still,
    probes: [["c", 1, 1], ["c", 10, 10]],
  })),
  {
    name: "row-centers-a-taller-child",
    css: `.page { width: 320px; height: 300px; flex-direction: column; align-items: start }
      .row { flex-direction: row; width: 200px; height: 100px; margin-top: 50px; align-items: center }
      .tall { width: 40px; height: 150px; flex-shrink: 0 } ${red}`,
    root: box("page", "page", { children: [box("row", "row", { children: [box("t", ["tall", "r"])] })] }),
    steps: still,
    probes: [],
  },
  {
    name: "root-without-width",
    css: `.page { flex-direction: column; align-items: start } .k { width: 30px; height: 20px } ${red}`,
    root: box("page", ["page", "r"], { children: [box("k", ["k", "g"])] }),
    steps: widths,
    probes: [],
  },
  // KILN-25: inherited properties go from a container to the texts inside it, also through
  // components, buttons and lists, and follow class changes.
  {
    name: "inherit-container-text", word: "Inherited",
    css: `${page} .c { flex-direction: column; align-items: start; color: #ff0000; font-size: 24px; font-weight: 700;
      line-height: 2; letter-spacing: 3px } .hot { color: #00ff00; font-size: 32px }
      .own { color: #ffff00; font-size: 14px; font-weight: 400 } .back { background-color: #000000 } .in { flex-direction: column; align-items: start }`,
    root: box("page", ["page", "back"], {
      children: [box("c", "c", { toggle: ["hot"], children: [text("t1", []),
        box("in", "in", { component: true, children: [text("t2", [])] }), text("t3", "own")] })],
    }),
    steps: toggled,
    probes: [],
    ink: [{ id: "t1" }, { id: "t2" }, { id: "t3" }],
  },
  {
    name: "inherit-relative-units", word: "IIIIIIII",
    css: `${page} .c { flex-direction: column; align-items: start; font-size: 20px; line-height: 1.5; letter-spacing: 0.2em }
      .d { flex-direction: column; align-items: start; line-height: 2em }
      .big { font-size: 30px } .em { font-size: 1.5em } .rem { font-size: 1.5rem; line-height: 2rem }
      .own { line-height: 3; letter-spacing: 0.1em }`,
    root: box("page", "page", {
      children: [box("c", "c", { children: [text("a", "big"), text("b", "em"), text("r", "rem"), text("o", "own")] }),
        box("e", "c", { children: [box("d", "d", { children: [text("f", "big")] })] })],
    }),
    steps: still,
    probes: [],
  },
  {
    name: "inherit-white-space-and-case", word: "ab   cd ef gh ij kl mn",
    css: `${page} .c { flex-direction: column; width: 90px; white-space: nowrap; text-transform: uppercase }
      .n { flex-direction: column; width: 90px } .own { white-space: normal; text-transform: none }`,
    root: box("page", "page", {
      children: [box("c", "c", { children: [text("a", []), text("b", "own")] }), box("n", "n", { children: [text("p", [])] })],
    }),
    steps: still,
    probes: [],
  },
  // A line box lower than the font keeps the authored height; the glyphs stick out of it.
  {
    name: "line-height-below-font", word: "Ag",
    css: `${page} .t { font-size: 32px; line-height: 24px; color: #ff0000 } .u { font-size: 20px; line-height: 1 }`,
    root: box("page", "page", { children: [text("a", "t"), text("b", "u"), text("c", "t")] }),
    steps: still,
    probes: [],
  },
  {
    name: "inherit-text-align", word: "IIII",
    css: `${page} .c { flex-direction: column; width: 200px; color: #ff0000; text-align: right }
      .mid { text-align: center } .b { flex-direction: column; width: 200px }`,
    root: box("page", "page", {
      children: [box("c", "c", { toggle: ["mid"], children: [text("a", []), button("b", "b", { title: true })] })],
    }),
    steps: toggled,
    probes: [],
    ink: [{ id: "a", from: 0, to: 0.3 }, { id: "a", from: 0.35, to: 0.65 }, { id: "a", from: 0.7, to: 1 },
      { id: "b", from: 0, to: 0.3 }],
  },
  {
    name: "inherit-button-and-list", word: "Inherited",
    css: `${page} .c { flex-direction: column; align-items: start; color: #ff0000; font-size: 24px; font-weight: 700 }
      .b { flex-direction: column; align-items: start } .l { width: 200px; height: 40px } .i { width: 120px; height: 40px; flex-shrink: 0 }`,
    root: box("page", "page", {
      children: [box("c", "c", { children: [button("b", "b", { children: [text("t", [])] }),
        { tag: "VirtualList", id: "l", classes: ["l"], item: "i", count: 1, itemChildren: [text("u", [])] }] })],
    }),
    steps: still,
    probes: [],
    ink: [{ id: "t" }, { id: "u" }],
  },
  {
    name: "inherit-visibility",
    css: `${page} .c { flex-direction: column; align-items: start; color: #ff0000 } .gone { visibility: hidden }
      .box { width: 40px; height: 40px; margin-top: 8px } ${red}`,
    root: box("page", "page", {
      children: [box("c", "c", { toggle: ["gone"], children: [text("t", []), box("x", ["box", "g"])] })],
    }),
    steps: toggled,
    probes: [["x", 5, 5]],
    ink: [{ id: "t" }],
  },
  ...["start", "center", "end", "stretch"].flatMap(align => [
    inRow(`overflow-column-in-row-${align}`, `.row { align-items: ${align} }`),
    inRow(`overflow-component-column-in-row-${align}`, `.row { align-items: ${align} }`, { component: true }),
  ]),
  {
    ...inRow("overflow-painted-column", `.row { align-items: center }
      .col { background-color: #888888; border: 4px solid #000000; padding: 0 10px }`),
    probes: [...squares, ["col", 6, 40], ["col", 6, 152]],
  },
  {
    name: "overflow-column-in-fixed-column",
    css: `${bounded} .outer { flex-direction: column; width: 300px; height: 100px; align-items: start }
      .after { width: 20px; height: 20px; flex-shrink: 0 }`,
    root: box("outer", "outer", { children: [column(), box("after", ["after", "g"])] }),
    steps: still,
    probes: [["after", 5, 5]],
  },
  {
    name: "overflow-column-kept-in-fixed-column",
    css: `${bounded} .outer { flex-direction: column; width: 300px; height: 100px; align-items: start }
      .col { flex-shrink: 0 } .after { width: 20px; height: 20px; flex-shrink: 0 }`,
    root: box("outer", "outer", { children: [column(), box("after", ["after", "g"])] }),
    steps: still,
    probes: [["after", 5, 5]],
  },
  {
    name: "overflow-two-columns-in-fixed-column",
    css: `${bounded} .outer { flex-direction: column; width: 300px; height: 100px; align-items: start }
      .col { flex-shrink: 0 } .tall { width: 50px; height: 80px; flex-shrink: 0 }`,
    root: box("outer", "outer", {
      children: [box("u", "col", { children: [box("a", ["tall", "r"])] }), box("v", "col", { children: [box("c", ["tall", "g"])] })],
    }),
    steps: still,
    probes: [["c", 5, 70]],
  },
  {
    name: "overflow-rows-in-fixed-column",
    css: `${bounded} .outer { flex-direction: column; width: 300px; height: 100px }
      .line { flex-direction: row } .tall { width: 50px; height: 80px; flex-shrink: 0 }`,
    root: box("outer", "outer", {
      children: [box("u", "line", { children: [box("a", ["tall", "r"])] }), box("v", "line", { children: [box("c", ["tall", "g"])] })],
    }),
    steps: still,
    probes: [["c", 5, 70]],
  },
  {
    name: "overflow-screen-height",
    css: `.page { width: 300px; flex-direction: column } .sq { width: 50px; height: 90px; flex-shrink: 0 } ${red}`,
    root: box("page", "page", { children: [0, 1, 2, 3, 4].map(i => box(`s${i}`, ["sq", i % 2 ? "g" : "r"])) }),
    steps: still,
    probes: [["s3", 5, 5]],
  },
  {
    name: "overflow-alignment-by-media",
    css: `${bounded} .row { align-items: center } @media (min-width: 600px) { .row { align-items: end } }`,
    root: box("row", "row", { children: [column(), column({ id: "own", component: true, children: [box("t1", ["sq", "r"]), box("t2", ["sq", "g"]), box("t3", ["sq", "b"])] })] }),
    steps: widths,
    probes: [],
  },
  {
    name: "overflow-list-of-a-for",
    css: `${bounded} .row { align-items: center }`,
    root: box("row", "row", { children: [box("col", "col", { children: [{ ...box(undefined, ["sq", "r"]), each: true }] })] }),
    steps: still,
    probes: [["i2", 5, 45]],
  },
  {
    name: "overflow-inline-flex-width",
    css: `${bounded} .narrow { flex-direction: column; width: 120px; align-items: start } .il { display: inline-flex }`,
    root: box("narrow", "narrow", { children: [box("il", "il", { children: three() })] }),
    steps: still,
    probes: [["s3", 45, 5]],
  },
  {
    name: "overflow-inside-horizontal-list",
    css: `${bounded} .l { width: 300px; height: 100px } .i { width: 60px; flex-shrink: 0; align-items: start }`,
    root: box("row", "row", {
      children: [{ tag: "VirtualList", id: "l", classes: ["l"], item: "i", count: 1, itemChildren: [column()] }],
    }),
    steps: still,
    probes: [],
  },
  {
    name: "overflow-inside-vertical-list",
    css: `${bounded} .page { width: 300px; flex-direction: column } .l { width: 200px; height: 200px }
      .i { width: 200px; height: 100px; flex-shrink: 0; align-items: start }`,
    root: box("page", "page", {
      children: [{ tag: "VirtualList", id: "l", classes: ["l"], item: "i", count: 1, direction: "vertical", itemChildren: [column()] }],
    }),
    steps: still,
    probes: [],
  },
  {
    name: "auto-height-list-in-auto-column",
    css: `.page { width: 300px; flex-direction: column } .l { width: 200px }
      .i { width: 50px; height: 50px; flex-shrink: 0; background-color: #ff0000 } .after { width: 20px; height: 20px; flex-shrink: 0 }`,
    root: box("page", "page", {
      // The plain HTML reference knows no `itemSize`, so this list has none; KILN-48 holds a list with it
      // to the DOM list.
      children: [{ tag: "VirtualList", id: "l", classes: ["l"], item: "i", count: 3, direction: "vertical", itemSize: null }, box("after", "after")],
    }),
    steps: still,
    probes: [],
  },
  // Columns which become a `KilnFlex`: children without width stretch, or one of them grows.
  ...["start", "center", "end"].map(align => ({
    name: `overflow-stretching-column-in-row-${align}`,
    css: `${bounded} .row { align-items: ${align} } .col { width: auto } .bar { height: 50px; flex-shrink: 0 }
      .wide { width: 60px; height: 1px; flex-shrink: 0 }`,
    root: box("row", "row", { children: [box("col", "col", { children: [box("w", "wide"),
      box("s1", ["bar", "r"]), box("s2", ["bar", "g"]), box("s3", ["bar", "b"])] })] }),
    steps: still,
    probes: [["s3", 5, 45]],
  })),
  {
    name: "overflow-growing-column-in-row",
    css: `${bounded} .row { align-items: center } .col { align-items: start } .fill { width: 50px; flex-grow: 1 }`,
    root: box("row", "row", { children: [box("col", "col", { children: [...three(), box("g", "fill")] })] }),
    steps: still,
    probes: squares,
  },
  // A component root as a flex item gets from its caller what a plain element gets (F4): `a` is the
  // component, `c` the element with the same style.
  ...[
    ["stretch-in-row", ".row { flex-direction: row }", ".i { }"],
    ["stretch-in-column", ".row { flex-direction: column }", ".i { }"],
    ["flex-zero-basis", ".row { flex-direction: row }", ".i { flex: 1 1 0px }"],
    ["fixed-basis", ".row { flex-direction: row; align-items: start }", ".i { flex: 0 0 120px; height: 40px }"],
    ["fixed-basis-in-column", ".row { flex-direction: column; align-items: start }", ".i { flex: 0 0 30px; width: 40px }"],
    ["shrinking-basis", ".row { flex-direction: row; column-gap: 8px }", ".i { flex: 0 1 200px }"],
    ["percent", ".row { flex-direction: row; align-items: start }", ".i { width: 30%; height: 50%; flex-shrink: 0 }"],
    ["percent-limits", ".row { flex-direction: row; align-items: start }",
      ".i { width: 200px; max-width: 25%; min-height: 40%; flex-shrink: 0 }"],
    ["aspect-ratio", ".row { flex-direction: row; align-items: start }", ".i { flex: 0 0 90px; aspect-ratio: 3 / 2 }"],
    ["margins", ".row { flex-direction: row }", ".i { margin: 5px 0 auto 12px; width: 50px; flex-shrink: 0 }"],
    ["align-self", ".row { flex-direction: row }", ".i { align-self: flex-end; width: 50px; height: 30px }"],
  ].map(([name, row, item]) => ({
    name: `component-item-${name}`,
    css: `.row { width: 300px; height: 100px } ${row} .i { flex-direction: column } ${item}
      .dot { width: 10px; height: 10px; flex-shrink: 0 } ${red}`,
    root: box("row", "row", {
      children: [box("a", ["i", "r"], { component: true, children: [box("d", "dot")] }),
        box("c", ["i", "g"], { children: [box("e", "dot")] })],
    }),
    steps: still,
    probes: [["a", 1, 1], ["c", 1, 1]],
  })),
  // One growing item with a maximum (several are the flex-limit cases below): component, then element.
  ...[true, false].map(component => ({
    name: `${component ? "component" : "element"}-item-grow-with-max`,
    css: `.row { flex-direction: row; width: 300px; height: 100px } .i { flex: 1; max-width: 90px; flex-direction: column }
      .dot { width: 10px; height: 10px; flex-shrink: 0 } .c { width: 20px; flex-shrink: 0 } ${red}`,
    root: box("row", "row", {
      children: [box("a", ["i", "r"], { component, children: [box("d", "dot")] }), box("c", ["c", "g"])],
    }),
    steps: still,
    probes: [["a", 1, 90], ["c", 1, 1]],
  })),
  {
    name: "component-item-stretched-by-class",
    css: `.row { flex-direction: row; width: 300px; height: 100px; align-items: start } .hot { align-items: stretch }
      .i { width: 50px; flex-direction: column } .dot { width: 10px; height: 10px; flex-shrink: 0 } ${red}`,
    root: box("row", "row", {
      toggle: ["hot"],
      children: [box("a", ["i", "r"], { component: true, children: [box("d", "dot")] })],
    }),
    steps: toggled,
    probes: [["a", 1, 1], ["a", 1, 90]],
  },
  {
    name: "component-item-in-horizontal-list",
    css: `.row { flex-direction: row; width: 300px; height: 100px } .l { width: 300px; height: 100px }
      .i { width: 80px; height: 100px; flex-shrink: 0 } .in { flex: 0 0 40px; height: 30px; margin-left: 6px } ${red}`,
    root: box("row", "row", {
      children: [{ tag: "VirtualList", id: "l", classes: ["l"], item: "i", count: 1,
        itemChildren: [box("a", ["in", "r"], { component: true })] }],
    }),
    steps: still,
    probes: [],
  },
  {
    name: "media-height-siblings",
    css: `.page { width: 320px; flex-direction: column; align-items: start }
      .sq { width: 100px; height: 50px; flex-shrink: 0 }
      @media (min-width: 600px) { .sq { height: 80px } } ${red}`,
    root: box("page", "page", { children: [box("a", ["sq", "r"]), box("c", ["sq", "g"])] }),
    steps: widths,
    probes: [["a", 5, 70], ["c", 5, 5]],
  },
  {
    name: "media-max-width-siblings",
    css: `.row { flex-direction: row; width: 300px; height: 100px; justify-content: center }
      .sq { width: 100px; height: 50px; flex-shrink: 1 } @media (max-width: 599px) { .sq { width: 200px } } ${red}`,
    root: box("row", "row", { children: [box("a", ["sq", "r"]), box("c", ["sq", "g"])] }),
    steps: widths,
    probes: [["a", 5, 5], ["c", 5, 5]],
  },
  {
    name: "media-min-and-max-width-leave-a-gap",
    css: `.row { flex-direction: row; width: 300px; height: 60px } .sq { width: 50px; height: 40px; flex-shrink: 0 }
      @media (max-width: 599px) { .sq { width: 100px } } @media (min-width: 600px) { .sq { width: 150px } } ${red}`,
    root: box("row", "row", { children: [box("a", ["sq", "r"])] }),
    steps: widths,
    probes: [["a", 5, 5]],
  },
  {
    name: "class-width-in-flexbox",
    css: `.row { flex-direction: row; width: 300px; height: 100px; justify-content: center }
      .sq { width: 100px; height: 50px } .big { width: 250px } ${red}`,
    root: box("row", "row", { children: [box("a", ["sq", "r"], { toggle: ["big"] }), box("c", ["sq", "g"])] }),
    steps: toggled,
    probes: [["a", 5, 5], ["c", 5, 5]],
  },
  {
    name: "class-width-and-colour",
    css: `.row { flex-direction: row; width: 300px; height: 100px }
      .sq { width: 100px; height: 50px; background-color: #ff0000; flex-shrink: 0 }
      .big { width: 150px; background-color: #00ff00 } .st { width: 20px; background-color: #0000ff; flex-shrink: 0 }`,
    root: box("row", "row", { children: [box("a", "sq", { toggle: ["big"] }), box("c", "st")] }),
    steps: toggled,
    probes: [["a", 5, 5], ["c", 5, 5]],
  },
  {
    name: "hover-active-focus-disabled",
    css: `${page} .k { width: 100px; height: 40px; background-color: #ff0000; border: 2px solid #ffffff }
      .k:hover { background-color: #00ff00 } .k:active { opacity: 0.5 } .k:focus { border-color: #0000ff }
      .k:focus-visible { opacity: 0.8 } .k:disabled { opacity: 0.3 }`,
    root: box("page", "page", { children: [button("a", "k"), button("d", "k", { disabled: true })] }),
    steps: [
      { width: 960 },
      { width: 960, hover: "a" },
      { width: 960, press: "a" },
      { width: 960 },
      { width: 960, focus: "a" },
      { width: 960, on: true },
    ],
    probes: [["a", 1, 20], ["a", 50, 20], ["d", 50, 20]],
  },
  {
    name: "hover-active-on-a-box-and-focus-on-an-input",
    css: `${page} .k { width: 100px; height: 40px; background-color: #ff0000 } .k:hover { background-color: #00ff00 }
      .k:active { background-color: #0000ff } .n { width: 100px; height: 40px; border: 4px solid #ff0000 }
      .n:focus { border-color: #00ff00 }`,
    root: box("page", "page", { children: [box("a", "k"), { tag: "Input", id: "n", classes: ["n"] }] }),
    steps: [{ width: 960 }, { width: 960, hover: "a" }, { width: 960, press: "a" }, { width: 960, focus: "n" }, { width: 960 }],
    probes: [["a", 50, 20], ["n", 1, 20]],
    // KilnInput puts its testTag inside the padding, so only its pixels are compared.
    skipRects: ["n"],
  },
  {
    name: "focus-visible-paint",
    css: `${page} .k { width: 100px; height: 40px; color: #ffffff; border: 2px solid #ffffff; border-radius: 4px;
        background-color: rgba(255, 0, 0, 0.5); margin-left: 20px; font-size: 20px }
      .hot { color: #ffff00 }
      .k:focus-visible { color: #000000; border-radius: 20px; opacity: 0.8; padding-left: 20px; border: 0;
        background-color: transparent; transform: translate(10px, 0) }
      .dark { background-color: #000080; width: 320px; height: 200px }`,
    root: box("page", ["page", "dark"], { children: [button("a", "k", { toggle: ["hot"], title: "IIII" })] }),
    steps: [{ width: 960 }, { width: 960, on: true }, { width: 960, focus: "a" }, { width: 960 }],
    probes: [["a", 1, 20], ["a", 10, 1], ["a", 90, 20], ["a", 100, 20]],
    ink: [{ id: "a" }],
  },
  {
    name: "class-transition",
    css: `${page} .k { width: 100px; height: 40px; background-color: #ff0000; border: 8px solid #ffffff;
        transition: transform 1600ms linear, border-color 1600ms linear, background-color 1600ms linear,
          opacity 1600ms linear }
      .hot { transform: translate(64px, 0); border-color: #00ff00; background-color: #0000ff; opacity: 0.5 }`,
    root: box("page", "page", { children: [box("a", "k", { toggle: ["hot"] })] }),
    steps: timeline([0, 800, 1600]),
    probes: [["a", 80, 20], ["a", 68, 4]],
  },
  {
    name: "transition-takes-the-duration-of-the-new-state",
    css: `${page} .k { width: 40px; height: 40px; background-color: #ff0000; transition: width 6400ms linear }
      .hot { width: 200px; transition-duration: 1600ms }`,
    root: box("page", "page", { children: [box("a", "k", { toggle: ["hot"] })] }),
    steps: timeline([0, 800, 1600]),
    probes: [],
  },
  {
    name: "finite-keyframes",
    css: `@keyframes rise { from { opacity: 0; transform: translate(0, 64px) } to { opacity: 1; transform: translate(0, 0) } }
      ${page} .k { width: 100px; height: 40px; background-color: #ff0000; animation: rise 3200ms linear 1 both }`,
    root: box("page", "page", { children: [box("a", "k")] }),
    steps: [0, 1600, 3200, 3600].map(time => ({ width: 960, time })),
    probes: [["a", 50, 20]],
    onMount: true,
  },
  {
    name: "keyframes-of-geometry-and-colour",
    css: `@keyframes grow { 0% { width: 40px; background-color: #ff0000 } 50% { width: 200px; background-color: #00ff00 }
        100% { width: 40px; background-color: #0000ff } }
      ${page} .k { width: 40px; height: 40px; background-color: #000000 }
      .hot { animation: grow 6400ms linear 1 }`,
    root: box("page", "page", { children: [box("a", "k", { toggle: ["hot"] })] }),
    steps: timeline([0, 1600, 3200, 4800, 6800]),
    probes: [["a", 20, 20]],
  },
  {
    name: "starting-style",
    css: `${page} .k { width: 100px; height: 40px; background-color: #ff0000; opacity: 1; transition: opacity 3200ms linear }
      @starting-style { .k { opacity: 0 } }`,
    root: box("page", "page", { children: [box("a", "k")] }),
    steps: [0, 1600, 3200].map(time => ({ width: 960, time })),
    probes: [["a", 50, 20]],
    onMount: true,
  },
  {
    name: "leaving-every-property",
    css: `${page} .k { width: 100px; height: 40px; background-color: #ff0000;
        transition: background-color 3200ms linear, transform 3200ms linear, width 3200ms linear }
      .k:leaving { background-color: #0000ff; transform: translate(64px, 0); width: 200px }`,
    root: box("page", "page", { children: [box("a", "k", { leaveWhenOn: true })] }),
    steps: timeline([0, 1600]),
    probes: [["a", 90, 20]],
  },
  {
    name: "virtual-list",
    css: `.r { width: 300px; height: 100px; flex-direction: row } .l { flex: 1; margin-left: 20px; column-gap: 8px }
      .i { width: 60px; height: 20px; flex-shrink: 0; background-color: #ff0000 }
      @media (min-width: 600px) { .l { column-gap: 16px } }`,
    root: box("r", "r", { children: [{ tag: "VirtualList", id: "l", classes: ["l"], item: "i", count: 3 }] }),
    steps: widths,
    probes: [],
  },
  {
    name: "display-none-by-media-and-class",
    css: `.row { flex-direction: row; column-gap: 10px; width: 300px; height: 60px }
      .sq { width: 50px; height: 50px; flex-shrink: 0 } .tablet { display: none } .gone { display: none }
      .never { display: none }
      @media (min-width: 600px) { .tablet { display: flex } } ${red}`,
    root: box("row", "row", {
      children: [box("a", ["sq", "r"], { toggle: ["gone"] }), box("n", ["sq", "g", "never"], { component: true }),
        box("t", ["sq", "g", "tablet"]), box("c", ["sq", "b"])],
    }),
    steps: [{ width: 360 }, { width: 960 }, { width: 960, on: true }, { width: 360, on: true }, { width: 360 }],
    probes: [],
  },
  {
    name: "position-by-media",
    css: `.wrap { position: relative; width: 300px; height: 200px; flex-direction: column; row-gap: 10px }
      .sq { width: 80px; height: 40px; flex-shrink: 0 }
      @media (min-width: 600px) { .float { position: absolute; right: 8px; bottom: 8px } } ${red}`,
    root: box("wrap", "wrap", { children: [box("a", ["sq", "r"]), box("f", ["sq", "g", "float"]), box("c", ["sq", "b"])] }),
    steps: widths,
    probes: [],
  },
  {
    name: "component-root-follows-its-own-class",
    css: `.row { flex-direction: row; width: 300px; height: 100px; align-items: start }
      .sq { width: 50px; height: 40px; flex-shrink: 0 } .hot { flex-grow: 1; align-self: flex-end; margin-left: 12px }
      ${red}`,
    root: box("row", "row", {
      children: [box("a", ["sq", "r"]), box("x", ["sq", "g"], { toggle: ["hot"], component: true })],
    }),
    steps: toggled,
    probes: [],
  },
  {
    name: "component-root-z-index-by-state",
    css: `.row { flex-direction: row; width: 300px; height: 60px }
      .k { width: 60px; height: 40px; flex-shrink: 0; position: relative }
      .hot { z-index: 2 } .over { width: 60px; height: 40px; flex-shrink: 0; position: relative; left: -30px; z-index: 1 }
      ${red}`,
    root: box("row", "row", { children: [box("x", ["k", "r"], { toggle: ["hot"], component: true }), box("c", ["over", "g"])] }),
    steps: toggled,
    probes: [["x", 45, 20]],
  },
  {
    name: "parent-alignment-and-direction-by-media",
    css: `.row { flex-direction: column; width: 300px; height: 120px; align-items: center }
      .sq { width: 50px; height: 30px; flex-shrink: 0 }
      @media (min-width: 600px) { .row { flex-direction: row; align-items: end; column-gap: 12px } } ${red}`,
    root: box("row", "row", { children: [box("a", ["sq", "r"]), box("c", ["sq", "g"])] }),
    steps: widths,
    probes: [],
  },
  {
    name: "parent-padding-and-justify-by-class",
    css: `.row { flex-direction: row; width: 300px; height: 80px } .hot { justify-content: end; padding: 10px; column-gap: 6px }
      .sq { width: 50px; height: 30px; flex-shrink: 0 } ${red}`,
    root: box("row", "row", { toggle: ["hot"], children: [box("a", ["sq", "r"]), box("c", ["sq", "g"])] }),
    steps: toggled,
    probes: [],
  },
  {
    name: "absolute-insets-by-media",
    css: `.wrap { position: relative; width: 300px; height: 200px }
      .p { position: absolute; left: 10px; right: 10px; top: 10px; height: 40px }
      @media (min-width: 600px) { .p { left: auto; width: 80px; height: 60px; top: 30px } } ${red}`,
    root: box("wrap", "wrap", { children: [box("a", ["p", "r"])] }),
    steps: widths,
    probes: [["a", 5, 5]],
  },
  {
    name: "border-presence-and-absolute-child",
    css: `.wrap { position: relative; width: 120px; height: 80px; background-color: #0000ff }
      .hot { border: 4px solid #ffffff } .p { position: absolute; left: 0; top: 0; width: 40px; height: 30px } ${red}`,
    root: box("wrap", "wrap", { toggle: ["hot"], children: [box("a", ["p", "r"])] }),
    steps: toggled,
    probes: [["a", 2, 2], ["wrap", 2, 60]],
  },
  {
    name: "transform-function-order",
    css: `${page} .k { width: 40px; height: 40px; margin-left: 60px; transform-origin: 0 0 }
      .one { transform: scale(2) translate(10px, 0) } .two { transform: translate(10px, 0) scale(2) }
      .turn { transform: translate(40px, 0) rotate(90deg) } ${red}`,
    root: box("page", "page", { children: [box("a", ["k", "r", "one"]), box("c", ["k", "g", "two"]), box("e", ["k", "b", "turn"])] }),
    steps: [{ width: 960 }],
    probes: [["a", 2, 2], ["c", 2, 2], ["e", 2, 2]],
    // Rectangles of transformed boxes: Compose reports the moved origin and the layout size.
    originsOnly: ["a", "c"],
    skipRects: ["e"],
  },
  {
    name: "text-by-media-and-class",
    css: `${page} .t { font-size: 14px; line-height: 20px; color: #ff0000; width: 200px }
      .hot { color: #00ff00; font-size: 28px; line-height: 40px }
      @media (min-width: 600px) { .t { text-align: end } }`,
    root: box("page", "page", { children: [text("a", "t", { toggle: ["hot"] })] }),
    steps: [{ width: 360 }, { width: 960 }, { width: 960, on: true }],
    probes: [],
    ink: [{ id: "a", to: 0.5 }, { id: "a", from: 0.5 }],
  },
  // Negative margins (KILN-10c): drawn over the previous element, neighbours move in.
  overlap("left", ".n { margin-left: -20px }", triple(), [["c", 1, 1], ["e", 1, 1]]),
  overlap("right", ".n { margin-right: -20px }", triple(), [["c", 90, 1], ["e", 1, 1]]),
  overlap("both-sides", ".n { margin-left: -20px; margin-right: -10px }", triple(), [["c", 1, 1], ["e", 1, 1]]),
  overlap("mixed-signs", ".n { margin-left: -20px; margin-right: 10px }", triple(), [["c", 1, 1], ["e", 1, 1]]),
  overlap("gap", ".row { gap: 12px } .n { margin-left: -20px }", triple(), [["c", 1, 1], ["e", 1, 1]]),
  overlap("in-flexbox", ".row { flex-wrap: wrap; align-content: flex-start } .n { margin-left: -20px }", triple(), [["c", 1, 1], ["e", 1, 1]]),
  // A flex container whose content fits: no item shrinks, so the size is still the given one.
  overlap("in-fitting-flexbox", ".row { gap: 10px; justify-content: space-between } .w { width: 100px; height: 40px; margin-left: -20px }",
    [box("a", ["p", "r"]), box("c", ["w", "g"]), box("e", ["p", "b"])], [["c", 1, 1], ["e", 1, 1]]),
  overlap("beside-growing", ".a { flex: 1 } .n { margin-left: -20px }",
    [box("a", ["a", "r"]), box("c", ["m", "g", "n"]), box("e", ["p", "b"])], [["c", 1, 1], ["e", 1, 1]]),
  overlap("by-media", "@media (min-width: 600px) { .n { margin-left: -20px } }", triple(), [], { steps: widths }),
  overlap("by-class", ".n { flex-shrink: 0 } .hot { margin-left: -20px }", triple({ toggle: ["hot"] }), [], { steps: toggled }),
  overlap("cross-start", ".row { align-items: flex-start } .n { margin-top: -10px }", triple(), [["c", 1, 20]]),
  overlap("cross-center", ".row { align-items: center } .n { margin-top: -10px }", triple(), [["c", 1, 1]]),
  overlap("cross-end", ".row { align-items: flex-end } .n { margin-bottom: -10px }", triple(), [["c", 1, 1]]),
  overlap("component", ".n { margin-left: -20px }",
    [box("a", ["p", "r"]), box("c", ["m", "g", "n"], { component: true }), box("e", ["p", "b"])], [["c", 1, 1], ["e", 1, 1]]),
  {
    name: "negative-margin-column",
    css: `.col { flex-direction: column; width: 300px; height: 300px; align-items: start }
      .p { width: 60px; height: 40px; flex-shrink: 0 } .top { margin-top: -10px } .bottom { margin-bottom: -10px }
      .side { margin-left: -10px } .all { margin: -10px } ${red}`,
    root: box("col", "col", { children: [box("a", ["p", "r"]), box("c", ["p", "g", "top"]), box("d", ["p", "b", "bottom"]),
      box("e", ["p", "r"]), box("f", ["p", "g", "side"]), box("h", ["p", "b", "all"]), box("k", ["p", "r"])] }),
    steps: still,
    probes: [["c", 1, 1], ["e", 1, 1], ["k", 1, 1]],
  },
  {
    name: "negative-margin-absolute",
    css: `.host { position: relative; width: 300px; height: 100px }
      .q { position: absolute; width: 20px; height: 20px } .a { left: 50px; top: 30px; margin-left: -10px; margin-top: -5px }
      .c { right: 40px; bottom: 30px; margin-right: -10px; margin-bottom: -5px }
      .d { left: 100px; top: 30px; margin-left: 10px; margin-top: 5px }
      .e { right: 100px; bottom: 30px; margin-right: 10px; margin-bottom: 5px } ${red}`,
    root: box("host", "host", { children: [box("a", ["q", "a", "r"]), box("c", ["q", "c", "g"]), box("d", ["q", "d", "b"]),
      box("e", ["q", "e", "r"])] }),
    steps: still,
    probes: [["a", 1, 1]],
  },
  // KILN-25: stretched between insets which, with the margins, are below zero.
  {
    name: "negative-margin-absolute-stretched",
    css: `${page} .host { position: relative; width: 200px; height: 100px; flex-shrink: 0; margin: 20px 40px }
      .a { position: absolute; left: -10px; right: -10px; top: 10px; height: 20px }
      .c { position: absolute; left: 0; right: 0; top: 40px; height: 20px; margin: 0 -10px }
      .d { position: absolute; top: -10px; bottom: -10px; left: 100px; width: 20px } ${red}`,
    root: box("page", "page", { children: [box("host", ["host"], { children: [box("a", ["a", "r"]), box("c", ["c", "g"]),
      box("d", ["d", "b"])] })] }),
    steps: still,
    probes: [["a", 1, 1], ["c", 1, 1], ["d", 1, 1]],
  },
  // KILN-25: no parent here carries the margin of the root of a component.
  {
    name: "negative-margin-root",
    css: `.root { margin: -10px 0 0 -10px; width: 100px; height: 40px; flex-direction: row }
      .k { width: 20px; height: 20px; flex-shrink: 0 } ${red}`,
    root: box("root", ["root", "r"], { children: [box("k", ["k", "g"])] }),
    steps: still,
    // Inside the screen: the corner of `k` is beyond its edge.
    probes: [["k", 15, 15]],
  },
  {
    name: "root-margin",
    css: `.root { margin: 10px 0 0 30px; width: 100px; height: 40px; flex-direction: row }
      .k { width: 20px; height: 20px; flex-shrink: 0 } ${red}`,
    root: box("root", ["root", "r"], { children: [box("k", ["k", "g"])] }),
    steps: still,
    probes: [["k", 1, 1]],
  },
  {
    name: "root-margin-auto",
    css: `.root { margin: 10px auto 0; width: 100px; height: 40px; flex-direction: row }
      .k { width: 20px; height: 20px; flex-shrink: 0 } ${red}`,
    root: box("root", ["root", "r"], { children: [box("k", ["k", "g"])] }),
    steps: still,
    probes: [["k", 1, 1]],
  },
  {
    name: "negative-margin-absolute-component",
    css: `.host { position: relative; width: 300px; height: 100px }
      .q { position: absolute; width: 20px; height: 20px; left: 50px; top: 30px; margin-left: -10px; margin-top: -5px } ${red}`,
    root: box("host", "host", { children: [box("a", ["q", "r"], { component: true })] }),
    steps: still,
    probes: [["a", 1, 1]],
  },
  // KILN-25: `overflow-wrap: normal` keeps a long word whole; it reaches past the box from the start of
  // the line, whatever the alignment. The box keeps the width its parent gives it.
  ...["left", "center", "right"].map(align => ({
    name: `overflow-wrap-normal-${align}`, word: "Достопримечательности",
    css: `.page { width: 320px; height: 200px; flex-direction: column; align-items: start }
      .w { width: 240px; flex-direction: column; align-items: start; flex-shrink: 0 }
      .t { width: 40px; font-size: 14px; line-height: 20px; color: #ff0000; text-align: ${align} }`,
    root: box("page", "page", { children: [box("w", "w", { children: [text("a", "t")] })] }),
    steps: still, probes: [], ink: [{ id: "w", from: 0, to: 0.15 }, { id: "w", from: 0.3, to: 1 }],
  })),
  ...[["auto", ""], ["min-zero", "min-width: 0"],
    ["shrink", "width: 40px; min-width: 0"], ["clamp", "width: 60px; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2"]]
    .map(([name, css]) => ({
      name: `overflow-wrap-normal-item-${name}`, word: "Достопримечательности",
      css: `.page { width: 320px; height: 200px; flex-direction: column; align-items: start }
        .row { flex-direction: row; width: 100px; align-items: flex-start; flex-shrink: 0 }
        .t { font-size: 14px; line-height: 20px; ${css} } .k { width: 40px; height: 20px; flex-shrink: 0 } ${red}`,
      root: box("page", "page", { children: [box("row", "row", { children: [text("a", "t"), box("c", ["k", "g"])] })] }),
      steps: still, probes: [],
    })),
  {
    name: "nowrap-reaches-past-its-box", word: "Hello world, hello again and again",
    css: `.page { width: 320px; height: 200px; flex-direction: column; align-items: start }
      .w { width: 240px; flex-direction: column; align-items: start; flex-shrink: 0 }
      .t { width: 40px; font-size: 14px; line-height: 20px; color: #ff0000; white-space: nowrap }`,
    root: box("page", "page", { children: [box("w", "w", { children: [text("a", "t")] })] }),
    steps: still, probes: [], ink: [{ id: "w", from: 0.3, to: 1 }],
  },
  // `overflow-wrap: anywhere` is what Compose does with a word longer than its line. `normal` is not
  // available there: docs/dev/compose-differences.md, section 5.
  ...[["cyrillic", "Достопримечательности", 40], ["file", "Season_01_Episode_02_2160p.mkv", 120]].map(([name, word, width]) => ({
    name: `overflow-wrap-anywhere-${name}`, word,
    css: `.page { width: ${width}px; height: 300px; flex-direction: column; align-items: start }
      .t { font-size: 14px; line-height: 20px; overflow-wrap: anywhere }`,
    root: box("page", "page", { children: [text("a", "t")] }),
    steps: still,
    probes: [],
  })),
  // Negative margins of unknown size which stock modifiers still express: the distance to the
  // neighbour absorbs a main axis margin, a stretched item takes its parent's size, insets take both.
  ...[["auto-top", "", ".n { margin-top: -10px }"],
    ["auto-bottom", "", ".n { margin-bottom: -6px }"],
    ["auto-first", ".col { padding: 16px }", ".t { margin-top: -10px }"],
    ["auto-last", ".col { padding: 16px }", ".z { margin-bottom: -10px }"],
    ["auto-flexbox", ".col { justify-content: center; height: 300px } .t { flex-grow: 1 }", ".n { margin-top: -10px }"]]
    .map(([name, column, item]) => ({
      name: `negative-margin-${name}`,
      css: `.col { flex-direction: column; width: 224px; gap: 14px; align-items: start } ${column}
        .t { width: 180px; height: 40px; flex-shrink: 0 } .n { width: 100px; flex-direction: column; flex-shrink: 0 }
        .d { width: 80px; height: 30px; flex-shrink: 0 } .z { width: 180px; height: 20px; flex-shrink: 0 } ${item} ${red}`,
      root: box("col", "col", { children: [box("a", ["t", "r"]), box("c", ["n", "g"], { children: [box("f", "d")] }),
        box("e", ["z", "b"])] }),
      steps: still,
      probes: [],
    })),
  ...[["row", "column"], ["column", "row"]].map(([direction, other]) => {
    const [main, cross] = direction === "row" ? ["width", "height"] : ["height", "width"];
    const [side, far] = direction === "row" ? ["top", "bottom"] : ["left", "right"];
    return {
      name: `negative-margin-stretch-in-${direction}`,
      css: `.host { flex-direction: ${direction}; width: 300px; height: 100px } .n { ${main}: 100px; flex-shrink: 0; margin-${side}: -10px }
        .m { ${main}: 80px; flex-shrink: 0; margin-${side}: -10px; margin-${far}: -6px } .p { ${main}: 40px; flex-shrink: 0 } ${red}`,
      root: box("host", "host", { children: [box("a", ["p", "r"]), box("c", ["n", "g"]), box("e", ["m", "b"])] }),
      steps: still,
      probes: [],
    };
  }),
  // Fragments shaped like the application screens: a card caption pulled up to its title, and a
  // highlighted block which sticks out of its column on both sides.
  {
    name: "negative-margin-card-caption",
    css: `.col { flex-direction: column; width: 112px; gap: 7px } .img { height: 63px; flex-shrink: 0 }
      .title { font-size: 15px; line-height: 19px; height: 38px; overflow: hidden }
      .note { font-size: 12px; line-height: 16px; margin-top: -5px } ${red}`,
    root: box("col", "col", { children: [box("a", ["img", "r"]), text("c", "title"), text("e", "note")] }),
    steps: still,
    probes: [],
  },
  {
    name: "negative-margin-highlighted-block",
    css: `.host { flex-direction: column; width: 520px } .head { flex-direction: row; gap: 12px; margin-top: 24px }
      .k { width: 60px; height: 24px } .n { position: relative; margin: 12px -12px 0; padding: 10px 12px; flex-direction: column }
      .line { font-size: 13px; line-height: 18px; margin-top: 12px } ${red}`,
    root: box("host", "host", { children: [box("head", "head", { children: [box("a", ["k", "r"])] }),
      box("c", ["n", "g"], { children: [text("f", "line")] }), text("e", "line")] }),
    steps: still,
    probes: [],
  },
  // The third kind: negative margins on text lines and rows, which only `KilnFlex` expresses.
  {
    name: "negative-margin-tight-lines",
    css: `.col { flex-direction: column; width: 320px }
      .h { font-size: 18px; line-height: 24px; padding: 0 4px; margin-block: -2px }
      .s { font-size: 13px; line-height: 18px; padding: 4px 4px 0; margin-block: -2px }
      .z { width: 200px; height: 20px } ${red}`,
    root: box("col", "col", { children: [text("a", "h"), text("c", "s"), box("e", ["z", "b"])] }),
    steps: still,
    probes: [],
  },
  {
    name: "negative-margin-centred-text",
    css: `.col { flex-direction: column; width: 320px } .row { flex-direction: row; align-items: center; gap: 12px }
      .t { font-size: 15px; line-height: 20px; margin-block: -4px } .z { width: 200px; height: 20px } ${red}`,
    root: box("col", "col", { children: [box("a", "row", { children: [text("c", "t")] }), box("e", ["z", "b"])] }),
    steps: still,
    probes: [],
  },
  {
    name: "negative-margin-stretch-auto-width-block",
    css: `.host { flex-direction: column; width: 300px } .h { height: 30px }
      .n { position: relative; margin: 12px -24px 0; padding: 10px 24px; flex-direction: column } .d { width: 80px; height: 30px } ${red}`,
    root: box("host", "host", { children: [box("a", ["h", "r"]), box("c", ["n", "g"], { children: [box("f", ["d", "b"])] }),
      box("e", ["h", "r"])] }),
    steps: still,
    probes: [],
  },
  ...[["positive", "left: 50px; right: 50px; margin-left: -10px; margin-right: -10px"],
  ].map(([name, edges]) => ({
    name: `negative-margin-absolute-stretch-${name}`,
    css: `.w { width: 300px; height: 100px; padding-left: 40px } .host { position: relative; width: 200px; height: 100px }
      .q { position: absolute; ${edges}; top: 30px; height: 20px } ${red}`,
    root: box("w", "w", { children: [box("host", "host", { children: [box("a", ["q", "r"])] })] }),
    steps: still,
    probes: [],
  })),
  // A flex child needs a flex container where CSS shares no free space with it: a content-sized column which
  // Compose measures without a bound, and a row which has to shrink the items beside it.
  {
    name: "grow-in-content-sized-column",
    css: `.row { flex-direction: row; width: 300px; height: 100px; align-items: flex-start } .col { flex-direction: column; align-items: flex-start }
      .g { flex: 1; flex-direction: column } .d { width: 40px; height: 30px; flex-shrink: 0 } .s { width: 40px; height: 20px } ${red}`,
    root: box("row", "row", { children: [box("col", "col", { children: [
      box("a", ["g"], { children: [box("f", ["d", "r"])] }), box("c", ["s", "b"])] })] }),
    steps: still,
    probes: [["f", 1, 1], ["c", 1, 1]],
  },
  // KILN-27: what the retired KCSS0014, KCSS0015 and KCSS0016 forbade for the stock `FlexBox`.
  ...["row", "column"].flatMap(direction => {
    const [main, cross, other] = direction === "row" ? ["width", "height", "column"] : ["height", "width", "row"];
    const host = `.host { flex-direction: ${direction}; ${main}: 240px; ${cross}: 100px; align-items: flex-start }
      .i { ${cross}: 40px } .f { flex: 1 } .s { ${main}: 120px; ${cross}: 40px; flex-shrink: 0 } ${red}`;
    const abc = (a, c, e) => box("host", "host", { children: [box("a", ["i", "r", ...a]), box("c", ["i", "g", ...c]), box("e", ["i", "b", ...e])] });
    const fixed = (name, css, root) => ({ name: `${name}-${direction}`, css: `${host} ${css}`, root, steps: still, probes: [] });
    return [
      fixed("flex-limit-max", `.m { max-${main}: 40px }`, abc(["f", "m"], ["f"], ["f"])),
      fixed("flex-limit-max-cascade", `.m { max-${main}: 30px } .n { max-${main}: 60px }`, abc(["f", "m"], ["f", "n"], ["f"])),
      fixed("flex-limit-max-percent", `.m { max-${main}: 10% } .n { max-${main}: 50% }`, abc(["f", "m"], ["f", "n"], ["f"])),
      fixed("flex-limit-min-basis", `.g { flex: 1 1 20px } .m { min-${main}: 150px }`, abc(["g", "m"], ["g"], ["g"])),
      fixed("flex-limit-min-shrink", `.w { flex: 1 1 200px } .m { min-${main}: 160px }`, abc(["w", "m"], ["w"], ["w"])),
      fixed("flex-limit-both", `.m { min-${main}: 130px } .n { max-${main}: 20px } .g { flex: 1 1 30px }`, abc(["g", "m"], ["g", "n"], ["g"])),
      fixed("flex-limit-weighted", `.a { flex: 3 1 0px; max-${main}: 50px } .c { flex: 1 1 0px } .e { flex: 2 1 10px }`, abc(["a"], ["c"], ["e"])),
      { name: `flex-limit-wrap-${direction}`, css: `${host} .host { flex-wrap: wrap; align-content: flex-start } .g { flex: 1 1 100px } .m { max-${main}: 70px }`,
        root: abc(["g", "m"], ["g"], ["g"]), steps: still, probes: [] },
      { name: `flex-limit-nested-${direction}`, css: `${host} .in { display: flex; flex-direction: ${direction}; flex: 1; ${cross}: 60px } .m { max-${main}: 25px }`,
        root: box("host", "host", { children: [box("a", ["in", "r"], { children: [box("f", ["i", "f", "m", "g"]), box("h", ["i", "f", "b"])] }),
          box("c", ["s", "g"])] }), steps: still, probes: [] },
      { name: `flex-limit-by-class-${direction}`, css: `${host} .m { max-${main}: 30px }`,
        root: box("host", "host", { children: [box("a", ["i", "f", "r"], { toggle: ["m"] }), box("c", ["i", "f", "g"])] }), steps: toggled, probes: [] },
      // `overflow: hidden` removes the automatic minimum of a shrinking item.
      ...[["auto", ""], ["basis", "flex-basis: 200px;"], ["max", `max-${main}: 210px;`], ["min", `min-${main}: 150px;`]].map(([name, css]) =>
        fixed(`flex-clip-${name}`, `.o { overflow: hidden; ${css} } .big { ${main}: 200px; ${cross}: 20px; flex-shrink: 0 } .k { ${main}: 80px; flex-shrink: 0 }`,
          box("host", "host", { children: [box("a", ["o", "r"], { children: [box("f", ["big", "b"])] }), box("c", ["i", "k", "g"])] }))),
      fixed("flex-clip-two", `.o { overflow: hidden } .big { ${main}: 200px; ${cross}: 20px; flex-shrink: 0 } .big2 { ${main}: 100px; ${cross}: 20px; flex-shrink: 0 }`,
        box("host", "host", { children: [box("a", ["o", "r"], { children: [box("f", ["big", "b"])] }),
          box("c", ["o", "g"], { children: [box("h", ["big2", "r"])] })] })),
      fixed("flex-clip-nested", `.o { overflow: hidden; display: flex; flex-direction: ${direction} } .big { ${main}: 200px; ${cross}: 20px; flex-shrink: 0 } .k { ${main}: 80px; flex-shrink: 0 }`,
        box("host", "host", { children: [box("a", ["o", "r"], { children: [box("f", ["o", "g"], { children: [box("h", ["big", "b"])] })] }),
          box("c", ["i", "k", "g"])] })),
      { name: `flex-clip-wrap-${direction}`, css: `${host} .host { flex-wrap: wrap; align-content: flex-start } .o { overflow: hidden } .big { ${main}: 400px; ${cross}: 20px; flex-shrink: 0 } .k { ${main}: 80px }`,
        root: box("host", "host", { children: [box("a", ["o", "r"], { children: [box("f", ["big", "b"])] }), box("c", ["i", "k", "g"])] }), steps: still, probes: [] },
    ];
  }),
  ...["text", "ellipsis"].map(kind => ({
    name: `flex-clip-long-word-${kind}`, word: "Достопримечательности",
    css: `.row { flex-direction: row; width: 140px; align-items: flex-start; gap: 8px }
      .t { font-size: 14px; line-height: 20px; overflow: hidden; ${kind === "ellipsis" ? "white-space: nowrap; text-overflow: ellipsis" : ""} }
      .k { width: 40px; height: 20px; flex-shrink: 0 } ${red}`,
    root: box("row", "row", { children: [text("a", "t"), box("c", ["k", "g"])] }),
    steps: still, probes: [],
  })),
  ...[
    ["row", "", "", [box("p", ["p", "g"]), box("q", ["q", "b"])]],
    ["padded", "", ".in { padding: 7px 0 0; margin-top: 3px }", [box("p", ["p", "g"])]],
    ["column", "", ".in { flex-direction: column }", [box("p", ["p", "g"]), box("q", ["q", "b"])]],
    ["align-self", ".row { align-items: flex-start } .x, .in { align-self: baseline }", "", [box("p", ["p", "g"])]],
    ["wrap", ".row { flex-wrap: wrap; align-content: flex-start }", "", [box("p", ["p", "g"]), box("q", ["q", "b"])]],
    ["deep", "", ".d { flex-direction: column } .e { flex-direction: row; margin-top: 4px }",
      [box("d", "d", { children: [box("m", "e", { children: [box("p", ["p", "g"])] }), box("q", ["q", "b"])] })]],
    ["baseline-inside", "", ".in { align-items: baseline }", [box("p", ["p", "g"]), box("q", ["q", "b"])]],
    ["absolute-inside", "", ".in { position: relative; width: 30px; height: 30px } .z { position: absolute; left: 0; top: 0; width: 5px; height: 5px }",
      [box("z", ["z", "b"]), box("p", ["p", "g"])]],
    ["clip-inside", "", ".in { overflow: hidden }", [box("p", ["p", "g"])]],
    ["justify-inside", "", ".in { flex-direction: column; height: 60px; justify-content: flex-end }", [box("p", ["p", "g"])]],
  ].map(([name, host, inner, children]) => ({
    name: `flex-baseline-${name}`,
    css: `.row { flex-direction: row; width: 300px; height: 120px; align-items: baseline } .x { width: 40px; height: 50px }
      .in { flex-direction: row } .p { width: 30px; height: 20px; flex-shrink: 0 } .q { width: 30px; height: 35px; flex-shrink: 0 }
      ${host} ${inner} ${red}`,
    root: box("row", "row", { children: [box("a", ["x", "r"]), box("c", "in", { children })] }),
    steps: still, probes: [],
  })),
  // A component cannot see that its caller aligns it by baseline: compose-differences.md, section 5.
  {
    name: "flex-baseline-component", css: `.row { flex-direction: row; width: 300px; height: 120px; align-items: baseline }
      .x { width: 40px; height: 50px } .in { flex-direction: row } .p { width: 30px; height: 20px; flex-shrink: 0 }
      .q { width: 30px; height: 35px; flex-shrink: 0 } ${red}`,
    root: box("row", "row", { children: [box("a", ["x", "r"]), box("c", "in", { component: true, children: [box("p", ["p", "g"]), box("q", ["q", "b"])] })] }),
    steps: still, probes: [],
  },
  {
    name: "flex-baseline-text", word: "Ag",
    css: `.row { flex-direction: row; width: 300px; height: 120px; align-items: baseline } .t { font-size: 28px; line-height: 40px }
      .s { font-size: 12px; line-height: 16px } .in { flex-direction: column; padding-top: 5px } ${red}`,
    root: box("row", "row", { children: [text("a", "t"), box("c", "in", { children: [text("p", "s"), text("q", "t")] })] }),
    steps: still, probes: [],
  },
  // KILN-27: negative margins which were not expressed by the stock containers.
  overlap("content-sized", ".row { gap: 0 } .c { flex-direction: row; margin-left: -20px } .d { width: 100px; height: 40px; flex-shrink: 0 }",
    [box("a", ["p", "r"]), box("c", ["c", "g"], { children: [box("f", "d")] }), box("e", ["p", "b"])], []),
  overlap("growing", ".c { flex: 1; height: 40px; margin-left: -20px }",
    [box("a", ["p", "r"]), box("c", ["c", "g"]), box("e", ["p", "b"])], []),
  overlap("shrinking", ".row { width: 200px } .m { flex-shrink: 1 } .c { margin-left: -20px }",
    [box("a", ["m", "r"]), box("c", ["m", "g", "c"]), box("e", ["m", "b"])], []),
  {
    name: "grow-beside-shrinking-items",
    css: `.row { flex-direction: row; height: 100px } .a { flex: 1; height: 40px } .w { width: 600px; height: 40px } ${red}`,
    root: box("row", "row", { children: [box("a", ["a", "r"]), box("c", ["w", "g"]), box("e", ["w", "b"])] }),
    steps: still,
    probes: [],
  },
// KILN-26: block containers, slots, wrapping of a button and text in a block against Chromium.
  ...[
    ["kinds", "", [box("a", ["h", "r"]), box("w", ["w50", "g"]), text("t", ["tb"]), button("b", ["b"], { title: "IIII" }), box("n", ["blk", "pad"], { children: [box("m", ["h", "b"])] })]],
    ["text-align", ".blk { text-align: center; color: #ff0000 }", [box("t", ["blk"], { title: "IIII" }), text("u", ["tb"]), button("b", ["b"], { title: "IIII" })]],
    ["margins", "", [box("a", ["h", "w50", "auto", "r"]), box("c", ["h", "side", "g"]), box("d", ["h", "pct", "b"]), box("e", ["h", "max", "r"])]],
    ["overflow", ".blk { height: 50px }", [box("a", ["h", "r"]), box("c", ["h", "g"]), box("d", ["h", "b"])]],
    ["button-kids", "", [button("b", ["pad", "g"], { children: [box("m", ["w50", "h", "b"]), box("k", ["w50", "h", "r"])] })]],
    ["scroll", ".blk { height: 50px; overflow-y: auto }", [box("a", ["h", "r"]), box("c", ["h", "g"]), box("d", ["h", "b"])]],
    ["mixed-flex", "", [box("a", ["h", "r"]), box("f", ["gap"], { children: [box("k", ["w50", "h", "g"]), box("l", ["w50", "h", "b"])] }), text("t", ["tb"])]],
  ].map(([name, extra, children]) => ({
    name: `block-${name}`,
    ink: name === "text-align" ? ["t", "u"].flatMap(thirds) : undefined,
    css: `.page { width: 320px; height: 300px; flex-direction: column } .blk { display: block; width: auto } .tb { display: block } .h { height: 30px } .w50 { width: 50px; height: 20px }
      .pad { padding: 5px 8px } .b { padding: 2px 6px } .auto { margin-left: auto; margin-right: auto } .side { margin-left: 12px; margin-right: 20px }
      .pct { width: 50% } .max { max-width: 90px } .gap { column-gap: 6px } .top { width: 300px } ${extra} ${red}`,
    root: box("page", "page", { children: [box("x", ["blk", "top"], { children })] }), steps: still, probes: [],
  })),
  ...[["row", ".host { flex-direction: row; align-items: flex-start; width: 300px }"], ["abs", ".host { position: relative; width: 300px; height: 200px } .blk { position: absolute; left: 10px; top: 10px }"]].map(([name, extra]) => ({
    name: `block-shrink-${name}`, css: `.blk { display: block } .h { height: 30px } .w { width: 70px; height: 20px } ${extra} ${red}`,
    root: box("host", "host", { children: [box("x", ["blk"], { children: [box("a", ["h", "r"]), box("w", ["w", "g"]), button("b", [], { title: "IIII" })] })] }), steps: still, probes: [],
  })),
  ...[["button", button], ["text", text]].map(([name, make]) => ({
    name: `long-${name}`, word: "one two three four five six seven", css: `.page { width: 100px; height: 300px; flex-direction: column } .t { font-size: 14px; line-height: 20px }`,
    root: box("page", "page", { children: [make("b", "t", name === "button" ? { title: "one two three four five six seven" } : {})] }), steps: still, probes: [],
  })),
  // A button in a column: its text wraps as any other, and stands where Chromium puts it.
  ...[["start", ""], ["center", "text-align: center; justify-content: center; align-items: center"],
    ["end", "text-align: right; justify-content: flex-end"], ["nowrap", "white-space: nowrap"]].map(([name, extra]) => ({
    name: `long-button-${name}`, word: "one two three four five six seven", ink: thirds("b"),
    css: `.page { width: 100px; height: 300px; flex-direction: column } .t { font-size: 14px; line-height: 20px; ${extra} }`,
    root: box("page", "page", { children: [button("b", "t", { title: "one two three four five six seven" })] }), steps: still, probes: [],
  })),
  // Text written in the element itself, aligned by it or by an ancestor.
  ...["center", "right"].map(align => ({
    name: `text-align-bare-${align}`, word: "IIII", ink: ["own", "col", "inherited"].flatMap(thirds),
    css: `.page { width: 300px; height: 200px; flex-direction: column; color: #ff0000 } .blk { display: block } .a { text-align: ${align} }
      .f { flex-direction: column } .s { width: 200px }`,
    root: box("page", "page", { children: [box("own", ["blk", "a"], { title: "IIII" }), box("col", ["f", "a"], { title: "IIII" }),
      box("o", ["blk", "a", "s"], { children: [box("inherited", "blk", { title: "IIII" })] })] }), steps: still, probes: [],
  })),
  // White space between expressions is text.
  {
    name: "text-spaces", word: "IIII",
    css: `.page { width: 400px; height: 200px; flex-direction: column; align-items: flex-start } .t { font-size: 40px; line-height: 50px }`,
    root: box("page", "page", { children: [text("two", "t", { spaced: "both" }), text("after", "t", { spaced: "yes" }),
      text("gone", "t", { spaced: "no" }), button("b", "t", { spaced: "both", title: "IIII IIII" })] }),
    steps: still, probes: [],
  },
  // What a component places at `{props.children}` is laid out as if it were written there.
  {
    name: "slot-block",
    css: `.page { width: 320px; height: 300px; flex-direction: column } .blk { display: block; width: auto } .h { height: 30px }
      .pad { padding: 5px 8px } .b { padding: 2px 6px } ${red}`,
    root: box("page", "page", { children: [box("x", "blk", { wrap: 1, children: [box("a", ["h", "r"]),
      button("c", ["b", "g"], { title: "IIII" }), box("n", ["blk", "pad"], { wrap: 2, children: [button("d", ["b"], { title: "IIII" }),
        box("e", ["h", "b"])] })] })] }),
    steps: still, probes: [],
  },
  {
    name: "slot-flex",
    css: `.page { width: 320px; height: 300px; flex-direction: column } .row { width: auto; height: 40px; column-gap: 4px }
      .grow { flex-grow: 1 } .w { width: 50px } ${red}`,
    root: box("page", "page", { children: [box("row", "row", { wrap: 2, children: [box("a", ["w", "r"]), box("c", ["grow", "g"]),
      box("e", ["w", "b"])] })] }),
    steps: still, probes: [],
  },
  ...answerCases,
  ...listCases,
  ...dialogCases,
];
