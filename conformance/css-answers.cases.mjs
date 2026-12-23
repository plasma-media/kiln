// KILN-25: one small Chromium/Compose pair for every value of the catalog which no other case has.

const box = (id, classes, extra = {}) => ({ tag: "Box", id, classes: [classes].flat(), ...extra });
const text = (id, classes) => ({ tag: "Text", id, classes: [classes].flat() });

const base = `.page { width: 320px; height: 240px; flex-direction: column; align-items: start }
  .host { position: relative; flex-direction: row; align-items: start; width: 200px; height: 120px; margin: 20px; flex-shrink: 0; background-color: #ffff00 }
  .a { width: 60px; height: 40px; flex-shrink: 0; background-color: #ff0000 }
  .c { width: 60px; height: 40px; flex-shrink: 0; background-color: #00ff00 }`;
/** Inside the element, on its sides and beside it; never on an edge, where smoothing differs. */
const around = [["a", 6, 2], ["a", 30, 2], ["a", 54, 2], ["a", 2, 20], ["a", 30, 20], ["a", 57, 20], ["a", 6, 37],
  ["a", 30, 37], ["a", 54, 37], ["a", -5, 20], ["a", 65, 20], ["a", 30, -5], ["a", 30, 45]];

/** `target` is the class the declaration goes to; `context` is what makes it show. */
function probe(target, property, values, { context = "", word, probes = around, children } = {}) {
  return values.map(value => ({
    name: `css-${property}-${value}`.replace(/%/g, "pc").replace(/[^a-z0-9]+/gi, "-").replace(/-+$/, "").toLowerCase(),
    css: `${base} ${context} .${target} { ${property}: ${value} }`,
    root: box("page", "page", { children: [box("host", "host", { children: children ??
      (target === "t" ? [text("t", "t")] : [box("a", "a"), box("c", "c")]) })] }),
    steps: [{ width: 960 }],
    probes: target === "t" ? [] : probes,
    // `getBoundingClientRect` reports the transformed box, the semantics of Compose the laid out one.
    ...(property.startsWith("transform") ? { skipRects: ["a"] } : {}),
    ...(word === undefined ? {} : { word }),
  }));
}

const container = (property, values, context) => probe("host", property, values, { context });
const item = (property, values, context) => probe("a", property, values, { context });
const words = (property, values, context = "", word = "Hello world, hello again and again") =>
  probe("t", property, values, { context: `.t { font-size: 16px; line-height: 24px; width: 120px } ${context}`, word });

const wrap = ".host { flex-wrap: wrap; width: 100px }";
const absolute = ".a { position: absolute }";
const edged = ".a { border: 4px solid #0000ff }";
const tiled = ".a { background-image: linear-gradient(90deg, #ff0000, #0000ff); background-color: #00ff00 }";

export const answerCases = [
  ...container("align-content", ["center", "stretch", "space-evenly", "flex-end"], wrap),
  ...item("align-self", ["auto", "start", "flex-start"], ".host { align-items: center }"),
  ...item("aspect-ratio", ["auto", "4 / 3"], ".a { height: auto }"),
  ...item("background", ["#0000ff", "linear-gradient(90deg, #ff0000, #00ff00)"]),
  ...item("background-image", ["none", "linear-gradient(90deg, #ff0000, #00ff00)", "radial-gradient(#ff0000, #00ff00)"]),
  ...item("background-position", ["center", "left top"], `${tiled} .a { background-size: 30px 20px; background-repeat: no-repeat }`),
  // Without the point in the middle of the gradient, which the two renderers round apart by 4/255.
  ...probe("a", "background-position", ["25% 75%"], {
    context: `${tiled} .a { background-size: 30px 20px; background-repeat: no-repeat }`,
    probes: around.filter(([, x, y]) => !(x === 30 && y === 20)),
  }),
  ...item("background-repeat", ["repeat", "no-repeat"], `${tiled} .a { background-size: 20px 15px }`),
  ...item("background-size", ["auto", "cover", "contain", "10px 10px", "50% 50%"], `${tiled} .a { background-repeat: no-repeat }`),
  ...item("border", ["2px solid #0000ff", "none"]),
  ...item("border-top", ["4px solid #0000ff"]),
  ...item("border-left", ["4px solid #0000ff"]),
  ...item("border-bottom", ["4px solid #0000ff"]),
  ...item("border-style", ["none", "solid"], edged),
  // CSS leaves the placing of dashes to the renderer: the geometry only.
  ...probe("a", "border-style", ["dashed"], { context: edged, probes: [] }),
  ...item("border-top-color", ["#00ff00"], edged),
  ...item("border-width", ["10px"], edged),
  ...item("bottom", ["calc(100% - 90px)"], absolute),
  ...item("top", ["auto", "calc(100% - 90px)"], absolute),
  ...item("left", ["calc(100% - 90px)"], absolute),
  ...item("right", ["calc(100% - 90px)"], absolute),
  ...item("inset", ["auto", "10px", "25%", "calc(100% - 110px)"], `${absolute} .a { width: auto; height: auto }`),
  ...item("box-shadow", ["none", "0 4px 0 4px #0000ff"]),
  // The blur of the two renderers differs by up to 17/255 (docs/dev/compose-differences.md): geometry only.
  ...probe("a", "box-shadow", ["0 0 10px #0000ff", "inset 0 0 10px #0000ff"], { probes: [] }),
  ...item("box-sizing", ["border-box"], edged),
  ...item("clip-path", ["none", "polygon(0 0, 100% 0, 50% 100%)"]),
  ...item("filter", ["none", "brightness(50%)", "saturate(0)"]),
  ...item("flex", ["none", "auto", "2 0 10px"]),
  ...item("flex-basis", ["auto", "calc(100% - 100px)"]),
  ...container("flex-wrap", ["nowrap"], ".host { width: 100px }"),
  ...item("height", ["calc(100% - 100px)"]),
  ...item("width", ["calc(100% - 100px)"]),
  ...item("max-width", ["none", "auto", "calc(100% - 180px)"]),
  ...item("max-height", ["none", "auto", "calc(100% - 100px)"]),
  ...item("min-height", ["auto", "calc(100% - 60px)"]),
  ...item("min-width", ["calc(100% - 100px)"]),
  ...container("justify-content", ["start", "space-around", "flex-start"]),
  ...item("margin-block", ["auto", "10px"], ".host { flex-direction: column }"),
  ...item("border-radius", ["10%"]),
  ...item("bottom", ["50%"], absolute),
  ...item("left", ["50%"], absolute),
  ...item("right", ["50%"], absolute),
  ...item("min-width", ["50%"]),
  ...container("padding", ["10%"]),
  ...container("padding-bottom", ["10%"], ".host { height: auto }"),
  ...container("padding-right", ["10%"]),
  ...item("mask-image", ["none", "linear-gradient(to right, #000000, #00000000)"]),
  ...item("outline", ["0", "none"]),
  ...item("overflow", ["visible"]),
  // KILN-26: one scrolling axis; the content is longer than the host, at rest both clip it.
  ...container("overflow-x", ["auto"], ".host { width: 90px }"),
  ...container("overflow-y", ["auto"], ".host { flex-direction: column; height: 60px }"),
  ...item("position", ["static"], ".a { left: 30px; top: 30px }"),
  ...item("z-index", ["auto"], ".a { position: relative } .c { margin-left: -30px }"),
  ...item("animation", ["none"]),
  ...item("animation-name", ["none"]),
  ...item("transition", ["none"]),
  ...item("transition-property", ["none"]),
  ...item("transform", ["none", "scale(1.5)", "rotate(30deg)"]),
  ...item("transform-origin", ["center", "left top", "25% 75%"], ".a { transform: scale(1.5) }"),
  ...words("font-style", ["normal", "italic"]),
  ...words("font-variant-numeric", ["normal", "tabular-nums"], "", "1111 1111 0000 0000"),
  ...words("font-weight", ["normal", "bold"]),
  ...words("letter-spacing", ["normal"]),
  ...words("line-height", ["normal"], ".t { line-height: 40px }"),
  ...words("overflow-wrap", ["normal"]),
  ...words("word-break", ["normal", "break-all", "keep-all"]),
  ...words("white-space", ["pre-line"], "", "Hello\n world,   hello again"),
  ...words("text-align", ["left", "start"], ".t { text-align: right }"),
  ...words("text-decoration", ["none", "underline"]),
  ...words("text-overflow", ["clip"], ".t { white-space: nowrap; overflow: hidden }"),
];
