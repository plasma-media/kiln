import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { analyze, apiTypeUrls } from "@plasma-media/kiln-core/parse";
import { checkTarget } from "@plasma-media/kiln-core/target";
import { compose } from "@plasma-media/kiln-target-compose";
import { dom } from "@plasma-media/kiln-target-web";
import { build, check } from "../src/index.ts";

const fixture = fileURLToPath(new URL("../../fixtures/basic/", import.meta.url));
const cli = fileURLToPath(new URL("../bin/kiln.mjs", import.meta.url));

const brokenCss = [
  ".row { width: 240px; }",
  ".a { flex-grow: 1; flex-basis: 40px; max-width: 60px; }",
  ".b { flex-grow: 1; flex-basis: 40px; }",
].join("\n");
const brokenScreen = [
  'import { Box } from "@plasma-media/kiln";',
  'import styles from "./Home.module.css";',
  "export function Home() {",
  "  return <Box class={styles.row}><Box class={styles.a} /><Box class={styles.b} /></Box>;",
  "}",
  "",
].join("\n");

function prepare(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "kiln-check-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  delete process.env.KILN_FLEX_CONTAINER;
  return { root, config: join(root, "kiln.config.json") };
}

function writeConfig(root: string, name: string, targets: unknown): string {
  const base = JSON.parse(readFileSync(join(root, "kiln.config.json"), "utf8")) as Record<string, unknown>;
  const path = join(root, name);
  writeFileSync(path, JSON.stringify(targets === undefined ? base : { ...base, targets }));
  return path;
}

test("check без ошибок: базовая фикстура, цели по умолчанию из реестра", context => {
  const p = prepare(context);
  const result = check({ config: p.config });
  assert.deepEqual(result.diagnostics.filter(d => d.level === "error"), []);
});

test("check: KCSS0014 виден по умолчанию и исчезает с targets: [dom]", context => {
  const p = prepare(context);
  writeFileSync(join(p.root, "src/screens/Home.module.css"), brokenCss);
  writeFileSync(join(p.root, "src/screens/Home.tsx"), brokenScreen);
  const all = check({ config: p.config });
  assert.equal(all.diagnostics.filter(d => d.code === "KCSS0014").length, 1);
  const domOnly = check({ config: writeConfig(p.root, "dom-only.config.json", ["dom"]) });
  assert.equal(domOnly.diagnostics.filter(d => d.code === "KCSS0014").length, 0);
});

test("check: неизвестная цель — исключение; дубликаты и пустой список — диагностика KFR0002", context => {
  const p = prepare(context);
  assert.throws(() => check({ config: writeConfig(p.root, "a.json", ["tizen"]) }), /Unknown target "tizen"/);
  for (const targets of [["dom", "dom"], []]) {
    const result = check({ config: writeConfig(p.root, `b-${targets.length}.json`, targets) });
    assert.equal(result.diagnostics.filter(d => d.code === "KFR0002").length, 1, JSON.stringify(targets));
  }
});

test("CLI: kiln check --config ставит код возврата 1 и печатает диагностику", () => {
  const root = mkdtempSync(join(tmpdir(), "kiln-check-cli-"));
  try {
    cpSync(fixture, root, { recursive: true });
    delete process.env.KILN_FLEX_CONTAINER;
    writeFileSync(join(root, "src/screens/Home.module.css"), brokenCss);
    writeFileSync(join(root, "src/screens/Home.tsx"), brokenScreen);
    const bad = spawnSync(process.execPath, [cli, "check", "--config", join(root, "kiln.config.json")], { encoding: "utf8" });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /KCSS0014/);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

// KILN-18 поправка 4: снимок потерял KCSS0015 в дом-логе kiln-plasma (намеренно,
// пункт 3). kiln check для этого же проекта печатает KCSS0015 из проверки цели compose.
test("kiln check для kiln-plasma печатает KCSS0015 (проверка цели compose)", () => {
  const config = fileURLToPath(new URL("../../bench/ui-proto/kiln-plasma/kiln.config.json", import.meta.url));
  const result = check({ config });
  assert.ok(result.diagnostics.some(d => d.code === "KCSS0015"), "KCSS0015 печатается kiln check");
  // Код выдаёт только проверка цели compose: dom его не даёт.
  const r = analyze(config, apiTypeUrls);
  const input = {
    ir: r.ir, css: r.css, cssSources: r.cssSources, views: r.ui ?? [], logic: r.logic,
    logicSources: r.logicSources, translations: r.translations, routes: r.routes,
    contractsPackage: "kiln.generated.proto", cssChecks: r.cssChecks,
  };
  assert.ok(checkTarget(compose, input).some(d => d.code === "KCSS0015"), "compose даёт KCSS0015");
  assert.ok(!checkTarget(dom, input).some(d => d.code === "KCSS0015"), "dom не даёт KCSS0015");
});
// KILN-18-R1 правка 2: build вызывает checkTarget — KTGT0001 одинаков в check и build,
// при ошибке сборки ничего не записывается.
test("KILN-18-R1 правка 2: KTGT0001 одинаков в check и build, build ничего не пишет", context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-ktgt-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  delete process.env.KILN_FLEX_CONTAINER;
  const configPath = join(root, "kiln.config.json");
  const config = JSON.parse(readFileSync(configPath, "utf8")) as Record<string, unknown>;
  config.targets = ["compose"];
  writeFileSync(configPath, JSON.stringify(config));
  const original = compose.capabilities.Box;
  compose.capabilities.Box = { unsupported: "тест правки 2" };
  try {
    const checked = check({ config: configPath });
    assert.ok(checked.diagnostics.some(d => d.code === "KTGT0001" && d.message.includes("Box is not supported")),
      "check печатает KTGT0001 на неподдержанную возможность");
    const out = join(root, "out");
    const built = build({ config: configPath, target: "compose", out });
    assert.deepEqual(built.diagnostics, checked.diagnostics, "диагностики check и build одинаковы");
    assert.equal(built.manifest, undefined, "сборка завершилась ошибкой");
    assert.equal(existsSync(out), false, "при ошибке сборки ничего не записывается");
  } finally {
    compose.capabilities.Box = original;
  }
});
