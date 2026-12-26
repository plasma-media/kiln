/**
 * KILN-39: an attribute which the compiler accepts reaches the generated code of both targets, so a
 * new name in `core/ir` cannot be dropped in silence. A tag which cannot honour one rejects it.
 */
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { htmlAttributes, htmlTags, tagAttributes } from "@plasma-media/kiln-core/ir";
import { build } from "@plasma-media/kiln/cli";

const fixture = fileURLToPath(new URL("../../fixtures/basic/", import.meta.url));

const values: Record<string, string> = {
  id: "id={props.text}", class: "class={s.other}", style: 'style={{ width: "42px" }}',
  "aria-label": "aria-label={props.text}", "data-theme": 'data-theme="light"', ref: "ref={element => element.focus()}", children: "children={props.text}",
  onFocus: "onFocus={() => props.act()}", onBlur: "onBlur={() => props.act()}",
  src: "src={props.url}", alt: "alt={props.text}", onLoad: "onLoad={() => props.act()}",
  onError: "onError={() => props.act()}", disabled: "disabled={props.flag}", onClick: "onClick={() => props.act()}", onContextMenu: "onContextMenu={() => props.act()}",
  onKeyDown: "onKeyDown={event => event.preventDefault()}", onKeyUp: "onKeyUp={event => event.preventDefault()}",
  value: "value={props.url}", placeholder: "placeholder={props.text}",
  onInput: "onInput={() => props.act()}", onSubmit: "onSubmit={() => props.act()}",
  viewBox: 'viewBox="0 0 16 16"', preserveAspectRatio: 'preserveAspectRatio="xMidYMid meet"',
  "aria-hidden": 'aria-hidden="true"', role: 'role="img"',
  fill: 'fill="#ff0000"', "fill-rule": 'fill-rule="evenodd"', stroke: 'stroke="#00ff00"',
  "stroke-width": 'stroke-width="2"', "stroke-linecap": 'stroke-linecap="round"',
  "stroke-linejoin": 'stroke-linejoin="round"', "stroke-miterlimit": 'stroke-miterlimit="8"',
  opacity: 'opacity="0.5"', "fill-opacity": 'fill-opacity="0.5"', "stroke-opacity": 'stroke-opacity="0.5"',
};
const required: Record<string, string[]> = { img: ["src"], input: ["value"], svg: ["class", "viewBox"] };

const root = mkdtempSync(join(tmpdir(), "kiln-attributes-"));
cpSync(fixture, root, { recursive: true });
writeFileSync(join(root, "src/screens/Home.module.css"),
  ':root { --ink: #111111; }\n[data-theme="light"] { --ink: #eeeeee; }\n' +
  ".root { display: flex; flex-direction: column; color: var(--ink); }\n.other { width: 24px; height: 24px; }\n.alt { width: 32px; height: 32px; }\n");
test.after(() => rmSync(root, { force: true, recursive: true }));

/** The generated screen, without the maps, or the errors of the build. */
function compile(target: "compose" | "dom", element: string) {
  writeFileSync(join(root, "src/screens/Home.tsx"), 'import s from "./Home.module.css";\n' +
    'import { FocusGroup, VirtualList } from "@plasma-media/kiln";\n' +
    "export function Home(props: { text: string; url: string; flag: boolean; act: () => void }) {\n" +
    `  return <div class={s.root}>\n    ${element}\n  </div>;\n}\n`);
  const out = join(root, `out-${target}`);
  rmSync(out, { force: true, recursive: true });
  const errors = build({ config: join(root, "kiln.config.json"), target, out }).diagnostics.filter(d => d.level === "error");
  if (errors.length) return { errors: errors.map(d => `${d.code}: ${d.message}`), code: "" };
  const files = readdirSync(out, { recursive: true, encoding: "utf8" }).filter(file => /Home[^/]*\.(kt|tsx)$/.test(file));
  assert.ok(files.length, `no screen for ${target}`);
  return { errors: [] as string[], code: files.sort().map(file => readFileSync(join(out, file), "utf8")).join("\n") };
}

test("every attribute which a tag accepts changes what both targets print", () => {
  for (const tag of Object.keys(htmlTags)) {
    for (const name of [...htmlAttributes, ...tagAttributes[tag] ?? []]) {
      // A tag without text content has no JSX `children` prop; `preserveAspectRatio` only accepts the SVG default.
      if (name === "children" && ["img", "input", "svg"].includes(tag)) continue;
      if (tag === "svg" && name === "preserveAspectRatio") continue;
      assert.ok(values[name], `add a sample value for ${name}`);
      const own = (required[tag] ?? []).filter(other => other !== name).map(other => values[other]);
      // `<svg>` requires either `aria-hidden="true"` or `role="img"` + `aria-label`.
      const svgA11yWithout = tag === "svg"
        ? (name === "aria-hidden" ? ['role="img"', values["aria-label"]] : ['aria-hidden="true"'])
        : [];
      const svgA11yGiven = tag === "svg"
        ? (name === "role" ? [values["aria-label"]]
          : name === "aria-label" ? ['role="img"']
            : name === "aria-hidden" ? [] : ['aria-hidden="true"'])
        : [];
      const fallback = name === "class" && tag === "svg" ? "class={s.alt}"
        : name === "viewBox" ? 'viewBox="0 0 24 24"'
          : `${name}="x.png"`;
      const close = tag === "svg" ? '><path d="M0 0h10v10z" /></svg>' : " />";
      for (const target of ["compose", "dom"] as const) {
        const withoutAttrs = [...own, ...(required[tag]?.includes(name) ? [fallback] : []), ...svgA11yWithout].join(" ");
        const givenAttrs = [...own, ...svgA11yGiven, values[name]].join(" ");
        const without = compile(target, `<${tag} ${withoutAttrs}${close}`);
        const given = compile(target, `<${tag} ${givenAttrs}${close}`);
        assert.deepEqual(given.errors, [], `${target} <${tag} ${name}>`);
        assert.notEqual(given.code, without.code, `${target} drops ${name} of <${tag}>`);
      }
    }
  }
});

test("the attributes of the two primitives reach both targets, and they have no focus events", () => {
  const list = 'items={[props.text]} keyed={(item: string) => item}';
  const render = "{item => <span>{item()}</span>}";
  for (const [name, open, close] of [["VirtualList", `<VirtualList ${list}`, `>${render}</VirtualList>`],
    ["FocusGroup", `<FocusGroup id="g" targets={["a"]}`, "></FocusGroup>"]] as const) {
    const source = (extra: string) => `${open} ${extra}${close}`;
    for (const attribute of ["class", "aria-label", "ref"]) {
      const without = compile("compose", source(""));
      const given = compile("compose", source(values[attribute]));
      assert.notEqual(given.code, without.code, `compose drops ${attribute} of ${name}: ${given.errors}`);
    }
    for (const attribute of ["onFocus", "onBlur"]) {
      assert.ok(compile("compose", source(values[attribute])).errors.length, `${name} accepts ${attribute}`);
    }
  }
});

test("focus events on an element which takes no focus are an error with a hint", () => {
  for (const tag of Object.keys(htmlTags).filter(tag => !["button", "input"].includes(tag))) {
    const own = (required[tag] ?? []).map(name => values[name]).join(" ");
    const { errors } = compile("compose", `<${tag} ${own} onFocus={() => props.act()} />`);
    assert.ok(errors.some(error => error.includes("only <button> and <input> take focus")), `${tag}: ${errors}`);
  }
});
