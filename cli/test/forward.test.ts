// KILN-33: имя, которое используют выше строки с его значением, и вызов до инициализации.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "../src/index.ts";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const fixture = (name: string) => readFileSync(join(repo, "fixtures/kiln33/src", name), "utf8");

function compile(context: TestContext, files: Record<string, string>, target: "compose" | "dom" = "compose") {
  const root = mkdtempSync(join(tmpdir(), "kiln-forward-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  mkdirSync(join(root, "node_modules/@plasma-media"), { recursive: true });
  symlinkSync(join(repo, "cli"), join(root, "node_modules/@plasma-media/kiln"), "dir");
  const all = {
    "kiln.config.json": JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }),
    "tsconfig.json": readFileSync(join(repo, "conformance/hooks-project/tsconfig.json"), "utf8"),
    ...files,
  };
  for (const [name, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  const out = join(root, "out");
  const result = build({ config: join(root, "kiln.config.json"), target, out });
  const kotlin = result.manifest ? (readdirSync(out, { recursive: true }) as string[])
    .filter(file => /\.(kt|tsx)$/.test(file)).map(file => readFileSync(join(out, file), "utf8")).join("\n") : "";
  return { errors: result.diagnostics.filter(d => d.level === "error"), kotlin, files: result.manifest?.outputs ?? [] };
}

test("KILN-33/2: component, hook and function declare a name before its first use", context => {
  const { errors, kotlin } = compile(context, {
    "src/order.ts": fixture("order.ts"),
    "src/use-toggle.ts": fixture("use-toggle.ts"),
    "src/screens/Forward.tsx": fixture("screens/Forward.tsx"),
  });
  assert.deepEqual(errors, []);
  for (const name of ["second", "odd", "self", "limit", "name", "write", "wait", "doubled", "state", "setCount"]) {
    const match = kotlin.match(new RegExp(`var (u_${name}|${name}): `));
    assert.ok(match, name);
    const id = match[1];
    const declared = match.index!;
    assert.ok(new RegExp(`var ${id}: .* by .*KilnLater`).test(kotlin), name);
    assert.ok(kotlin.indexOf(`${id} = `, declared + id.length + 8) > declared, `${name} is assigned later`);
  }
  // Функция-объявление, вызванная раньше своего места, поднята; вызванная только ниже остаётся на месте.
  assert.ok(kotlin.indexOf("val hoisted: ") >= 0 && kotlin.indexOf("val hoisted: ") < kotlin.indexOf("val later: "));
  assert.ok(kotlin.indexOf("val late: ") >= 0 && kotlin.indexOf("val late: ") < kotlin.indexOf("val total"));
  assert.ok(kotlin.indexOf("val later: ") > kotlin.indexOf("self = "));
  assert.match(kotlin, /else \(name!!\)/);
  assert.doesNotMatch(kotlin, /var (?:u_)?even: |var (?:u_)?first: /);
  // A hoisted function names a setter taken apart above it: the setter is declared before the function is.
  assert.ok(kotlin.indexOf("var u_setPicked: ") >= 0 && kotlin.indexOf("var u_setPicked: ") < kotlin.indexOf("val u_pick: "));
});

const early: [string, string][] = [
  ["a call through a function", `  const load = () => limit;\n  const first = load();\n  const limit = 3;\n  return first;`],
  ["mutual recursion started too early", `  const a = (n: number): number => n > 0 ? b(n - 1) : 0;\n  a(2);\n  const b = (n: number): number => a(n);\n  return 0;`],
  ["a hoisted function reading a later constant", `  const first = read();\n  const limit = 3;\n  function read() { return limit; }\n  return first;`],
  ["an array callback", `  const load = (x: number) => x + limit;\n  const all = [1].map(load);\n  const limit = 3;\n  return all.length;`],
];

for (const [name, body] of early) {
  test(`KLOG0028: ${name}`, context => {
    const { errors } = compile(context, {
      "src/model.ts": `export function run(): number {\n${body}\n}\n`,
      "src/screens/Home.tsx": `import { run } from "../model";\nexport default function Home() { return <span>{run()}</span>; }\n`,
    });
    assert.deepEqual([...new Set(errors.map(d => d.code))], ["KLOG0028"], JSON.stringify(errors));
    assert.match(errors[0].message, /runs before \w+ is initialized.*ReferenceError/);
  });
}

test("KLOG0028: a function which is only passed on, or called below, is fine", context => {
  const { errors } = compile(context, {
    "src/model.ts": `export function run(): number {
  const load = () => limit;
  const later = [load];
  const limit = 3;
  return load() + later.length;
}
`,
    "src/screens/Home.tsx": `import { run } from "../model";\nexport default function Home() { return <span>{run()}</span>; }\n`,
  });
  assert.deepEqual(errors, []);
});

test("KILN-33/3: a file named only with import type gives its types and no code", context => {
  const { errors, kotlin } = compile(context, Object.fromEntries(
    ["shapes.ts", "tags.ts", "shelf.ts", "screens/Types.tsx"].map(name => [`src/${name}`, fixture(name)])));
  assert.deepEqual(errors, []);
  for (const declaration of [/data class T_Movie\(/, /data class T_Shelf\(/, /data class T_Tag\(/]) assert.match(kotlin, declaration);
  assert.doesNotMatch(kotlin, /notCompiled|alsoNotCompiled|window\.location/);
});

test("KILN-33/4: the remote of the web is a module of its own, only for screens which declare a FocusGroup", context => {
  const home = (body: string) => ({
    "src/screens/Home.tsx": `import { FocusGroup } from "@plasma-media/kiln";\nexport default function Home() { return ${body}; }\n`,
  });
  const without = compile(context, home(`<button id="a" />`), "dom");
  assert.deepEqual(without.errors, []);
  assert.ok(!without.files.includes("dom/ui-focus.tsx"));
  assert.doesNotMatch(without.kotlin, /registerKilnFocusGroup/);
  const withGroup = compile(context, home(`<div><FocusGroup id="row" targets={["a"]} /><button id="a" /></div>`), "dom");
  assert.ok(withGroup.files.includes("dom/ui-focus.tsx"));
});

test("KILN-33/2: a remembered name declared ahead names the type of its holder", context => {
  const { errors, kotlin } = compile(context, {
    "src/use-later.ts": fixture("use-later.ts"),
    "src/screens/Later.tsx": fixture("screens/Later.tsx"),
  });
  assert.deepEqual(errors, []);
  // Without the type argument Kotlin finds no delegate in `by remember { … }`.
  assert.doesNotMatch(kotlin, /by remember \{ KilnLater/);
  for (const type of ["Double", "String", "String\\?", "MutableList<Double>"]) {
    assert.match(kotlin, new RegExp(`by remember<KilnLater<${type}>> \\{ KilnLater\\(\\) \\}`), type);
  }
});
