// KILN-35/1: a generic local `function` called above its place moves up with its `fun`.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeLogicSources, declareForward } from "@plasma-media/kiln-core/logic";
import { emitKotlinModule } from "@plasma-media/kiln-target-compose/emit/logic";

describe("a hoisted generic function", () => {
  it("is declared before the call which names it", () => {
    const result = analyzeLogicSources({ "a.ts": `export function run(): string {
  const first = hoisted("t");
  function hoisted<T>(a: T): T { return a; }
  return first;
}` });
    assert.deepEqual(result.diagnostics, []);
    const [mod] = result.ir.modules;
    const code = emitKotlinModule(declareForward(mod, mod)).code;
    assert.ok(code.indexOf("fun <T> hoisted(a: T): T {") > 0, code);
    assert.ok(code.indexOf("fun <T> hoisted") < code.indexOf("val first"), code);
  });
});
