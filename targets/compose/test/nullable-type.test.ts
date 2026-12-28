import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { LogicType } from "@plasma-media/kiln-core/logic";
import { ktNullableType } from "../emit/logic.ts";

describe("ktNullableType", () => {
  it("handles Kotlin type strings without LogicType", () => {
    const cases: [string, string][] = [
      ["String", "String?"],
      ["String?", "String?"],
      ["Any?", "Any?"],
      ["() -> Unit", "(() -> Unit)?"],
      ["(String) -> Unit", "((String) -> Unit)?"],
      ["(A) -> B?", "((A) -> B?)?"],
      ["((A) -> B?)?", "((A) -> B?)?"],
      ["() -> (() -> C?)?", "(() -> (() -> C?)?)?"],
      ["(() -> (() -> C?)?)?", "(() -> (() -> C?)?)?"],
      ["suspend () -> String?", "(suspend () -> String?)?"],
      ["(suspend () -> String?)?", "(suspend () -> String?)?"],
      ["@Composable () -> Unit", "(@Composable () -> Unit)?"],
      ["@Composable () -> String?", "(@Composable () -> String?)?"],
      ["(@Composable () -> String?)?", "(@Composable () -> String?)?"],
      ["Map<String, () -> String?>", "Map<String, () -> String?>?"],
      ["Map<String, () -> String?>?", "Map<String, () -> String?>?"],
      ["MutableList<() -> String?>", "MutableList<() -> String?>?"],
      ["MutableList<(() -> String?)?>", "MutableList<(() -> String?)?>?"],
      ["Pair<() -> String?, () -> Int?>", "Pair<() -> String?, () -> Int?>?"],
      ["(Map<String, () -> Int>) -> String?", "((Map<String, () -> Int>) -> String?)?"],
      ["kotlinx.coroutines.Deferred<String?>", "kotlinx.coroutines.Deferred<String?>?"],
      ["((A) -> B)", "((A) -> B)?"],
    ];
    for (const [input, expected] of cases) {
      assert.equal(ktNullableType(input), expected, `string mode: ${input}`);
    }
  });

  it("handles LogicType directly without double ? or redundant parens", () => {
    const str: LogicType = { kind: "string" };
    const optStr: LogicType = { kind: "nullable", inner: str };
    const fnOptStr: LogicType = { kind: "function", typeParams: [], params: [], returnType: optStr, async: false };
    const asyncFnOptStr: LogicType = { kind: "function", typeParams: [], params: [], returnType: optStr, async: true };
    const nestedFn: LogicType = {
      kind: "function",
      typeParams: [],
      params: [],
      returnType: { kind: "nullable", inner: fnOptStr },
      async: false,
    };

    assert.equal(ktNullableType("String", str), "String?");
    assert.equal(ktNullableType("String?", optStr), "String?");
    assert.equal(ktNullableType("Any?", { kind: "null" }), "Any?");
    assert.equal(ktNullableType("Any?", { kind: "unknown" }), "Any?");
    assert.equal(ktNullableType("Any?", { kind: "queryKeyPart" }), "Any?");
    assert.equal(ktNullableType("() -> String?", fnOptStr), "(() -> String?)?");
    assert.equal(ktNullableType("(() -> String?)?", { kind: "nullable", inner: fnOptStr }), "(() -> String?)?");
    assert.equal(ktNullableType("suspend () -> String?", asyncFnOptStr), "(suspend () -> String?)?");
    assert.equal(ktNullableType("() -> (() -> String?)?", nestedFn), "(() -> (() -> String?)?)?");
    assert.equal(
      ktNullableType("java.util.LinkedHashMap<String, () -> String?>", { kind: "dict", value: fnOptStr }),
      "java.util.LinkedHashMap<String, () -> String?>?",
    );
    assert.equal(
      ktNullableType("MutableList<() -> String?>", { kind: "array", element: fnOptStr }),
      "MutableList<() -> String?>?",
    );
  });
});
