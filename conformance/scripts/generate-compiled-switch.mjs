// Compiles the screens of switch-screens.mjs with the real Kiln CLI for CompiledSwitchTest.
import { cpSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "@plasma-media/kiln/cli";
import { cases, choiceNames, screens, writeSwitchScreens, wrappers } from "./switch-screens.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = resolve(process.argv[2] ?? join(repoRoot, "targets/compose/runtime/ui/build/generated/compiled-switch-tests"));
const work = join(outDir, "project");
rmSync(outDir, { recursive: true, force: true });
writeSwitchScreens(work);
const result = build({ config: join(work, "kiln.config.json"), target: "compose", out: join(work, "out") });
if (result.diagnostics.some(diagnostic => diagnostic.level === "error")) {
  console.error(JSON.stringify(result.diagnostics, null, 2));
  process.exit(1);
}
cpSync(join(work, "out/compose"), join(outDir, "compose"), { recursive: true });
rmSync(work, { recursive: true });
// The names of the other test projects are kept apart, and every case is the container it claims to be.
const { readdirSync, readFileSync } = await import("node:fs");
for (const file of readdirSync(join(outDir, "compose"), { recursive: true })) {
  if (!file.endsWith(".kt")) continue;
  const path = join(outDir, "compose", file);
  const source = readFileSync(path, "utf8");
  const one = cases.find(each => file.endsWith(`Screen_${each.name}.kt`));
  if (one && !wrappers[one.wrapper].call.test(source)) throw new Error(`${one.name} is not a ${one.wrapper}`);
  writeFileSync(path, source.replaceAll("kiln.generated.", "kiln.generated.switching."));
}

const call = name => `kiln.generated.switching.m_screens.m_${name}_2e_tsx.Screen_${name}`;
writeFileSync(join(outDir, "CompiledSwitchScreens.kt"), [
  "package app.kiln.runtime",
  "",
  "import androidx.compose.runtime.Composable",
  "",
  "internal class SwitchCase(val name: String, val conditions: Int,",
  "    val screen: @Composable (a: Boolean, b: Boolean, c: Boolean, made: () -> Unit, gone: () -> Unit) -> Unit)",
  "",
  "internal val compiledSwitchCases: List<SwitchCase> = listOf(",
  ...cases.map(each => `    SwitchCase("${each.name}", ${each.conditions}) { a, b, c, made, gone -> ${call(each.name)}(a, b, c, made, gone) },`),
  ")",
  "",
  "internal class ChoiceCase(val name: String,",
  "    val screen: @Composable (a: Boolean, b: Boolean, c: Boolean, chosen: (String) -> Unit, made: () -> Unit, gone: () -> Unit) -> Unit)",
  "",
  "internal val compiledChoiceCases: List<ChoiceCase> = listOf(",
  ...choiceNames.map(name => `    ChoiceCase("${name}") { a, b, c, chosen, made, gone -> ${call(`Choice${name}`)}(items = mutableListOf("i"), one = "1", two = "2", three = "3", maybe = if (c) "1" else null,\n` +
    `        f = { chosen("f") }, g = { chosen("g") }, h = { chosen("h") }, chosen = { chosen(it) }, a = a, b = b, c = c, made = made, gone = gone) },`),
  ")",
  "",
  ...["FieldHome", "PressHome"].flatMap(name => [
    `@Composable internal fun Switch${name}(theme: String, focus: () -> Unit, blur: () -> Unit) =`,
    `    ${call(name)}(theme = theme, focus = focus, blur = blur)`,
    "",
  ]),
].join("\n"));
