import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { stripTypeScriptTypes } from "node:module";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { SourceMap } from "node:module";
import { createServer } from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { format } from "node:util";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setClock, resetClock, isKilnAbortError, registerKilnCommand } from "@plasma-media/kiln-runtime-web";
import { analyzeLogicSources } from "@plasma-media/kiln-core/logic";
import {
  lookupKotlinLocation,
  resolveKotlinStackTrace,
  type KotlinSourceMap,
} from "@plasma-media/kiln-target-compose/emit/source-map";
import { emitJsModule } from "@plasma-media/kiln-target-web/emit/logic";
import { emitKotlinModule } from "@plasma-media/kiln-target-compose/emit/logic";
import { ktIdent } from "@plasma-media/kiln-target-compose/emit/logic";
import { POSITIVE_FIXTURES } from "./fixtures-positive.ts";
import { NEGATIVE_FIXTURES } from "./fixtures-negative.ts";
import {
  generateDifferentialArtifacts,
  STACK_PROBE_THROW_COL,
  STACK_PROBE_THROW_LINE,
} from "./generate-diff.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../..");

describe("logic compiler negative profile fixtures", () => {
  it("rejects every forbidden construct with expected diagnostic code and UTF-16 position", () => {
    assert.ok(NEGATIVE_FIXTURES.length >= 65);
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
      if (fx.only) assert.equal(res.diagnostics.length, 1, `Negative fixture ${fx.id}: ${JSON.stringify(res.diagnostics)}`);
    }
  });
});

const solidBrowser = resolve(import.meta.dirname, "../../fixtures/web-app/node_modules/solid-js/dist/solid.js");
const runtimeLogic = resolve(import.meta.dirname, "../../targets/web/runtime/src/logic.ts");

describe("logic compiler differential suite", () => {
  it("executes all fixtures in Node and matches expected outputs", async () => {
    assert.ok(POSITIVE_FIXTURES.length >= 149);
    const workDir = mkdtempSync(join(tmpdir(), "kiln-diff-node-"));
    try {
      const jsOut = join(workDir, "js");
      const ktOut = join(workDir, "kt");
      const { ktMaps } = generateDifferentialArtifacts({ jsOut, ktOut });

      setClock({ now: () => 1700000000000, monotonicNow: () => 1234.5 });
      const nodeResults: Record<string, string> = {};
      const server = createServer(async (request, response) => {
        if (request.url === "/catalog") {
          const body: Buffer[] = [];
          for await (const chunk of request) body.push(chunk);
          response.setHeader("X-Row", "trending");
          response.setHeader("Set-Cookie", "session=fixture-hidden");
          response.setHeader("Set-Cookie2", "legacy=fixture-hidden");
          response.end(JSON.stringify({
            title: "catalog", received: request.headers["x-fixture"] + ":" + Buffer.concat(body).toString(),
          }));
        } else if (request.url === "/row") {
          response.end("catalog data");
        } else {
          response.statusCode = 404;
          response.end("missing");
        }
      });
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      assert.ok(address && typeof address === "object");
      const baseUrl = `http://127.0.0.1:${address.port}`;
      const unregister = registerKilnCommand("catalog.rows", async args => {
        const row = (args as { row: string }).row;
        switch (row) {
          case "disabled": return { tag: "error", error: { code: "disabled" } };
          case "invalid": return { tag: "ok", value: false };
          case "failure": throw new Error("fixture handler failure");
          default: return { tag: "ok", value: { title: "Trending" } };
        }
      });
      try {
        for (const fx of POSITIVE_FIXTURES) {
          const modUrl = pathToFileURL(join(jsOut, `${fx.id}.mjs`)).href;
          const mod = (await import(modUrl)) as { run: (base?: string) => string | Promise<string> };
          let actual: string;
          const printed = { out: "", err: "" };
          const { log, error } = console;
          if (fx.console) {
            console.log = (...args: unknown[]) => { printed.out += format(...args) + "\n"; };
            console.error = (...args: unknown[]) => { printed.err += format(...args) + "\n"; };
          }
          try {
            actual = await mod.run(fx.http ? baseUrl : undefined);
          } catch (err) {
            if (isKilnAbortError(err)) {
              actual = "__CANCELLED__";
            } else {
              throw err;
            }
          } finally {
            Object.assign(console, { log, error });
          }
          if (fx.console) actual += `|out:${printed.out}|err:${printed.err}`;
          nodeResults[fx.id] = actual;
          assert.equal(actual, fx.expected, `Node fixture ${fx.id} mismatch`);
          // Order of names and targets of `break`: the source itself, as JavaScript runs it, says the same.
          // `jsonDecode` exists only as a part of the compiled code.
          if (/^(35_(order|switch)|36_(api|scope)|37)_/.test(fx.id) && fx.id !== "37_json_value") {
            // What Solid would run: its own `untrack` and `flush`, the `logFrame` of the web runtime.
            const code = stripTypeScriptTypes(fx.source).replace(/^import \{([^}]*)\} from "@plasma-media\/kiln";$/m,
              (_line, names: string) => names.split(",").map(name => {
                const module = /^\s*(logFrame|delay)\b/.test(name) ? runtimeLogic : solidBrowser;
                return `import {${name}} from ${JSON.stringify(pathToFileURL(module).href)};`;
              }).join("\n"));
            const source = await import(`data:text/javascript,${encodeURIComponent(code)}`) as { run(): string | Promise<string> };
            assert.equal(await source.run(), fx.expected, `Source fixture ${fx.id} mismatch`);
          }
        }
      } finally {
        unregister();
        server.close();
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
            "targets/compose/runtime/logic",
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
    const sample = `import { int, intAdd, jsonDecode, type Int } from "@plasma-media/kiln";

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

describe("KILN-06-fix2 targeted unit tests (F1, F6, F10)", () => {
  it("F1: ktIdent is bijective across collision-prone identifier pairs and keywords", () => {
    const alphabet = ["_", "d", "$", "0", "1"];
    const seen = new Map<string, string>();
    const gen = (prefix: string, maxLen: number) => {
      if (prefix.length > 0 && !/^[0-9]/.test(prefix)) {
        const mapped = ktIdent(prefix);
        assert.ok(!mapped.includes("$"), `ktIdent(${JSON.stringify(prefix)}) must not contain $: ${mapped}`);
        const prev = seen.get(mapped);
        assert.equal(prev, undefined, `Collision: ktIdent(${JSON.stringify(prefix)}) === ktIdent(${JSON.stringify(prev)}) === ${mapped}`);
        seen.set(mapped, prefix);
      }
      if (prefix.length >= maxLen) return;
      for (const ch of alphabet) gen(prefix + ch, maxLen);
    };
    gen("", 5);
    const extraPairs = [
      "$_", "__d_", "__d__", "$0", "__d0", "$1", "__d1", "$$", "__d__d", "$__d", "__d$",
      "_$", "___d", "__$", "____d", "val", "var", "in", "object", "when", "fun",
    ];
    for (const id of extraPairs) {
      const mapped = ktIdent(id);
      const prev = seen.get(mapped);
      if (prev !== undefined) assert.equal(prev, id, `Collision on ${id} vs ${prev}`);
      else seen.set(mapped, id);
    }
    assert.ok(seen.size > 2000);
  });

  it("F6: JS source map maps every inserted kilnThrowIfAborted to its own await, including multiline callbacks", () => {
    const source = `import { delay, withAbort } from "@plasma-media/kiln";
export async function run(s: AbortSignal): Promise<void> {
  await delay(1);
  await withAbort(s, async (): Promise<void> => {
    await delay(2);
  });
}`;
    const file = "map_multiline.ts";
    const analysis = analyzeLogicSources({ [file]: source });
    assert.deepEqual(analysis.tsDiagnostics, []);
    assert.deepEqual(analysis.diagnostics, []);
    const js = emitJsModule(analysis.ir.modules[0], { sourcePath: file, sourceContent: source });
    const map = new SourceMap({ ...js.sourceMap, sourceRoot: "", sourcesContent: js.sourceMap.sourcesContent ?? [] });
    const hits: Array<{ line: number; col: number }> = [];
    for (const [lineIdx, lineText] of js.code.split("\n").entries()) {
      const col = lineText.indexOf("if (__kiln_signal)");
      if (col === -1) continue;
      const entry = map.findEntry(lineIdx, col);
      assert.ok("originalLine" in entry && "originalColumn" in entry, `Missing source map entry at line ${lineIdx + 1}`);
      hits.push({ line: entry.originalLine + 1, col: entry.originalColumn + 1 });
    }
    assert.deepEqual(hits, [
      { line: 3, col: 3 },
      { line: 5, col: 5 },
      { line: 4, col: 3 },
    ]);
  });

  it("F10: KLOG0019 suggests ?? <default> for nullable defaults", () => {
    const src = `type Row = { title?: string | null };
export function f(item: Row): string | null {
  const { title = "d" } = item;
  return title;
}`;
    const res = analyzeLogicSources({ "f10.ts": src });
    assert.equal(res.diagnostics.length, 1);
    assert.equal(res.diagnostics[0].code, "KLOG0019");
    assert.ok(res.diagnostics[0].message.includes('?? "d"'), `Expected hint '?? "d"' in ${res.diagnostics[0].message}`);
  });
});
