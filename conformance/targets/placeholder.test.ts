import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { analyze } from "../../core/parse/index.ts";
import { checkTarget, collectUsage, type TargetInput } from "../../core/target/index.ts";
import { compose } from "../../targets/compose/index.ts";
import { dom } from "../../targets/web/index.ts";

const fixture = join(import.meta.dirname, "../../fixtures/basic");

function setup(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-ph-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  cpSync(fixture, root, { recursive: true });
  for (const file of readdirSync(join(root, "src/screens"))) {
    rmSync(join(root, "src/screens", file), { recursive: true });
  }
  for (const [rel, content] of Object.entries(files)) {
    writeFileSync(join(root, "src/screens", rel), content);
  }
  const configPath = join(root, "kiln.config.json");
  const result = analyze(configPath);
  const input: TargetInput = {
    ir: result.ir, css: result.css, cssSources: result.cssSources, views: result.ui ?? [],
    logic: result.logic, logicSources: result.logicSources, translations: result.translations,
    routes: result.routes, contractsPackage: "kiln.generated.contracts", cssChecks: result.cssChecks,
    sources: result.sources,
  };
  return { result, input };
}

test("::placeholder supports color, opacity, var(), currentColor, :focus, and @media on <input>", context => {
  const { result, input } = setup(context, {
    "Search.module.css": [
      ":root { --muted: #8888aa; }",
      ".search { color: #ffffff; }",
      ".search::placeholder { color: var(--muted); }",
      ".search:focus::placeholder { color: currentColor; opacity: 0.6; }",
      "@media (min-width: 800px) { .search::placeholder { color: #aabbcc; } }",
      "",
    ].join("\n"),
    "Search.tsx": [
      'import { createSignal } from "@plasma-media/kiln";',
      'import styles from "./Search.module.css";',
      "export function Search(props: { hint: string }) {",
      '  const [q, setQ] = createSignal("");',
      "  return <input class={styles.search} value={q()} placeholder={props.hint} onInput={setQ} />;",
      "}",
      "",
    ].join("\n"),
  });
  const errors = [
    ...result.diagnostics.filter(d => d.level === "error"),
    ...checkTarget(compose, input),
    ...checkTarget(dom, input),
  ];
  assert.deepEqual(errors, []);

  const usage = collectUsage(input);
  assert.ok(usage.capabilities.has("placeholder" as never), "usage records placeholder");

  const composeOut = compose.emit(input);
  const kt = String([...composeOut.entries()].find(([k]) => k.endsWith("Screen_Search.kt"))?.[1] ?? "");
  assert.match(kt, /placeholderColor\s*=/);
  assert.match(kt, /placeholderOpacity\s*=/);

  const domOut = dom.emit(input);
  const css = String(domOut.get("styles.css") ?? "");
  assert.match(css, /::placeholder\s*\{/);
  // Without explicit opacity, emits opacity: 1 for Firefox parity
  assert.match(css, /opacity:\s*1;/);
});

test("::placeholder rejects unsupported properties and non-<input> elements", context => {
  const badProp = setup(context, {
    "A.module.css": ".search::placeholder { font-size: 12px; }\n",
    "A.tsx": 'import s from "./A.module.css"; export function A() { return <input class={s.search} value="" />; }\n',
  });
  assert.ok(badProp.result.diagnostics.some(d => d.code === "KCSS0001"), `expected KCSS0001, got ${JSON.stringify(badProp.result.diagnostics)}`);

  const badElem = setup(context, {
    "B.module.css": ".box::placeholder { color: #999999; }\n",
    "B.tsx": 'import s from "./B.module.css"; export function B() { return <div class={s.box} />; }\n',
  });
  const badElemErrors = [
    ...badElem.result.diagnostics.filter(d => d.level === "error"),
    ...checkTarget(compose, badElem.input),
    ...checkTarget(dom, badElem.input),
  ];
  assert.ok(badElemErrors.some(d => d.code === "KCSS0004"), `expected KCSS0004, got ${JSON.stringify(badElemErrors)}`);
});
