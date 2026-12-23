import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const fixture = fileURLToPath(new URL("../../fixtures/basic/", import.meta.url));

/**
 * Запреты KCSS0014–KCSS0018 верны только для Compose: один и тот же проект
 * падает (или предупреждает) для `compose` и собирается без этих кодов для `dom`.
 */
function prepare(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "kiln-compose-checks-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  delete process.env.KILN_FLEX_CONTAINER;
  return {
    config: join(root, "kiln.config.json"),
    source: join(root, "src/screens/Home.tsx"),
    css: join(root, "src/screens/Home.module.css"),
    out: (target: string) => join(root, `out-${target}`),
  };
}

function screen(body: string, withProps = false) {
  return [
    `import { Box, Text } from "@plasma-media/kiln";`,
    `import styles from "./Home.module.css";`,
    withProps ? "export function Home(props: { label: string }) {" : "export function Home() {",
    `  return ${body};`,
    "}",
    "",
  ].join("\n");
}

function buildBoth(context: TestContext, css: string, body: string, withProps = false) {
  const p = prepare(context);
  writeFileSync(p.css, css);
  writeFileSync(p.source, screen(body, withProps));
  const compose = build({ config: p.config, target: "compose", out: p.out("compose") });
  const dom = build({ config: p.config, target: "dom", out: p.out("dom") });
  return { compose, dom };
}

test("KCSS0014: один проект с двумя растущими детьми падает для compose и собирается для dom", context => {
  const { compose, dom } = buildBoth(context, [
    ".row { width: 240px; }",
    ".a { flex-grow: 1; flex-basis: 40px; max-width: 60px; }",
    ".b { flex-grow: 1; flex-basis: 40px; }",
  ].join("\n"), "<Box class={styles.row}><Box class={styles.a} /><Box class={styles.b} /></Box>");
  const bad = compose.diagnostics.filter(d => d.code === "KCSS0014");
  assert.equal(bad.length, 1);
  assert.equal(bad[0].level, "error");
  assert.equal(compose.manifest, undefined);
  assert.equal(dom.diagnostics.filter(d => d.code === "KCSS0014").length, 0);
  assert.ok(dom.manifest, "dom собирается");
});

test("KCSS0014: одиночный flex:1 с max-width проходит для compose", context => {
  const { compose, dom } = buildBoth(context, [
    ".row { width: 240px; }",
    ".singleGrow { flex: 1; max-width: 180px; }",
    ".fixed { width: 60px; flex-shrink: 0; }",
  ].join("\n"), "<Box class={styles.row}><Box class={styles.singleGrow} /><Box class={styles.fixed} /></Box>");
  assert.equal(compose.diagnostics.filter(d => d.code === "KCSS0014").length, 0);
  assert.equal(dom.diagnostics.filter(d => d.code === "KCSS0014").length, 0);
});

test("KCSS0015: overflow:hidden на сжимаемом ребёнке — предупреждение для compose, тихо для dom", context => {
  const { compose, dom } = buildBoth(context, [
    ".row { width: 240px; }",
    ".chip { overflow: hidden; }",
    ".flexTitle { flex: 1; overflow: hidden; }",
    ".badge { width: 64px; flex-shrink: 0; }",
  ].join("\n"), "<Box class={styles.row}><Text class={styles.chip}>{props.label}</Text><Box class={styles.badge} /></Box>", true);
  const warn = compose.diagnostics.filter(d => d.code === "KCSS0015");
  assert.equal(warn.length, 1);
  assert.equal(warn[0].level, "warning");
  assert.equal(dom.diagnostics.filter(d => d.code === "KCSS0015").length, 0);
});

test("KCSS0016: вложенный контейнер под baseline — ошибка для compose, тихо для dom", context => {
  const { compose, dom } = buildBoth(context, [
    ".row { width: 240px; align-items: baseline; }",
    ".group { width: 80px; height: 40px; }",
    ".inner { width: 30px; height: 12px; }",
  ].join("\n"), "<Box class={styles.row}><Box class={styles.group}><Box class={styles.inner} /></Box></Box>");
  const bad = compose.diagnostics.filter(d => d.code === "KCSS0016");
  assert.equal(bad.length, 1);
  assert.equal(bad[0].level, "error");
  assert.equal(dom.diagnostics.filter(d => d.code === "KCSS0016").length, 0);
});

test("KCSS0017: отрицательный z-index за фоном родителя — ошибка для compose, тихо для dom", context => {
  const { compose, dom } = buildBoth(context, [
    ".root { position: relative; width: 200px; height: 100px; background-color: #14141d; }",
    ".under { position: absolute; left: 0; top: 0; width: 40px; height: 40px; z-index: -1; }",
  ].join("\n"), "<Box class={styles.root}><Box class={styles.under} /></Box>");
  const bad = compose.diagnostics.filter(d => d.code === "KCSS0017");
  assert.equal(bad.length, 1);
  assert.equal(bad[0].level, "error");
  assert.equal(dom.diagnostics.filter(d => d.code === "KCSS0017").length, 0);
});

test("KCSS0018: переход между несравнимыми списками transform — ошибка для compose, тихо для dom", context => {
  const p = prepare(context);
  const check = (css: string) => {
    writeFileSync(p.css, `${css}\n`);
    // `s.on` ссылаем только когда класс есть в css — иначе KCSS0013 оборвёт сборку.
    const binding = /\.on\s*\{/.test(css) ? `class={[s.box, { [s.on]: on() }]}` : "class={s.box}";
    writeFileSync(p.source, [
      'import { Box, createSignal } from "@plasma-media/kiln";',
      'import s from "./Home.module.css";',
      "export function Home() {",
      "  const [on] = createSignal(false);",
      `  return <Box ${binding} />;`,
      "}",
      "",
    ].join("\n"));
    return build({ config: p.config, target: "compose", out: p.out("compose") }).diagnostics.filter(d => d.code === "KCSS0018");
  };
  const moving = ".box { width: 40px; height: 40px; transition: transform 1s }";
  const pair = (from: string, to: string) => `${moving} .box { transform: ${from} } .on { transform: ${to} }`;

  const bad = check(pair("rotate(90deg)", "translate(40px, 0)"));
  assert.equal(bad.length, 1);
  assert.equal(bad[0].level, "error");
  assert.match(bad[0].message, /rotate\(90deg\).*translate\(40px, 0\)/);
  assert.equal(check(pair("translateX(1px) scale(1)", "scale(1) translateY(1px)")).length, 1, "order");
  assert.equal(check(pair("rotate(10deg) scale(1)", "scale(2)")).length, 1, "a tail is not a start");
  assert.equal(check(`.box { width: 40px; transform: rotate(10deg); transition: transform 0s 1s } .on { transform: scale(2) }`).length, 1,
    "a delay alone");
  assert.equal(check(`${moving} .box { transform: rotate(9deg) } .box:focus { transform: scale(2) }`).length, 1, "state");
  assert.equal(check(`${moving} .box { transform: rotate(9deg) } @starting-style { .box { transform: scale(2) } }`).length, 1,
    "@starting-style");
  assert.equal(check(`${moving} .box { transform: rotate(9deg) } .box:leaving { transform: scale(2) }`).length, 1, ":leaving");
  assert.equal(check(`${moving} @media (max-width: 599px) { .box { transform: rotate(9deg) } }
      @media (min-width: 600px) { .box { transform: scale(2) } }`).length, 1, "a resize starts a transition too");

  assert.deepEqual(check(pair("scale(1)", "scale(1.1)")), []);
  assert.deepEqual(check(pair("none", "rotate(90deg)")), []);
  assert.deepEqual(check(pair("translate(1px, 0)", "translateX(2px) rotate(3deg)")), [], "a shorter start");
  assert.deepEqual(check(`.box { width: 40px; transform: rotate(90deg) } .on { transform: translate(40px, 0) }`), [],
    "no transition");
  assert.deepEqual(check(`.box { width: 40px; transform: rotate(90deg); transition: opacity 1s }
      .on { transform: translate(40px, 0) }`), [], "another property");
  assert.deepEqual(check(`${moving} .box:disabled { transform: rotate(9deg) } .on { transform: scale(2) }`), [],
    "the element is never disabled");
  assert.deepEqual(check(`${moving} .box { transform: rotate(9deg) } .on { display: none; transform: scale(2) }`), [],
    "a hidden element does not move");

  // Тот же проект для dom: код не выдаётся.
  const dom = build({ config: p.config, target: "dom", out: p.out("dom") });
  assert.equal(dom.diagnostics.filter(d => d.code === "KCSS0018").length, 0);
});