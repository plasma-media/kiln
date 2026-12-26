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
    assert.ok(code.indexOf("fun <T_T> hoisted(a: T_T): T_T {") > 0, code);
    assert.ok(code.indexOf("fun <T_T> hoisted") < code.indexOf("val first"), code);
  });
});

// KILN-35: a `break` after which the branch has nothing left to run adds no code.
describe("a `break` at the end of a branch", () => {
  const code = (body: string) => {
    const result = analyzeLogicSources({ "a.ts": `export function run(n: number): string {
  let o = "";
  for (let i = 0; i < n; i += 1) {
    ${body}
  }
  return o;
}` });
    assert.deepEqual(result.diagnostics, []);
    return emitKotlinModule(result.ir.modules[0]).code;
  };

  for (const [name, body] of [
    ["in braces", `switch (i) { case 1: { o += "a"; break; } default: { break; } }`],
    ["on both sides of an `if`", `switch (i) { case 1: if (o === "") { o += "a"; break; } else { break; } default: break; }`],
    ["in `try` and `catch`", `switch (i) { case 1: try { o += "a"; break; } catch { break; } default: break; }`],
    ["of a loop inside the branch", `switch (i) { case 1: { for (;;) { break; } o += "a"; break; } default: break; }`],
    ["of a switch inside the branch", `switch (i) { case 1: { switch (o) { case "": break; default: break; } break; } default: break; }`],
  ]) {
    it(`leaves a plain \`when\`: ${name}`, () => {
      const text = code(body);
      assert.doesNotMatch(text, /do \{|__switch/, text);
      // Left are the check of the `for` itself and the `break` of the inner loop.
      const left = text.split("\n").filter(line => /^\s*break$/.test(line)).length;
      assert.equal(left, name.startsWith("of a loop") ? 1 : 0, text);
    });
  }
});
