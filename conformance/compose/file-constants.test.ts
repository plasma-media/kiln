import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { writeKiln34Project } from "../scripts/kiln34-project.mjs";
import { isKilnConstant } from "../../targets/compose/emit/constant.ts";
import { build } from "../../cli/src/index.ts";

test("KILN-46: only what is built of constants may be a constant of the file", () => {
  for (const kt of [
    "Modifier.width((400.0).dp).background(Color(0xFF00FF00), RoundedCornerShape(8.dp))",
    "TextStyle(fontSize = 16.sp, fontWeight = FontWeight(400), platformStyle = KilnDefaultPlatformTextStyle)",
    'KilnSvgIcon(0f, 0f, 1.0E-5f, 10f, listOf(KilnSvgShape.PathData("M0 0 u_size()", KilnSvgPaint())))',
    "PaddingValues(start = (0.0)?.dp ?: Dp.Unspecified, top = kotlin.math.max(1.0, 2.0).dp)",
  ]) assert.ok(isKilnConstant(kt), kt);
  for (const kt of [
    "Modifier.width((u_size()).dp)", "KilnFlexItem(dynamicWidth = { (u_twice()).toDouble() })",
    "Modifier.width(u_BASE.dp)", "Modifier.width(__kiln_pageW.dp)", "Modifier.width(maxWidth)",
    "Modifier.alpha(animated.value)", "KilnFlexStyle(rowGap = (props).toDouble())", "Modifier.then(modifier)",
    "Modifier.graphicsLayer { translationX = size.width }", "Modifier.weight(1f)", "Modifier.align(Alignment.Center)",
    "LocalKilnTextStyle.current.color", "Modifier.background(kilnColor(KilnAppThemes, 1))", 'Modifier.testTag("a$id")',
  ]) assert.ok(!isKilnConstant(kt), kt);
});

test("KILN-46: a value of the component stays in the component", context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-46-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeKiln34Project(root);
  const before = process.env.KILN_FLEX_CONTAINER;
  context.after(() => {
    if (before === undefined) delete process.env.KILN_FLEX_CONTAINER; else process.env.KILN_FLEX_CONTAINER = before;
  });
  for (const flex of ["flexbox", "kiln", "kiln-margins"]) {
    process.env.KILN_FLEX_CONTAINER = flex;
    const out = join(root, flex);
    // `Focusing` has a button for clicks outside its group, which the build warns about.
    assert.deepEqual(build({ config: join(root, "kiln.config.json"), target: "compose", out }).diagnostics
      .map(d => `${d.level} ${d.code} ${d.file}:${d.line}`), ["warning KFOC0005 Focusing.tsx:18"]);
    const files = readdirSync(out, { recursive: true, encoding: "utf8" }).filter(file => /Screen_\w+\.kt$/.test(file));
    const constants = files.flatMap(file => readFileSync(join(out, file), "utf8").split("\n"))
      .filter(line => /^private val __kilnK_(mod|item|text|svg|flexStyle|scrollPad|pad)_/.test(line));
    assert.ok(constants.length > 100, `${constants.length} constants: what is constant stays hoisted`);
    for (const line of constants) assert.ok(isKilnConstant(line.slice(line.indexOf("=") + 2)), line);
    const sized = readFileSync(join(out, files.find(file => file.endsWith("Screen_Sized.kt"))!), "utf8");
    assert.match(sized, /\(u_size\(\)\)\.toDouble\(\)/);
  }
});

test("KILN-46: `hoist` is the only writer of a constant of the file, and it asks the rule", () => {
  const source = readFileSync(resolve(import.meta.dirname, "../../targets/compose/emit/ui.ts"), "utf8");
  assert.equal([...source.matchAll(/hoistedDecls\.push\(/g)].length, 1);
  assert.match(source, /const hoist = [^\n]*\n[^\n]*\n\s*if \(!isKilnConstant\(expr\)\) return expr;/);
  assert.equal([...source.matchAll(/`private val /g)].length, 1);
});

/** Names which a line of Kotlin declares inside a file: locals, parameters of functions and of lambdas. */
function declared(line: string): string[] {
  if (line.startsWith("private val ")) return [];
  const found = [...line.matchAll(/\b(?:val|var)\s+(\w+)/g)].map(match => match[1]);
  for (const [, names] of line.matchAll(/\{\s*((?:\w+(?:\s*:\s*[\w.?<>]+)?\s*,\s*)*\w+(?:\s*:\s*[\w.?<>]+)?)\s*->/g)) {
    found.push(...names.split(",").map(name => name.trim().split(/\s*:/)[0]));
  }
  if (/\bfun\b/.test(line)) found.push(...[...line.matchAll(/[(,]\s*(\w+)\s*:/g)].map(match => match[1]));
  return found;
}

test("KILN-51: no name declared in a file is a constant of that file", context => {
  const root = mkdtempSync(join(tmpdir(), "kiln-51-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeKiln34Project(join(root, "kiln34"));
  const repo = resolve(import.meta.dirname, "../..");
  const configs = [join(root, "kiln34/kiln.config.json"), ...[
    "fixtures/basic/kiln.config.json", "fixtures/basic/scenario.kiln.config.json", "fixtures/basic/ui.kiln.config.json",
    "fixtures/contracts/kiln.config.json", "bench/ui-proto/kiln-home/kiln.config.json",
    "bench/ui-proto/kiln-plasma/kiln.config.json", "bench/kiln-flex/kiln.config.json",
  ].map(path => join(repo, path))];
  const before = process.env.KILN_FLEX_CONTAINER;
  context.after(() => {
    if (before === undefined) delete process.env.KILN_FLEX_CONTAINER; else process.env.KILN_FLEX_CONTAINER = before;
  });
  let checked = 0, themedSvg = false;
  for (const [index, config] of configs.entries()) for (const flex of ["flexbox", "kiln", "kiln-margins"]) {
    process.env.KILN_FLEX_CONTAINER = flex;
    const out = join(root, `${index}-${flex}`);
    build({ config, target: "compose", out });
    for (const file of readdirSync(out, { recursive: true, encoding: "utf8" }).filter(file => file.endsWith(".kt"))) {
      const lines = readFileSync(join(out, file), "utf8").split("\n");
      const constants = new Set(lines.flatMap(line => /^private val (__kiln\w+)/.exec(line)?.[1] ?? []));
      checked += constants.size;
      const locals = lines.flatMap(declared);
      assert.deepEqual(locals.filter(name => constants.has(name)), [], `${config} ${flex} ${file}`);
      // The namespace of the constants is theirs alone, so no other counter can meet them.
      assert.deepEqual(locals.filter(name => name.startsWith("__kilnK_")), [], `${config} ${flex} ${file}`);
      // What `hoist` writes is in its own namespace; a constant of the program keeps the analyzer's name.
      for (const name of constants) assert.doesNotMatch(name, /^__kiln_(mod|item|text|svg|flexStyle|scrollPad|pad)_/);
      if (file.endsWith("Screen_ThemeMark.kt")) themedSvg = constants.size > 0 && lines.some(line => line.includes("KilnSvg("));
    }
  }
  assert.ok(checked > 500, `${checked} constants checked`);
  assert.ok(themedSvg, "the themed <svg> with a hoisted drawing is among the files");
});
