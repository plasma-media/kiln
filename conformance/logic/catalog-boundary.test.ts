import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { analyzeLogicSources } from "@plasma-media/kiln-core/logic";
import { JS_CATALOG } from "@plasma-media/kiln-core/logic";
import { POSITIVE_FIXTURES } from "./fixtures-positive.ts";

/**
 * KILN-19a/6: тест полноты каталога — каждый ключ JS_CATALOG должен встречаться
 * хотя бы в одной позитивной фикстуре, иначе тест падает и называет ключ.
 */
function keyMatcher(key: string, spec: { kind: string }): RegExp {
  const dot = key.lastIndexOf(".");
  const owner = key.slice(0, dot);
  const member = key.slice(dot + 1);
  const esc = owner.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  switch (spec.kind) {
    case "method": return new RegExp(`\\.${member}\\s*\\(`);
    case "property": return new RegExp(`\\.${member}\\b`);
    case "global": return new RegExp(`\\b${member}\\s*\\(`);
    case "static": return new RegExp(`${esc}\\.${member}\\s*\\(`);
    case "constructor": return new RegExp(`new\\s+${member}\\s*(<[^>]*>)?\\s*\\(`);
    default: return new RegExp(`\\b${member}\\b`);
  }
}

describe("KILN-19a catalog coverage", () => {
  it("every catalog key is exercised by at least one positive fixture", () => {
    const all = POSITIVE_FIXTURES.map(fx => fx.source).join("\n");
    const uncovered: string[] = [];
    for (const [key, spec] of Object.entries(JS_CATALOG)) {
      if (!keyMatcher(key, spec).test(all)) uncovered.push(key);
    }
    assert.equal(uncovered.length, 0, `Catalog keys not covered by any positive fixture: ${uncovered.join(", ")}`);
  });
});

/**
 * KILN-19a/6: тест границы — члены Array/String/Map/Set/Math/Object/Number/JSON/Promise
 * вне каталога должны давать ошибку анализатора. Выборка ≥ 40 имён.
 */
function receiverFor(owner: string, member: string, kind: "proto" | "static"): string {
  switch (owner) {
    case "Array":
      return kind === "proto" ? `const a: number[] = [1, 2];\n  a.${member}();` : `Array.${member}();`;
    case "String":
      return kind === "proto" ? `const s = "abc";\n  s.${member}();` : `String.${member}();`;
    case "Map":
      return `const m = new Map<string, number>();\n  m.${member}();`;
    case "Set":
      return `const st = new Set<number>();\n  st.${member}();`;
    case "Math": return `Math.${member}();`;
    case "Object": return `Object.${member}();`;
    case "Number": return `Number.${member}();`;
    case "JSON": return `JSON.${member}();`;
    case "Promise": return `Promise.${member}();`;
    default: return `${owner}.${member}();`;
  }
}

describe("KILN-19a boundary", () => {
  it("out-of-catalog built-in members produce a diagnostic (sample >= 40)", () => {
    const owners: Array<{ owner: string; kind: "proto" | "static" }> = [
      { owner: "Array", kind: "proto" }, { owner: "Array", kind: "static" },
      { owner: "String", kind: "proto" }, { owner: "String", kind: "static" },
      { owner: "Map", kind: "proto" }, { owner: "Set", kind: "proto" },
      { owner: "Math", kind: "static" }, { owner: "Object", kind: "static" },
      { owner: "Number", kind: "static" }, { owner: "JSON", kind: "static" },
      { owner: "Promise", kind: "static" },
    ];
    const catalogMembers = new Set(
      Object.keys(JS_CATALOG).map(k => k.slice(k.lastIndexOf(".") + 1)),
    );
    const candidates: Array<{ owner: string; kind: "proto" | "static"; member: string }> = [];
    const g = globalThis as Record<string, unknown>;
    for (const { owner, kind } of owners) {
      const ownerObj = g[owner];
      const target: unknown = kind === "proto" ? (ownerObj as { prototype?: unknown } | undefined)?.prototype : ownerObj;
      if (typeof target !== "object" || target === null) continue;
      for (const member of Object.getOwnPropertyNames(target as object)) {
        if (member === "constructor") continue;
        if (catalogMembers.has(member)) continue;
        candidates.push({ owner, kind, member });
      }
    }
    // Детерминированная выборка: все внекаталожные члены, отсортированные; ≥ 40.
    const sample = candidates.sort((a, b) =>
      a.owner.localeCompare(b.owner) || a.kind.localeCompare(b.kind) || a.member.localeCompare(b.member));
    assert.ok(sample.length >= 40, `Boundary sample too small: ${sample.length} out-of-catalog members`);

    const files: Record<string, string> = {};
    for (const [i, c] of sample.entries()) {
      files[`b${i}.ts`] = `export function run(): string {\n  ${receiverFor(c.owner, c.member, c.kind)}\n  return "x";\n}\n`;
    }
    const res = analyzeLogicSources(files);
    const byFile = new Map<string, number>();
    for (const d of res.diagnostics) byFile.set(d.file, (byFile.get(d.file) ?? 0) + 1);
    const silent: string[] = [];
    for (const [i, c] of sample.entries()) {
      if (!byFile.has(`b${i}.ts`)) silent.push(`${c.owner}.${c.member}`);
    }
    assert.equal(silent.length, 0, `Out-of-catalog members produced no diagnostic: ${silent.join(", ")}`);
  });
});