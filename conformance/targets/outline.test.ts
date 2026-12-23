import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { analyze } from "@plasma-media/kiln-core/parse";
import { checkTarget, type TargetInput } from "@plasma-media/kiln-core/target";
import { outline } from "./outline.ts";

const fixtures = join(import.meta.dirname, "../../fixtures/basic");

function prepare(context: TestContext, screen: string) {
  const root = mkdtempSync(join(tmpdir(), "kiln-outline-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixtures, root, { recursive: true });
  delete process.env.KILN_FLEX_CONTAINER;
  const configPath = join(root, "kiln.config.json");
  const config = JSON.parse(readFileSync(configPath, "utf8")) as Record<string, unknown>;
  delete config.routeRoot;
  delete config.translations;
  writeFileSync(configPath, JSON.stringify(config));
  // Остальные экраны фикстуры используют Button и хуки — цель outline объявила бы их
  // неподдержанными; тесту нужен чистый проект из Box и Text.
  for (const name of ["Controls", "Trace", "Label"]) rmSync(join(root, `src/screens/${name}.tsx`));
  writeFileSync(join(root, "src/screens/Home.tsx"), screen);
  writeFileSync(join(root, "src/screens/Home.module.css"), ".root { width: 100px; }\n");
  const result = analyze(configPath);
  assert.deepEqual(result.diagnostics.filter(d => d.level === "error"), []);
  const input: TargetInput = {
    ir: result.ir, css: result.css, cssSources: result.cssSources, views: result.ui ?? [],
    logic: result.logic, logicSources: result.logicSources, translations: result.translations,
    routes: result.routes,
    contractsPackage: typeof config.contractsPackage === "string" ? config.contractsPackage : "kiln.generated.contracts",
    cssChecks: result.cssChecks,
  };
  return { root, input };
}

test("цель outline печатает дерево Box и Text", context => {
  const { input } = prepare(context, [
    'import { Box, Text } from "@plasma-media/kiln";',
    "export function Home() {",
    '  const title = "Привет";',
    "  return <Box><Text>{title}</Text><Box /></Box>;",
    "}",
    "",
  ].join("\n"));
  assert.deepEqual(checkTarget(outline, input).filter(d => d.code === "KTGT0001"), []);
  const text = outline.emit(input).get("outline/Home.txt");
  assert.ok(text, "цель печатает дерево");
  assert.match(text, /^Home\nBox\n {2}Text\n {2}Box\n$/);
});

test("цель outline объявляет Image неподдержанным и даёт KTGT0001 с верной строкой", context => {
  const screen = [
    'import { Box, Image } from "@plasma-media/kiln";',
    "export function Home() {",
    '  const poster = "/poster.png";',
    "  return <Box>",
    "    <Image src={poster} />",
    "  </Box>;",
    "}",
    "",
  ].join("\n");
  const { root, input } = prepare(context, screen);
  const issues = checkTarget(outline, input).filter(d => d.code === "KTGT0001");
  assert.equal(issues.length, 1);
  assert.match(issues[0].message, /Image is not supported by target outline/);
  assert.ok(issues[0].file.endsWith("screens/Home.tsx"), issues[0].file);
  const source = readFileSync(join(root, "src", input.views[0].file), "utf8");
  assert.equal(source.split("\n")[issues[0].line - 1].includes("<Image"), true,
    `строка ${issues[0].line}: ${source.split("\n")[issues[0].line - 1]}`);
});