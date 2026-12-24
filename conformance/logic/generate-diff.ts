import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serialize } from "@plasma-media/kiln-core/ir";
import { analyzeLogicSources, declareForward } from "@plasma-media/kiln-core/logic";
import { emitJsModule } from "@plasma-media/kiln-target-web/emit/logic";
import { emitKotlinModule, emitShapes, SHAPES_PACKAGE } from "@plasma-media/kiln-target-compose/emit/logic";
import { POSITIVE_FIXTURES } from "./fixtures-positive.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../..");
const runtimeWebLogic = resolve(repoRoot, "targets/web/runtime/src/index.ts");

// The build of the browser: outside a bundler Node would take the one of the server.
const solidBrowser = resolve(repoRoot, "fixtures/web-app/node_modules/solid-js/dist/solid.js");

export const STACK_PROBE_SOURCE = `export function boom(x: number): number {
  if (x > 0) {
    throw new Error("probe-failure");
  }
  return x;
}
`;
export const STACK_PROBE_THROW_LINE = 3;
export const STACK_PROBE_THROW_COL = 5;

export function generateDifferentialArtifacts(options: { jsOut?: string; ktOut: string }): {
  fixtureCount: number;
  ktMaps: Record<string, string>;
} {
  const files: Record<string, string> = {};
  for (const fx of POSITIVE_FIXTURES) {
    if (fx.extraFiles) {
      for (const [rel, src] of Object.entries(fx.extraFiles)) {
        files[rel] = src;
      }
    }
    files[`${fx.id}.ts`] = fx.source;
  }
  files["stack_probe.ts"] = STACK_PROBE_SOURCE;

  const result = analyzeLogicSources(files);
  if (result.tsDiagnostics.length > 0) {
    throw new Error(`TS diagnostics in positive fixtures:\n${JSON.stringify(result.tsDiagnostics, null, 2)}`);
  }
  if (result.diagnostics.length > 0) {
    throw new Error(`KLOG diagnostics in positive fixtures:\n${JSON.stringify(result.diagnostics, null, 2)}`);
  }

  rmSync(options.ktOut, { recursive: true, force: true });
  mkdirSync(options.ktOut, { recursive: true });
  if (options.jsOut) {
    rmSync(options.jsOut, { recursive: true, force: true });
    mkdirSync(options.jsOut, { recursive: true });
  }

  const ktMaps: Record<string, string> = {};
  const runnerImports: string[] = [];
  const kotlin: string[] = [];
  const runnerEntries: string[] = [];

  for (const mod of result.ir.modules) {
    const id = mod.file.replace(/\.ts$/, "");
    // The same step as in the Compose build: names used above their place are declared ahead.
    const kt = emitKotlinModule(declareForward(mod, mod), { basePackage: "app.kiln.logic.diff" });
    const ktDir = join(options.ktOut, ...kt.packageName.split("."));
    mkdirSync(ktDir, { recursive: true });
    writeFileSync(join(ktDir, kt.fileName), kt.code, "utf8");
    const mapJson = serialize(kt.sourceMap);
    writeFileSync(join(ktDir, `${kt.fileName}.map.json`), mapJson, "utf8");
    ktMaps[kt.fileName] = mapJson;
    kotlin.push(kt.code);

    if (options.jsOut) {
      const js = emitJsModule(mod, {
        runtimeImport: runtimeWebLogic,
        solidImport: solidBrowser,
        sourcePath: mod.file,
        sourceContent: files[mod.file],
      });
      writeFileSync(join(options.jsOut, js.fileName), js.code + `//# sourceMappingURL=${js.fileName}.map\n`, "utf8");
      writeFileSync(join(options.jsOut, `${js.fileName}.map`), serialize(js.sourceMap), "utf8");
    }

    const fx = POSITIVE_FIXTURES.find(f => f.id === id);
    if (fx) {
      runnerImports.push(`import ${kt.packageName}.run as run_${id}`);
      runnerEntries.push(
        `        FixtureEntry(${JSON.stringify(id)}, ${JSON.stringify(fx.expected)}) { baseUrl -> ${fx.console ? "captured { " : ""}run_${id}(${fx.http ? "baseUrl" : ""})${fx.console ? " }" : ""} }`,
      );
    }
  }

  const shapes = emitShapes(result.ir.modules, kotlin);
  if (shapes) {
    const dir = join(options.ktOut, ...SHAPES_PACKAGE.split("."));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "Shapes.kt"), shapes, "utf8");
  }

  const runnerKt = [
    "package app.kiln.logic.diff",
    "",
    "import app.kiln.logic.*",
    "import kotlinx.coroutines.CancellationException",
    "import kotlinx.coroutines.runBlocking",
    ...runnerImports,
    "import app.kiln.logic.diff.m_stack_probe.boom as stackProbeBoom",
    "",
    "data class FixtureEntry(val id: String, val expected: String, val fn: suspend (String) -> String)",
    "",
    "private suspend fun captured(run: suspend () -> String): String {",
    "    val out = java.io.ByteArrayOutputStream()",
    "    val err = java.io.ByteArrayOutputStream()",
    "    val oldOut = System.out",
    "    val oldErr = System.err",
    '    System.setOut(java.io.PrintStream(out, true, "UTF-8"))',
    '    System.setErr(java.io.PrintStream(err, true, "UTF-8"))',
    "    val result = try { run() } finally {",
    "        System.setOut(oldOut)",
    "        System.setErr(oldErr)",
    "    }",
    '    return result + "|out:" + out.toString("UTF-8") + "|err:" + err.toString("UTF-8")',
    "}",
    "",
    "object LogicDiffRunner {",
    "    val fixtures: List<FixtureEntry> = listOf(",
    runnerEntries.join(",\n"),
    "    )",
    "",
    "    fun runAll(baseUrl: String): Map<String, String> {",
    "        kilnSetClock(object : KilnClock {",
    "            override fun now(): Double = 1700000000000.0",
    "            override fun monotonicNow(): Double = 1234.5",
    "        })",
    "        return try {",
    "            val out = LinkedHashMap<String, String>()",
    "            for (entry in fixtures) {",
    "                val actual = try {",
    "                    runBlocking {",
    "                        kilnSetTimerDispatcher(coroutineContext[kotlin.coroutines.ContinuationInterceptor] as? kotlinx.coroutines.CoroutineDispatcher ?: kotlinx.coroutines.Dispatchers.Default)",
    "                        kilnWithOwnerScope { entry.fn(baseUrl) }",
    "                    }",
    "                } catch (_: CancellationException) {",
    '                    "__CANCELLED__"',
    "                } finally {",
    "                    kilnResetTimerDispatcher()",
    "                }",
    "                out[entry.id] = actual",
    "            }",
    "            out",
    "        } finally {",
    "            kilnResetClock()",
    "        }",
    "    }",
    "",
    "    fun captureStackProbeTrace(): String {",
    "        return try {",
    "            stackProbeBoom(1.0)",
    '            ""',
    "        } catch (t: Throwable) {",
    "            t.stackTraceToString()",
    "        }",
    "    }",
    "}",
    "",
  ].join("\n");

  const runnerDir = join(options.ktOut, "app", "kiln", "logic", "diff");
  mkdirSync(runnerDir, { recursive: true });
  writeFileSync(join(runnerDir, "LogicDiffRunner.kt"), runnerKt, "utf8");

  return { fixtureCount: POSITIVE_FIXTURES.length, ktMaps };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let ktOut = resolve(repoRoot, "targets/compose/runtime/logic/build/generated/logic-diff");
  let jsOut: string | undefined;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--kt-out" && args[i + 1]) ktOut = resolve(args[++i]);
    else if (args[i] === "--js-out" && args[i + 1]) jsOut = resolve(args[++i]);
  }
  const { fixtureCount } = generateDifferentialArtifacts({ ktOut, jsOut });
  console.log(`Generated ${fixtureCount} differential logic fixtures -> ${ktOut}`);
}
