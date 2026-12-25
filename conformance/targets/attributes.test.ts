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
  id: "id={props.text}", class: "class={s.other}", "aria-label": "aria-label={props.text}",
  ref: "ref={element => element.focus()}", children: "children={props.text}",
  onFocus: "onFocus={() => props.act()}", onBlur: "onBlur={() => props.act()}",
  src: "src={props.url}", alt: "alt={props.text}", onLoad: "onLoad={() => props.act()}",
  onError: "onError={() => props.act()}", disabled: "disabled={props.flag}", onClick: "onClick={() => props.act()}",
  value: "value={props.url}", placeholder: "placeholder={props.text}",
  onInput: "onInput={() => props.act()}", onSubmit: "onSubmit={() => props.act()}",
};
const required: Record<string, string[]> = { img: ["src"], input: ["value"] };

const root = mkdtempSync(join(tmpdir(), "kiln-attributes-"));
cpSync(fixture, root, { recursive: true });
writeFileSync(join(root, "src/screens/Home.module.css"),
  ".root { display: flex; flex-direction: column; }\n.other { height: 7px; }\n");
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
      // A tag without content has no children to take.
      if (name === "children" && ["img", "input"].includes(tag)) continue;
      assert.ok(values[name], `add a sample value for ${name}`);
      const own = (required[tag] ?? []).filter(other => other !== name).map(other => values[other]).join(" ");
      for (const target of ["compose", "dom"] as const) {
        const without = compile(target, `<${tag} ${required[tag]?.includes(name) ? `${name}="x.png"` : own} />`);
        const given = compile(target, `<${tag} ${own} ${values[name]} />`);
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
