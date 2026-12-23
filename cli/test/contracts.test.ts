import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build, formatDiagnostic } from "../src/index.ts";

const fixtures = resolve(import.meta.dirname, "../../fixtures/contracts");
const golden = resolve(import.meta.dirname, "golden/contracts");
const config = "kiln.config.json";

function prepare(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "kiln-contracts-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  const app = join(root, "app");
  cpSync(fixtures, app, { recursive: true });
  return { root, app };
}

test("Kotlin and JS contracts and TypeScript signatures match the golden files", context => {
  const { root, app } = prepare(context);
  for (const [target, files] of [
    ["compose", ["compose/contracts/Routes.kt", "compose/contracts/Translations.kt"]],
    ["dom", ["routes.mjs", "routes.d.mts", "translations.mjs", "translations.d.mts"]],
  ] as const) {
    const out = join(root, target);
    const result = build({ config: join(app, config), target, out });
    assert.deepEqual(result.diagnostics, []);
    for (const file of files) {
      assert.equal(readFileSync(join(out, file), "utf8"), readFileSync(join(golden, file.split("/").at(-1)!), "utf8"), file);
    }
    const hierarchy = JSON.parse(readFileSync(join(out, "routes.json"), "utf8"));
    assert.equal(hierarchy.find((item: { path: string }) => item.path === "/title/$id").parent, "/");
    const maps = JSON.parse(readFileSync(join(out, "translations.map.json"), "utf8"));
    const source = maps.sources.find((item: { locale: string; key: string }) => item.locale === "ru" && item.key === "home");
    assert.equal(readFileSync(join(app, source.span.file), "utf8").slice(source.span.start, source.span.end), '"home": "Главная"');
  }
});

test("translation and route problems report the authored source position", context => {
  const { root, app } = prepare(context);
  const edit = (file: string, transform: (source: string) => string) => {
    const path = join(app, file);
    writeFileSync(path, transform(readFileSync(path, "utf8")));
  };
  edit("strings/uk/catalog.json", source => source
    .replace(/^  "home":.*\n/m, '  "extra": "Лишнє",\n')
    .replace(/^    "count_few":.*\n/m, "")
    .replaceAll("{{name}}", "{{viewer}}"));
  edit("app/domain/Screens.tsx", source => source
    .replace('t("home")', 't("missing")')
    .replace('t("search")', 't("search", { surplus: 1 })')
    .replace('count: 3, name: "A"', 'count: "three"')
    .replace('const { t } = useTranslation("catalog");\n  return <Text>{t("player")}</Text>;', 'useTranslation("unknown");\n  return <Text>Literal</Text>;')
    .replace('params: { id: "1" }, search: { from: "search" }',
      'params: { id: 42 }, search: { from: 123, extra: "" }')
    + 'export function BadRoute() {\n  const { t } = useTranslation("catalog");\n  const navigate = useNavigate();\n  return <Button onClick={() => navigate({ to: "/unknown" })}><Text>{t("search")}</Text></Button>;\n}\n');
  const result = build({ config: join(app, config), target: "dom", out: join(root, "out") });
  assert.equal(result.manifest, undefined);
  const errors = result.diagnostics.map(formatDiagnostic);
  for (const [file, line, code] of [
    ["strings/uk/catalog.json", 1, "KI18N0001"],
    ["strings/uk/catalog.json", 2, "KI18N0002"],
    ["strings/uk/catalog.json", 1, "KI18N0004"],
    ["strings/uk/catalog.json", 7, "KI18N0003"],
    ["domain/Screens.tsx", 4, "KI18N0006"],
    ["domain/Screens.tsx", 9, "KI18N0007"],
    ["domain/Screens.tsx", 13, "KI18N0007"],
    ["domain/Screens.tsx", 16, "KI18N0005"],
    ["domain/Screens.tsx", 17, "KI18N0008"],
    ["domain/Screens.tsx", 9, "KROUTE0003"],
    ["domain/Screens.tsx", 26, "KROUTE0002"],
  ] as const) {
    const expected = new RegExp(file + ":" + line + ":\\d+: error " + code);
    assert.ok(errors.some(error => expected.test(error)), errors.join("\n"));
  }
});

test("KI18N0008 flags string concatenation and template literals in JSX at the literal position", context => {
  const { root, app } = prepare(context);
  const screenPath = join(app, "app/domain/Screens.tsx");
  const extra = [
    "",
    "export function ConcatBad(props: { name: string }) {",
    '  return <Text>{"Привет " + props.name}</Text>;',
    "}",
    "export function ConcatRightBad(props: { name: string }) {",
    '  return <Text>{props.name + " готово"}</Text>;',
    "}",
    "export function TemplateBad(props: { name: string }) {",
    "  return <Text>{`Привет ${props.name}`}</Text>;",
    "}",
    "export function ConcatSpaceOk(props: { a: string; b: string }) {",
    '  return <Text>{props.a + " " + props.b}</Text>;',
    "}",
    "",
  ].join("\n");
  const baseLines = readFileSync(screenPath, "utf8").split("\n").length;
  writeFileSync(screenPath, readFileSync(screenPath, "utf8") + extra);
  const result = build({ config: join(app, config), target: "dom", out: join(root, "out") });
  const i18n = result.diagnostics.filter(d => d.code === "KI18N0008");
  assert.equal(i18n.length, 3, i18n.map(formatDiagnostic).join("\n"));
  assert.deepEqual(
    i18n.map(d => [d.line - baseLines, d.column]),
    [
      [2, 17], // "Привет " starts at column 17
      [5, 30], // " готово" starts at column 30
      [8, 17], // `Привет ${props.name}` starts at column 17
    ],
  );
});
