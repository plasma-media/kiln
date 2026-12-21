import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setClock, resetClock, isKilnAbortError } from "@plasma-media/kiln-runtime-web";
import {
  analyzeLogicSources,
  emitJsModule,
  emitKotlinModule,
  lookupKotlinLocation,
  resolveKotlinStackTrace,
  type KotlinSourceMap,
} from "../src/index.ts";
import { POSITIVE_FIXTURES } from "./fixtures-positive.ts";
import { NEGATIVE_FIXTURES } from "./fixtures-negative.ts";
import {
  generateDifferentialArtifacts,
  STACK_PROBE_THROW_COL,
  STACK_PROBE_THROW_LINE,
} from "./generate-diff.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");

describe("logic compiler negative profile fixtures (60)", () => {
  it("rejects every forbidden construct with expected diagnostic code and UTF-16 position", () => {
    assert.ok(NEGATIVE_FIXTURES.length >= 55);
    for (const fx of NEGATIVE_FIXTURES) {
      const files: Record<string, string> = { ...(fx.extraFiles ?? {}), [`${fx.id}.ts`]: fx.source };
      const res = analyzeLogicSources(files);
      const match = res.diagnostics.find(
        d => d.code === fx.code && d.line === fx.line && d.column === fx.column,
      );
      assert.ok(
        match,
        `Negative fixture ${fx.id}: expected ${fx.code} at ${fx.line}:${fx.column}, got ${JSON.stringify(res.diagnostics)}`,
      );
    }
  });
});

describe("logic compiler differential suite (129 positive fixtures)", () => {
  it("executes all 129 fixtures in Node and matches expected outputs", async () => {
    assert.ok(POSITIVE_FIXTURES.length >= 125);
    const workDir = mkdtempSync(join(tmpdir(), "kiln-diff-node-"));
    try {
      const jsOut = join(workDir, "js");
      const ktOut = join(workDir, "kt");
      const { ktMaps } = generateDifferentialArtifacts({ jsOut, ktOut });

      setClock({ now: () => 1700000000000, monotonicNow: () => 1234.5 });
      const nodeResults: Record<string, string> = {};
      try {
        for (const fx of POSITIVE_FIXTURES) {
          const modUrl = pathToFileURL(join(jsOut, `${fx.id}.mjs`)).href;
          const mod = (await import(modUrl)) as { run: () => string | Promise<string> };
          let actual: string;
          try {
            actual = await mod.run();
          } catch (err) {
            if (isKilnAbortError(err)) {
              actual = "__CANCELLED__";
            } else {
              throw err;
            }
          }
          nodeResults[fx.id] = actual;
          assert.equal(actual, fx.expected, `Node fixture ${fx.id} mismatch`);
        }
      } finally {
        resetClock();
      }

      // Verify JS Source Map v3 on stack_probe.mjs.map
      const jsMap = JSON.parse(readFileSync(join(jsOut, "stack_probe.mjs.map"), "utf8")) as {
        version: number;
        file: string;
        sources: string[];
        mappings: string;
      };
      assert.equal(jsMap.version, 3);
      assert.equal(jsMap.file, "stack_probe.mjs");
      assert.deepEqual(jsMap.sources, ["stack_probe.ts"]);
      assert.ok(jsMap.mappings.length > 0);

      // Verify Kotlin sidecar source map points to exact TS throw line/col
      const probeKtMap = JSON.parse(ktMaps["Stack_probeLogic.kt"]) as KotlinSourceMap;
      const throwMapping = probeKtMap.mappings.find(
        m => m.sourceLine === STACK_PROBE_THROW_LINE && m.sourceColumn === STACK_PROBE_THROW_COL,
      );
      assert.ok(throwMapping, `Expected Kotlin source map entry for stack_probe.ts:${STACK_PROBE_THROW_LINE}:${STACK_PROBE_THROW_COL}`);
      const lookedUp = lookupKotlinLocation(probeKtMap, throwMapping.kotlinLine);
      assert.deepEqual(lookedUp, {
        file: "stack_probe.ts",
        line: STACK_PROBE_THROW_LINE,
        column: STACK_PROBE_THROW_COL,
      });

      // When KILN_DIFF_JVM=1, run JVM Gradle test and compare Node vs JVM byte-for-byte + real JVM stack trace
      if (process.env.KILN_DIFF_JVM === "1") {
        const diffOut = join(workDir, "jvm-out");
        const gradle = spawnSync(
          "./gradlew",
          [
            "-p",
            "packages/runtime-logic",
            "test",
            "--tests",
            "app.kiln.logic.LogicDifferentialTest",
            `-Dkiln.logic.diff.out=${diffOut}`,
            "--rerun-tasks",
            "--no-daemon",
          ],
          { cwd: repoRoot, encoding: "utf8" },
        );
        assert.equal(
          gradle.status,
          0,
          `Gradle JVM differential test failed:\n${gradle.stdout}\n${gradle.stderr}`,
        );
        const jvmResults = JSON.parse(readFileSync(join(diffOut, "jvm-results.json"), "utf8")) as Record<string, string>;
        for (const fx of POSITIVE_FIXTURES) {
          assert.equal(
            jvmResults[fx.id],
            nodeResults[fx.id],
            `Node vs JVM mismatch on ${fx.id}: node=${JSON.stringify(nodeResults[fx.id])}, jvm=${JSON.stringify(jvmResults[fx.id])}`,
          );
        }

        // Verify real JVM exception stack trace maps back to stack_probe.ts:3:5
        const rawStack = readFileSync(join(diffOut, "jvm-stacktrace.txt"), "utf8");
        const mapByFile = new Map<string, KotlinSourceMap>([["Stack_probeLogic.kt", probeKtMap]]);
        const resolvedStack = resolveKotlinStackTrace(rawStack, mapByFile);
        assert.ok(
          resolvedStack.includes(`-> stack_probe.ts:${STACK_PROBE_THROW_LINE}:${STACK_PROBE_THROW_COL})`),
          `Expected resolved stack trace to point to stack_probe.ts:${STACK_PROBE_THROW_LINE}:${STACK_PROBE_THROW_COL}, got:\n${resolvedStack}`,
        );
      }
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });
});

describe("logic compiler golden outputs", () => {
  it("matches golden Kotlin and JS output deterministically", () => {
    const sample = `import { int, intAdd, jsonDecode, type Int } from "@kiln/logic";

export type Shape =
  | { kind: "circle"; r: number }
  | { kind: "rect"; w: number; h: number };

export type PageMeta = { page: Int; title: string };

export function area(s: Shape): number {
  switch (s.kind) {
    case "circle":
      return 3.14 * s.r * s.r;
    case "rect":
      return s.w * s.h;
  }
}

export function nextPage(p: Int, step: Int = int(1)): Int {
  return intAdd(p, step);
}

export function pageDelta(a: Int, b: Int): number {
  return a + b;
}

export function parseTitle(raw: string): string {
  const res = jsonDecode<PageMeta>(raw);
  if (res.ok) {
    const { title } = res.value;
    return title;
  }
  return res.error;
}
`;
    const res = analyzeLogicSources({ "golden.ts": sample });
    assert.deepEqual(res.tsDiagnostics, []);
    assert.deepEqual(res.diagnostics, []);
    const mod = res.ir.modules[0];
    const kt = emitKotlinModule(mod);
    const js = emitJsModule(mod);

    const goldenKt = readFileSync(join(here, "golden/GoldenLogic.kt"), "utf8");
    const goldenJs = readFileSync(join(here, "golden/golden.mjs"), "utf8");
    assert.equal(kt.code, goldenKt);
    assert.equal(js.code, goldenJs);
  });
});
