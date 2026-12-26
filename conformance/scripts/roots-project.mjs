// KILN-47: the generated table of component roots. Every case is written twice, with components and as
// the same markup without them, on screens `Parts<n>` and `Plain<n>`; `conformance/roots.mjs` and
// CompiledRootsTest compare the rectangles of both with each other and with Chromium.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const PARENTS = [];
for (const kind of ["row", "column", "wrap", "absolute", "measured", "block"]) {
  for (const size of ["definite", "content"]) {
    const aligns = kind === "block" ? ["start"] : ["start", "center", "end", "stretch", ...(kind === "row" ? ["baseline"] : [])];
    // `measured`: a column as high as its content, with an item of `width: 100%` beside the component.
    for (const align of aligns) PARENTS.push({ kind, size, align });
  }
}

/** Declarations of the child under test, and of the element another branch shows. */
const STYLES = {
  fixed: "width: 60px; height: 30px;",
  half: "width: 50%; height: 30px;",
  full: "width: 100%; height: 30px;",
  tall: "width: 30px; height: 50%;",
  auto: "height: 30px;",
  grow: "flex: 1; min-width: 20px; min-height: 20px;",
  self: "align-self: flex-end; width: 50px; height: 30px;",
  centred: "margin: auto; width: 40px; height: 24px;",
  spaced: "margin: 3px 0 5px 7px; width: 40px; height: 20px;",
  limited: "width: 10%; min-width: 45px; max-width: 70px; height: 30px; flex-shrink: 0;",
  cond: "height: 30px;",
  absolute: "position: absolute; right: 4px; bottom: 6px; width: 30px; height: 20px;",
  stretched: "position: absolute; left: 0; right: 0; top: 2px; height: 10px;",
};

const FORMS = [
  "element", "show", "fallback", "switch", "ternary", "otherwise", "fragment", "list",
  "wrapper", "deep", "through", "bare", "context", "loading", "errored", "mixed", "nothing",
];

/** Roots partly out of flow are a build error, so every branch of an absolute style is. */
const outOfFlow = style => ["absolute", "stretched"].includes(style);
const nothing = style => outOfFlow(style) ? `<div class={s.st_${style}} />` : "<div />";

/** The markup of a form. `el(id)` is the child under test, `other(id)` the element of another branch. */
function markup(form, { el, other, on, id, second }) {
  switch (form) {
    case "element": return el(id);
    case "show": return `<Show when={${on}}>${el(id)}</Show>`;
    case "fallback": return `<Show when={!${on}} fallback={${other(id)}}>${el(second)}</Show>`;
    case "switch": return `<Switch fallback={${other(second)}}><Match when={${on}}>${el(id)}</Match></Switch>`;
    case "ternary": return `<>{${on} ? ${el(id)} : ${other(second)}}</>`;
    case "otherwise": return `<>{!${on} ? ${el(second)} : ${other(id)}}</>`;
    case "fragment": return `<>${el(id)}${other(second)}</>`;
    case "list": return `<For each={["q", "r"]} keyed={(item: string) => item}>{item => ${el(`${id} + item()`)}}</For>`;
    case "context": return `<Note value="v">${el(id)}</Note>`;
    case "loading": return `<Loading when={!${on}} fallback={${other(second)}}>${el(id)}</Loading>`;
    case "errored": return `<Errored error={null} fallback={${other(second)}}>${el(id)}</Errored>`;
    case "nothing": return `<Show when={!${on}}>${el(id)}</Show>`;
  }
  throw new Error(form);
}

/** Forms made of several components; `plain` is what they draw, without components. */
const COMPOSED = {
  wrapper: { component: "<Element n={props.n} />", plain: ({ el, id }) => el(id) },
  deep: { component: "<Wrapper n={props.n} m={props.m} on={props.on} />", plain: ({ el, id }) => el(id) },
  through: { component: "<Pass on={props.on}>{ELEMENT}</Pass>", plain: ({ el, id, on }) => `<Show when={${on}}>${el(id)}</Show>` },
  bare: { component: "<Bare><Element n={props.n} /></Bare>", plain: ({ el, id }) => el(id) },
  mixed: {
    component: "<Show when={props.on}><Switch><Match when={props.on}><Element n={props.n} /><Nothing on={props.on} /><Other m={props.m} /></Match></Switch></Show>",
    plain: ({ el, other, id, second, on, style }) =>
      `<Show when={${on}}><Switch><Match when={${on}}>${el(id)}<Show when={!${on}}>${nothing(style)}</Show>${other(second)}</Match></Switch></Show>`,
  },
};

function random(seed) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

/** A block container refuses these itself, with or without components. */
const allowed = (parent, style) => parent.kind !== "block" || !["self", "centred", "limited", "grow"].includes(style);

/** Every form with every style once, each under a parent drawn with a fixed seed, and more drawn freely. */
export function rootCases(extra = 70) {
  const next = random(47);
  const pick = list => list[Math.floor(next() * list.length)];
  const cases = [];
  const parent = style => { let found; do found = pick(PARENTS); while (!allowed(found, style)); return found; };
  for (const form of FORMS) for (const style of Object.keys(STYLES)) cases.push({ form, style, parent: parent(style) });
  // The parents of KILN-47's report: a measured column must be met by every form.
  for (const form of FORMS) cases.push({ form, style: "fixed", parent: { kind: "measured", size: "content", align: "center" } });
  for (let i = 0; i < extra; i++) {
    const style = pick(Object.keys(STYLES));
    cases.push({ form: pick(FORMS), style, parent: parent(style) });
  }
  return cases;
}

export const PER_SCREEN = 16;
export const PRODUCT = PARENTS.length * FORMS.length * Object.keys(STYLES).length;

const IMPORTS = `import { Errored, For, Loading, Match, Show, Switch, createContext, createSignal } from "@plasma-media/kiln";
import s from "./roots.module.css";
`;

const classes = (style, name) => style === "cond" && name === "child"
  ? "class={[s.child, s.st_cond, { [s.wide]: ON }]}" : `class={[s.${name}, s.st_${style}]}`;

function elements(style, on) {
  const inner = "<div class={s.inner} />";
  return {
    el: id => `<div id={${id}} ${classes(style, "child").replace("ON", on)}>${inner}</div>`,
    other: id => `<div id={${id}} class={${outOfFlow(style) ? `[s.other, s.st_${style}]` : "s.other"}}>${inner}</div>`,
  };
}

/** The components of one style: `Parts<form>_<style>`, in a file of their own. */
function partsModule(style, forms) {
  const { el, other } = elements(style, "props.on");
  const at = { el, other, on: "props.on", id: "props.n", second: "props.m" };
  const props = "(props: { n: string; m: string; on: boolean })";
  const part = (name, body) => `export function ${name}${props} {\n  return ${body};\n}\n`;
  const name = form => `F_${form}_${style}`;
  const element = `function Element(props: { n: string }) {\n  const [on] = createSignal(true);\n  return ${elements(style, "on()").el("props.n")};\n}
function Other(props: { m: string }) {\n  return ${other("props.m")};\n}
function Nothing(props: { on: boolean }) {\n  return <Show when={!props.on}>${nothing(style)}</Show>;\n}
function Pass(props: { on: boolean; children?: Children }) {\n  return <Show when={props.on}>{props.children}</Show>;\n}
function Bare(props: { children?: Children }) {\n  return <>{props.children}</>;\n}
function Wrapper${props} {\n  return <Show when={props.on}><Element n={props.n} /></Show>;\n}
`;
  return IMPORTS + `import type { Children } from "@plasma-media/kiln";\nconst Note = createContext("");\n` + element +
    forms.map(form => part(name(form), COMPOSED[form]
      ? COMPOSED[form].component.replace("ELEMENT", el("props.n"))
      : markup(form, at))).join("");
}

const cssOfParent = ({ kind, size, align }, name) => {
  const rules = [`display: ${kind === "block" ? "block" : "flex"};`];
  if (kind !== "block") {
    rules.push(`flex-direction: ${kind === "row" || kind === "wrap" ? "row" : "column"};`);
    rules.push(`align-items: ${align === "start" || align === "end" ? `flex-${align}` : align};`);
  }
  if (kind === "wrap") rules.push("flex-wrap: wrap;", "align-content: flex-start;");
  rules.push("position: relative;");
  if (kind === "absolute") rules.push("position: absolute;", "left: 8px;", "top: 6px;");
  if (size === "definite") rules.push("width: 200px;", "height: 160px;");
  else if (kind === "measured") rules.push("width: 200px;");
  return `.${name} { ${rules.join(" ")} }`;
};

/**
 * Branches which switch while the screen lives, under a parent which changes its `align-items` with a class
 * and one which changes its direction with `@media`. The button must keep the focus and its count. A component
 * which calls itself stands in a parent whose direction and alignment change with a class.
 */
function writeSwitching(source) {
  writeFileSync(join(source, "switching.module.css"), `.screen { display: flex; flex-direction: column; align-items: flex-start; width: 960px; height: 720px; }
.column { display: flex; flex-direction: column; align-items: center; width: 200px; }
.turned { align-items: flex-end; }
.responsive { display: flex; flex-direction: column; width: 300px; height: 100px; }
@media (min-width: 600px) { .responsive { flex-direction: row; } }
.button { display: flex; width: 60px; height: 30px; flex-shrink: 0; }
.a { width: 40px; height: 20px; }
.b { width: 80px; height: 30px; }
.half { width: 50%; height: 50%; }
.trail { display: flex; flex-direction: row; align-items: flex-start; width: 200px; height: 60px; }
.down { flex-direction: column; align-items: flex-end; }
.step { width: 20%; height: 10px; }
.sized { padding: 3px; flex-shrink: 0; }
.across { display: flex; flex-direction: row; width: 300px; height: 80px; }
`);
  writeFileSync(join(source, "Switching.tsx"), `import { Show, createSignal } from "@plasma-media/kiln";
import s from "./switching.module.css";

function Keep(props: { onFlip: () => void }) {
  const [count, setCount] = createSignal(0);
  return <Show when={true}><button id="keep" class={s.button} onClick={() => { setCount(value => value + 1); props.onFlip(); }}><span>{\`\${count()}\`}</span></button></Show>;
}
function Swap(props: { a: string; b: string; on: boolean }) {
  return <Show when={props.on} fallback={<div id={props.b} class={s.b} />}><div id={props.a} class={s.a} /></Show>;
}
function Half() {
  return <><div id="half" class={s.half} /></>;
}
function Trail(props: { left: number }) {
  return <Show when={props.left > 0}><div id={\`t\${props.left}\`} class={s.step} /><Trail left={props.left - 1} /></Show>;
}
function Sized(props: { id: string; n: number }) {
  return <div id={props.id} class={s.sized} style={{ width: \`\${props.n}px\`, height: \`\${props.n}px\` }} />;
}
function Narrow(props: { id: string; n: number }) {
  return <div id={props.id} class={s.sized} style={{ width: \`\${props.n}px\` }} />;
}
export function Switching() {
  const [on, setOn] = createSignal(true);
  return <div class={s.screen}>
    <div class={[s.column, { [s.turned]: !on() }]}>
      <Keep onFlip={() => setOn(value => !value)} />
      <Swap a="a" b="b" on={on()} />
    </div>
    <div class={s.responsive}>
      <Half />
      <Swap a="c" b="d" on={on()} />
    </div>
    <div class={[s.trail, { [s.down]: !on() }]}>
      <Trail left={3} />
    </div>
    <div class={s.across}>
      <Sized id="g" n={on() ? 40 : 70} />
      <Narrow id="h" n={on() ? 20 : 50} />
    </div>
    <div class={s.column}>
      <Sized id="i" n={on() ? 25 : 45} />
      <Narrow id="j" n={on() ? 30 : 60} />
    </div>
  </div>;
}
`);
}

/** Parents which are not a plain container: the same component inside each, and the markup without it. */
function writePlaces(source, number) {
  writeFileSync(join(source, "places.module.css"), `.screen { display: flex; flex-direction: column; align-items: flex-start; width: 960px; height: 720px; }
.scroll { display: flex; flex-direction: column; align-items: center; width: 200px; height: 90px; overflow-y: auto; }
.button { display: flex; flex-direction: column; align-items: flex-end; width: 200px; height: 90px; }
.group { display: flex; flex-direction: row; align-items: flex-end; width: 200px; height: 60px; }
.list { width: 200px; height: 90px; }
.around { display: flex; position: relative; width: 200px; height: 120px; }
.pinned { position: absolute; top: 10%; bottom: 10%; left: 5px; margin: auto; width: 50%; }
.under { position: absolute; left: 0; top: 0; width: 100px; height: 40px; z-index: -1; }
.a { width: 40px; height: 20px; }
.row { width: 40px; height: 40px; }
.b { width: 90px; height: 12px; }
`);
  const items = id => `<div id={${id} + "a"} class={s.a} /><div id={${id} + "b"} class={s.b} />`;
  const names = [`Parts${number}`, `Plain${number}`];
  for (const [plain, name] of [names[0], names[1]].entries()) {
    const at = id => plain ? `<Show when={on()}>${items(`"${id}"`)}</Show>` : `<Item n="${id}" on={on()} />`;
    // One element an item: several roots of a list item overlap on Android, with components or without.
    const row = plain ? `<Show when={on()}><div id={row()} class={s.row} /></Show>` : `<Row n={row()} on={on()} />`;
    const pinned = plain ? `<Show when={on()}><div id="p" class={s.pinned} /></Show>` : `<Pinned on={on()} />`;
    const under = plain ? `<Show when={on()}><div id="u" class={s.under} /></Show>` : `<Under on={on()} />`;
    writeFileSync(join(source, `${name}.tsx`), `import { FocusGroup, Show, VirtualList, createSignal } from "@plasma-media/kiln";
import s from "./places.module.css";
${plain ? "" : `
function Item(props: { n: string; on: boolean }) {
  return <Show when={props.on}>${items("props.n")}</Show>;
}
function Row(props: { n: string; on: boolean }) {
  return <Show when={props.on}><div id={props.n} class={s.row} /></Show>;
}
function Pinned(props: { on: boolean }) {
  return <Show when={props.on}><div id="p" class={s.pinned} /></Show>;
}
function Under(props: { on: boolean }) {
  return <Show when={props.on}><div id="u" class={s.under} /></Show>;
}
`}export function ${name}() {
  const [on] = createSignal(true);
  return <div class={s.screen}>
    <div class={s.scroll}>${at("s")}</div>
    <button id="btn" class={s.button}>${at("t")}</button>
    <FocusGroup id="g" targets={["btn"]}><div class={s.group}>${at("g")}</div></FocusGroup>
    <VirtualList class={s.list} items={["v", "w"]} keyed={item => item} itemSize={40}>{row => ${row}}</VirtualList>
    <div class={s.around}>${pinned}</div>
    <div class={s.around}>${under}<div id="over" class={s.a} /></div>
  </div>;
}
`);
  }
  return names;
}

/**
 * A size in `style` of the root of a component is a size for its caller too: it does not stretch or fill
 * what the markup without the component does not. The last screen of each kind is a component which is
 * both a screen and a part of another one.
 */
function writeSizes(source, number) {
  writeFileSync(join(source, "sizes.module.css"), `.screen { display: flex; flex-direction: row; flex-wrap: wrap; align-content: flex-start; align-items: flex-start; width: 960px; height: 720px; }
.column { display: flex; flex-direction: column; width: 230px; height: 230px; }
.start { display: flex; flex-direction: column; align-items: flex-start; width: 230px; height: 230px; }
.center { display: flex; flex-direction: column; align-items: center; width: 230px; height: 230px; }
.row { display: flex; flex-direction: row; width: 470px; height: 90px; }
.middle { display: flex; flex-direction: row; align-items: center; width: 470px; height: 90px; }
.block { display: block; width: 230px; height: 230px; }
.button { display: flex; flex-direction: column; width: 230px; height: 230px; }
.holder { display: flex; position: relative; width: 230px; height: 90px; }
.q { padding: 5px; background-color: #00ff00; }
.limited { min-width: 60px; max-width: 70px; min-height: 12px; max-height: 24px; background-color: #2288ff; }
.pinned { position: absolute; left: 10px; right: 30px; top: 10px; bottom: 20px; background-color: #ff8822; }
`);
  const shapes = {
    Wide: ["q", "width: \`\${props.n}px\`"],
    Tall: ["q", "height: \`\${props.n}px\`"],
    Both: ["q", "width: \`\${props.n}px\`, height: \`\${props.n}px\`"],
    Fixed: ["q", 'width: "44px", height: "16px"'],
    Part: ["q", "width: \`\${props.n}%\`, height: \`20px\`"],
    Limited: ["limited", "width: \`\${props.n}px\`, height: \`\${props.n}px\`"],
    Pinned: ["pinned", "width: \`\${props.n}px\`"],
    PinnedTall: ["pinned", "height: \`\${props.n}px\`"],
    PinnedBoth: ["pinned", "width: \`\${props.n}px\`, height: \`\${props.n}px\`"],
    PinnedNone: ["pinned", null],
  };
  const flow = ["Wide", "Tall", "Both", "Fixed", "Part", "Limited"];
  const parents = ["column", "start", "center", "row", "middle", "block", "button"];
  const names = [`Parts${number}`, `Plain${number}`];
  const wholes = [`Parts${number + 1}`, `Plain${number + 1}`];
  for (const [plain, name] of names.entries()) {
    const element = (shape, id, value) => {
      const [style, inline] = shapes[shape];
      return plain
        ? `<div id="${id}" class={s.${style}}${inline ? ` style={{ ${inline.replaceAll("props.n", "size" + value + "()")} }}` : ""} />`
        : `<${shape} id="${id}" n={size${value}()} />`;
    };
    const blocks = parents.map(parent => {
      const tag = parent === "button" ? "button" : "div";
      const items = flow.map((shape, i) => element(shape, `q${parent}${i}`, shape === "Part" ? "Half" : shape === "Limited" ? "Big" : ""));
      return `    <${tag} id="q${parent}" class={s.${parent}}>${items.join("")}</${tag}>`;
    });
    for (const [i, shape] of ["Pinned", "PinnedTall", "PinnedBoth", "PinnedNone"].entries()) {
      blocks.push(`    <div id="qh${i}" class={s.holder}>${element(shape, `qp${i}`, "")}</div>`);
    }
    // The component which is also a screen: called here, and a screen of its own below.
    blocks.push(`    <div id="qw" class={s.column}>${plain
      ? `<div id="whole" class={s.q} style={{ width: \`\${size()}px\`, height: \`\${size()}px\` }} />`
      : `<${wholes[0]} />`}</div>`);
    const components = plain ? "" : Object.entries(shapes).map(([shape, [style, inline]]) =>
      `function ${shape}(props: { id: string; n: number }) {\n  return <div id={props.id} class={s.${style}}${inline ? ` style={{ ${inline} }}` : ""} />;\n}\n`).join("") +
      `import { ${wholes[0]} } from "./${wholes[0]}";\n`;
    writeFileSync(join(source, `${name}.tsx`), `import { createSignal } from "@plasma-media/kiln";
import s from "./sizes.module.css";
${components}export function ${name}() {
  const [size] = createSignal(30);
  const [sizeHalf] = createSignal(50);
  const [sizeBig] = createSignal(100);
  return <div class={s.screen}>
${blocks.join("\n")}
  </div>;
}
`);
    writeFileSync(join(source, `${wholes[plain]}.tsx`), `import { createSignal } from "@plasma-media/kiln";
import s from "./sizes.module.css";
export function ${wholes[plain]}() {
  const [size] = createSignal(30);
  return <div id="whole" class={s.q} style={{ width: \`\${size()}px\`, height: \`\${size()}px\` }} />;
}
`);
  }
  return [...names, ...wholes];
}

export function writeRootsProject(directory, cases = rootCases()) {
  const source = join(directory, "src");
  mkdirSync(source, { recursive: true });
  const screens = [];
  const css = [
    ".screen { position: relative; width: 960px; height: 720px; }",
    ".sibling { width: 30px; height: 20px; background-color: #888888; }",
    ".across { width: 100%; height: 8px; background-color: #444444; }",
    ".child { background-color: #2288ff; }",
    ".other { width: 36px; height: 22px; margin-left: 5px; background-color: #ff8822; }",
    ".inner { width: 14px; height: 12px; background-color: #222222; }",
    ".wide { width: 100%; }",
    ...Object.entries(STYLES).map(([style, rules]) => `.st_${style} { ${rules} }`),
  ];
  for (let slot = 0; slot < PER_SCREEN; slot++) {
    css.push(`.cell${slot} { position: absolute; left: ${(slot % 4) * 240}px; top: ${Math.floor(slot / 4) * 180}px; width: 230px; height: 172px; }`);
  }
  PARENTS.forEach((parent, i) => css.push(cssOfParent(parent, `parent${i}`)));
  const parentName = parent => `parent${PARENTS.findIndex(p => p.kind === parent.kind && p.size === parent.size && p.align === parent.align)}`;

  const used = new Map();
  for (const { form, style } of cases) used.set(style, (used.get(style) ?? new Set()).add(form));
  for (const [style, forms] of used) writeFileSync(join(source, `parts_${style}.tsx`), partsModule(style, [...forms]));

  for (let screen = 0; screen * PER_SCREEN < cases.length; screen++) {
    const here = cases.slice(screen * PER_SCREEN, (screen + 1) * PER_SCREEN);
    for (const plain of [false, true]) {
      const name = `${plain ? "Plain" : "Parts"}${screen}`;
      const imports = new Map();
      const cells = here.map(({ form, style, parent }, slot) => {
        const n = `c${screen * PER_SCREEN + slot}`;
        let child;
        if (plain) {
          const { el, other } = elements(style, "on()");
          const at = { el, other, style, on: "on()", id: `"${n}a"`, second: `"${n}b"` };
          child = COMPOSED[form] ? COMPOSED[form].plain(at) : markup(form, at);
        } else {
          imports.set(style, (imports.get(style) ?? new Set()).add(`F_${form}_${style}`));
          const tag = `P_F_${form}_${style}`;
          child = `<${tag} n="${n}a" m="${n}b" on={on()} />`;
        }
        const across = parent.kind === "measured" ? "<div class={s.across} />" : "";
        return `    <div class={s.cell${slot}}><div id="${n}p" class={s.${parentName(parent)}}>\n` +
          `      <div id="${n}s" class={s.sibling} />\n      ${child}\n      <div id="${n}z" class={s.sibling} />${across}\n    </div></div>`;
      });
      const lines = [...imports].map(([style, names]) =>
        `import { ${[...names].map(item => `${item} as P_${item}`).join(", ")} } from "./parts_${style}";\n`).join("");
      writeFileSync(join(source, `${name}.tsx`), IMPORTS + lines + (plain ? `const Note = createContext("");\n` : "") +
        `export function ${name}() {\n  const [on] = createSignal(true);\n  return <div class={s.screen}>\n${cells.join("\n")}\n  </div>;\n}\n`);
      screens.push(name);
    }
  }
  writeFileSync(join(source, "roots.module.css"), css.join("\n") + "\n");
  writeSwitching(source);
  screens.push(...writePlaces(source, Math.ceil(cases.length / PER_SCREEN)));
  screens.push(...writeSizes(source, Math.ceil(cases.length / PER_SCREEN) + 2));
  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", lib: ["ES2023", "DOM"], module: "ESNext", moduleResolution: "bundler", jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(directory, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }));
  screens.push("Switching");
  return screens;
}
