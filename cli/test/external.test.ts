import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { SourceMap } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { build, inputs } from "../src/index.ts";

// KILN-31: модули из папок вне `sourceRoot`.
const fixture = fileURLToPath(new URL("../../fixtures/external/", import.meta.url));
const api = fileURLToPath(new URL("../../fixtures/basic/node_modules/@plasma-media/kiln", import.meta.url));
const targets = ["compose", "dom"] as const;

function project(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "kiln-external-"));
  // Node's rmSync removes a symbolic link itself and never follows it.
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  mkdirSync(join(root, "node_modules/@plasma-media"), { recursive: true });
  symlinkSync(api, join(root, "node_modules/@plasma-media/kiln"));
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  const run = (target: "compose" | "dom", platform?: string) => {
    const out = join(root, "out", platform ?? target);
    const result = build({ config: join(root, "app/kiln.config.json"), target, platform, out });
    const outputs = result.manifest?.outputs ?? [];
    const read = (file: string) => readFileSync(join(out, file), "utf8");
    return { ...result, out, outputs, read, text: () => outputs.filter(name => !name.endsWith(".map") && !name.endsWith(".json"))
      .map(read).join("\n") };
  };
  return { root, write, run };
}

/** Каждый относительный импорт веб-вывода и пакет Kotlin ведут в существующий файл. */
function assertResolved(built: ReturnType<ReturnType<typeof project>["run"]>) {
  const packages = new Set(built.outputs.filter(name => name.endsWith(".kt"))
    .map(name => /^package (\S+)/m.exec(built.read(name))?.[1]));
  for (const name of built.outputs) {
    if (/\.(?:mjs|tsx)$/.test(name)) {
      for (const [, specifier] of built.read(name).matchAll(/^(?:(?:import|export)\b[^"\n=]*? from |import )"([^"]+)";/gm)) {
        if (specifier.startsWith(".")) {
          assert.ok(existsSync(join(built.out, posix.join(posix.dirname(name), specifier))), `${name}: ${specifier}`);
        } else assert.match(specifier, /^(?:solid-js|@solidjs\/web|@plasma-media\/kiln-runtime-web)/, `${name}: ${specifier}`);
      }
    }
    if (name.endsWith(".kt")) {
      for (const [, path] of built.read(name).matchAll(/^import (kiln\.generated\.\S+)\.[^.\s]+(?: as \S+)?$/gm)) {
        assert.ok(packages.has(path), `${name}: ${path}`);
      }
    }
  }
}

test("external .ts, .tsx and CSS are compiled through paths, relative paths and re-exports", context => {
  const { run } = project(context);
  for (const target of targets) {
    const built = run(target);
    assert.deepEqual(built.diagnostics, []);
    const text = built.text();
    for (const value of ["OUTER", "LOCAL", "BASE", "OTHER", "SUFFIX"]) assert.ok(text.includes(`"${value}"`), `${target} ${value}`);
    assert.ok(built.outputs.every(name => !name.split("/").includes("..")));
    // Внешние файлы с теми же именами лежат отдельно от внутренних и друг от друга.
    assert.equal(built.outputs.filter(name => /(?:FavLogic\.kt|fav\.mjs)$/.test(name)).length, 4);
    assert.ok(text.includes("336699"), "external component style");
    assert.ok(text.includes("223344"), "external CSS module by alias");
    assert.ok(!text.includes('"UNUSED"') && !built.outputs.some(name => /[Uu]nused/.test(name)), "unimported files");
    assertResolved(built);
  }
  assert.doesNotMatch(run("dom").read("index.tsx"), /Badge/, "an external component is not a screen of its own");
});

test("a CSS module imported through a paths alias works without any external file", context => {
  const { run, write } = project(context);
  write("app/src/Home.tsx", [
    'import { Box } from "@plasma-media/kiln";',
    'import own from "@app/ui/home.module.css";',
    "export function Home() { return <Box class={own.root} />; }",
  ].join("\n"));
  for (const target of targets) {
    const built = run(target);
    assert.deepEqual(built.diagnostics, []);
    assert.deepEqual(JSON.parse(built.read("css-ir.json")).modules.map((module: { file: string }) => module.file), ["ui/home.module.css"]);
  }
  write("app/src/Home.tsx", 'import own from "@app/ui/missing.module.css";\nimport { Box } from "@plasma-media/kiln";\nexport function Home() { return <Box class={own.root} />; }\n');
  assert.ok(run("dom").diagnostics.some(item => item.level === "error" && item.file === "Home.tsx" && item.line === 1));
});

test("a routed external component is a screen", context => {
  const { run, write } = project(context);
  write("app/kiln.config.json", JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json", routeRoot: "src/routes" }));
  write("lib/Page.tsx", 'import { Box } from "@plasma-media/kiln";\nexport function Page() { return <Box />; }\n');
  write("app/src/routes/index.ts", [
    'import { createFileRoute } from "@plasma-media/kiln";',
    'import { Page } from "@lib/Page";',
    'export const Route = createFileRoute("/")({ component: Page });',
  ].join("\n"));
  for (const target of targets) {
    const built = run(target);
    assert.deepEqual(built.diagnostics, []);
    if (target === "dom") assert.match(built.read("index.tsx"), /"\.\.\/\.\.\/lib\/Page\.tsx#Page"/);
    else assert.match(built.text(), /m_kilnext\.m_up2\.m_lib\.m_Page_2e_tsx\.Screen_Page\(\)/);
  }
});

test("output is the same in another directory and has no absolute paths", context => {
  const first = project(context);
  const second = project(context);
  for (const target of targets) {
    const [a, b] = [first.run(target), second.run(target)];
    assert.ok(a.outputs.length);
    assert.deepEqual(a.outputs, b.outputs);
    for (const name of a.outputs) {
      assert.equal(a.read(name), b.read(name), name);
      assert.ok(!a.read(name).includes(first.root), name);
    }
  }
});

test("an external module may not take the output name of another one", context => {
  const { run, write } = project(context);
  write("app/src/kilnext/up2/lib/suffix.ts", 'export function own(): string { return "OWN"; }\n');
  write("app/src/use.ts", 'export { own } from "./kilnext/up2/lib/suffix";\n');
  write("app/src/api/base.ts", 'import { own } from "../use";\nexport function base(): string { return own(); }\n');
  for (const target of targets) {
    assert.ok(run(target).diagnostics.some(item => item.code === "KFR0007" && /same output name/.test(item.message)), target);
  }
});

test("packages are judged by their real path", context => {
  const { root, run, write } = project(context);
  const source = (name: string) => [
    'import { Text } from "@plasma-media/kiln";',
    `import { value } from "${name}";`,
    "export function Home() { return <Text>{value()}</Text>; }",
  ].join("\n");
  const code = 'export function value(): string { return "PACKAGE"; }\n';
  const manifest = JSON.stringify({ name: "dep", type: "module", exports: { ".": "./index.ts" } });
  // Обычная зависимость и зависимость pnpm: ссылка на хранилище внутри node_modules.
  write("node_modules/dep/index.ts", code);
  write("node_modules/dep/package.json", manifest);
  write("node_modules/.pnpm/store/node_modules/linked/index.ts", code);
  write("node_modules/.pnpm/store/node_modules/linked/package.json", manifest);
  symlinkSync(join(root, "node_modules/.pnpm/store/node_modules/linked"), join(root, "node_modules/linked"));
  // Ссылка из исходников в node_modules — тот же пакет.
  symlinkSync(join(root, "node_modules/dep"), join(root, "app/src/vendor"));
  for (const name of ["dep", "linked", "./vendor/index"]) {
    write("app/src/Home.tsx", source(name));
    for (const target of targets) {
      const errors = run(target).diagnostics.filter(item => item.level === "error");
      assert.ok(errors.some(item => item.file === "Home.tsx" && item.line === 2), `${name} ${target}: ${JSON.stringify(errors)}`);
    }
  }
  rmSync(join(root, "app/src/vendor"));
  // Пакет workspace: реальный путь вне node_modules — это исходники проекта.
  write("packages/ws/index.ts", code);
  write("packages/ws/package.json", manifest);
  symlinkSync(join(root, "packages/ws"), join(root, "node_modules/ws"));
  write("app/src/Home.tsx", source("ws"));
  for (const target of targets) {
    const built = run(target);
    assert.deepEqual(built.diagnostics, []);
    assert.ok(built.text().includes('"PACKAGE"'), target);
    assertResolved(built);
  }
});

test("diagnostics and source maps name the external file", context => {
  const { run, write } = project(context);
  write("lib/suffix.ts", "export function suffix(): string {\n  const wrong: string = 1;\n  return wrong;\n}\n");
  for (const target of targets) {
    assert.ok(run(target).diagnostics.some(item => item.code === "KFR0001" && item.file === "../../lib/suffix.ts" && item.line === 2), target);
  }
  write("lib/suffix.ts", "class Nope {}\nexport function suffix(): string {\n  return String(new Nope());\n}\n");
  for (const target of targets) {
    assert.ok(run(target).diagnostics.some(item => item.code.startsWith("KLOG") && item.file === "../../lib/suffix.ts" && item.line === 1), target);
  }
  write("lib/suffix.ts", 'export function suffix(): string {\n  return "SUFFIX";\n}\n');
  const web = run("dom");
  const map = JSON.parse(web.read("dom/logic/kilnext/up2/lib/suffix.mjs.map"));
  assert.deepEqual(map.sources, ["../../lib/suffix.ts"]);
  const origin = new SourceMap({ ...map, sourceRoot: "" }).findEntry(0, 0);
  assert.ok("originalSource" in origin && origin.originalSource === "../../lib/suffix.ts");
  assert.deepEqual(JSON.parse(web.read("dom/ui/kilnext/up2/lib/Badge.tsx.map")).sources, ["../../lib/Badge.tsx"]);
  const kotlin = run("compose");
  const sidecar = JSON.parse(kotlin.read("compose/kiln/generated/logic/m_kilnext/m_up2/m_lib/m_suffix/SuffixLogic.kt.map.json"));
  assert.ok(sidecar.mappings.length);
  assert.ok(sidecar.mappings.every((entry: { sourceFile: string }) => entry.sourceFile === "../../lib/suffix.ts"));
});

test("a value import without a file in the output is an error on the import line", context => {
  const { run, write, root } = project(context);
  write("app/src/data.json", '{"name":"x"}\n');
  write("app/src/native.d.ts", "export declare function native(): string;\nexport interface Shape { name: string }\n");
  write("app/src/ambient.d.ts", 'declare module "virtual:thing" { export const thing: string }\n');
  const config = JSON.parse(readFileSync(join(root, "app/tsconfig.json"), "utf8"));
  config.compilerOptions.resolveJsonModule = true;
  write("app/tsconfig.json", JSON.stringify(config));
  const home = (line: string, use: string) => write("app/src/Home.tsx",
    `import { Text } from "@plasma-media/kiln";\n${line}\nexport function Home() { return <Text>{${use}}</Text>; }\n`);
  for (const [line, use, reason] of [
    ['import data from "./data.json";', "data.name", /only \.ts, \.tsx/],
    ['import { native } from "./native";', "native()", /declaration file|external npm package/],
    ['import { thing } from "virtual:thing";', "thing", /does not resolve|external npm package/],
  ] as const) {
    home(line, use);
    for (const target of targets) {
      const built = run(target);
      assert.equal(built.manifest, undefined, `${line} ${target}`);
      assert.ok(built.diagnostics.some(item => item.file === "Home.tsx" && item.line === 2 && reason.test(item.message)),
        `${line}: ${JSON.stringify(built.diagnostics)}`);
    }
  }
  // Только типы — откуда угодно, в том числе без слова `type`.
  write("node_modules/dep/index.d.ts", "export interface Named { name: string }\n");
  for (const line of ['import type { Shape } from "./native";', 'import { type Shape } from "./native";',
    'import { Shape } from "./native";', 'import type { Named as Shape } from "dep";']) {
    home(`${line}\nconst shape: Shape = { name: "typed" };`, "shape.name");
    for (const target of targets) assert.deepEqual(run(target).diagnostics, [], `${line} ${target}`);
  }
});

test("a symlink inside sourceRoot and a direct import are one module", context => {
  const { run, write, root } = project(context);
  symlinkSync(join(root, "lib"), join(root, "app/src/shared"));
  write("lib/labels.ts", 'export function title(): string { return "TITLE"; }\n');
  write("app/src/api/fav.ts", [
    'import { outer } from "../shared/fav";',
    'import { outer as direct } from "@lib/fav";',
    "export function inner(): string { return outer() + direct(); }",
  ].join("\n"));
  for (const target of targets) {
    const built = run(target);
    assert.deepEqual(built.diagnostics, []);
    const copies = built.outputs.filter(name => !name.endsWith(".map") && !name.endsWith(".json") && built.read(name).includes('return "OUTER"'));
    assert.equal(copies.length, 1, `${target} ${copies.join()}`);
    assert.match(copies[0], /shared/);
    assertResolved(built);
  }
});

test("a .tsx without components imports the file its .ts code was written to", context => {
  const { run, write } = project(context);
  write("app/src/tags.ts", 'export function tag(): string { return "TAG"; }\n');
  write("app/src/words.tsx", 'import { tag } from "./tags";\nexport function words(): string { return tag(); }\n');
  write("app/src/Home.tsx", [
    'import { Text } from "@plasma-media/kiln";',
    'import { words } from "./words";',
    "export function Home() { return <Text>{words()}</Text>; }",
  ].join("\n"));
  for (const target of targets) {
    const built = run(target);
    assert.deepEqual(built.diagnostics, []);
    assertResolved(built);
  }
});

test("kiln inputs lists external files, also when the build fails", context => {
  const { run, write, root } = project(context);
  const config = join(root, "app/kiln.config.json");
  const manifest = run("dom").manifest!;
  for (const file of ["../lib/Badge.module.css", "../lib/card.module.css", "../lib/suffix.ts", "../other/lib/fav.ts"]) {
    assert.ok(file in manifest.inputs, file);
  }
  assert.deepEqual(inputs({ config }), manifest.inputs);
  write("lib/suffix.ts", "export function suffix(): string { return 1; }\n");
  assert.ok("../lib/suffix.ts" in inputs({ config }));
});

// Стык с KILN-30: ветка чужой платформы убирает и внешние модули.
test("external modules of another platform's branch stay out of the build", context => {
  const { run, write } = project(context);
  for (const name of ["Tv", "Web", "Both"]) {
    write(`lib/${name}.tsx`, [
      'import { Box, Text } from "@plasma-media/kiln";',
      `import { ${name.toLowerCase()} } from "./${name}Logic";`,
      `import styles from "@lib/${name}.module.css";`,
      `export function ${name}() { return <Box class={styles.root}><Text>{${name.toLowerCase()}()}</Text></Box>; }`,
    ].join("\n"));
    write(`lib/${name}Logic.ts`,
      `export function ${name.toLowerCase()}(): string { return "${name.toUpperCase()}_CODE"; }\n`);
    write(`lib/${name}.module.css`, `.root { width: ${{ Tv: 11, Web: 22, Both: 33 }[name]}px; }\n`);
  }
  // Копия `.tsx` без компонентов: свёртка переписывает её импорт, замена пути идёт поверх.
  write("app/src/words.tsx", [
    'import { tv } from "@lib/TvLogic";',
    'import { both, spare } from "@lib/Words";',
    "export function words(): string { return both(); }",
    "export function tvWords(): string { return tv() + spare(); }",
  ].join("\n"));
  write("lib/Words.ts", 'export function both(): string { return "KEPT_WORDS"; }\nexport function spare(): string { return "SPARE"; }\n');
  write("app/src/Home.tsx", [
    'import { Box, Show, Text, usePlatform } from "@plasma-media/kiln";',
    'import { Tv } from "@lib/Tv";',
    'import { Web } from "@lib/Web";',
    'import { Both } from "@lib/Both";',
    'import { words, tvWords } from "./words";',
    "export function Home() {",
    '  const android = usePlatform() === "android";',
    "  return <Box><Both /><Text>{words()}</Text><Show when={android} fallback={<Web />}><Tv /><Text>{tvWords()}</Text></Show></Box>;",
    "}",
  ].join("\n"));
  for (const [target, platform, kept, gone] of [
    ["compose", "android", "TV", "WEB"], ["dom", "web", "WEB", "TV"], ["dom", "tizen", "WEB", "TV"],
  ] as const) {
    const built = run(target, platform);
    assert.deepEqual(built.diagnostics, []);
    const text = built.text();
    const width = { TV: 11, WEB: 22, BOTH: 33 };
    for (const name of [kept, "BOTH"] as const) {
      assert.ok(text.includes(`${name}_CODE`), `${platform} ${name}`);
      assert.match(text, new RegExp(`\\b${width[name]}(?:px|\\.0\\.dp|\\.dp)`), `${platform} ${name} css`);
    }
    assert.ok(!text.includes(`${gone}_CODE`), `${platform} ${gone}`);
    assert.doesNotMatch(text, new RegExp(`\\b${width[gone]}(?:px|\\.0\\.dp|\\.dp)`), `${platform} ${gone} css`);
    assert.ok(!built.outputs.some(name => name.includes(gone === "TV" ? "/Tv" : "/Web")), built.outputs.join());
    assert.ok(text.includes("KEPT_WORDS"));
    assertResolved(built);
  }
});
