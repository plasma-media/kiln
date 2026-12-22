import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { analyzeLogicSources } from "@plasma-media/kiln-core/logic";
import { emitKotlinModule } from "@plasma-media/kiln-target-compose/emit/logic";

/**
 * KILN-15-R1: голый `return;` в `createEffect` apply (подпись Kotlin `apply: (T) -> Any?`)
 * обязан эмититься как `return@… null` — иначе «return type mismatch: expected 'Any?',
 * actual 'Unit'». Формы 2–5 из ревью + неутечка во вложенные лямбды.
 * (Форма 1 со setTimeout покрыта фикстуром fixtures/basic/src/screens/EffectsReturnProbe.tsx
 * в реальной Kotlin-компиляции runtime-compose.)
 *
 * Прототипы объявлены локально с точными типами: логический профиль не знает
 * реактивных примитивов, и без типов получил бы KLOG0006 «any».
 */
describe("KILN-15-R1: голые return в createEffect apply", () => {
  const source = `
function createSignal<T>(init: T): [() => T, (v: T) => void] { return [() => init, () => {}]; }
function createEffect<T>(compute: () => T, apply: (value: T) => void): void {}
function untrack<T>(compute: () => T): T { return compute(); }

export function run(): void {
  const [count] = createSignal<number>(0);
  const items = [1, 2, 3];
  let last = 0;
  // Форма 2: ранний выход без очистки (самая частая форма).
  createEffect(() => count(), v => { if (v === 0) return; untrack(() => v); });
  // Форма 3: ранний return внутри цикла.
  createEffect(() => count(), v => { for (const x of items) { if (x === v) return; } untrack(() => v); });
  // Форма 4: return в конце блока.
  createEffect(() => count(), v => { untrack(() => v); return; });
  // Форма 5: ранний return + присваивание последним оператором.
  createEffect(() => count(), v => { if (v === 0) return; last = v; });
  // Форма 6 (неутечка): голый return во вложенной лямбде остаётся «return@…», не «null».
  createEffect(() => count(), v => { untrack(() => { if (v === 0) return; }); untrack(() => v); });
}
`;

  it("каждый голый return в apply эмитится как return@… null; вложенные лямбды — без null", () => {
    const res = analyzeLogicSources({ "effect-return.ts": source });
    assert.deepEqual(res.diagnostics, []);
    assert.deepEqual(res.tsDiagnostics, []);
    const kt = emitKotlinModule(res.ir.modules[0]).code;

    // 4 голых return в лямбдах apply (формы 2–5) → 4 × «return@… null».
    const nullReturns = kt.match(/return@kilnFn_\d+ null/g) ?? [];
    assert.equal(nullReturns.length, 4, `ожидалось 4 «return@… null», найдено ${nullReturns.length}:\n${kt}`);

    // Ровно один голый `return@…` без значения — вложенная лямбда формы 6:
    // applyLabel не должен течь во вложенные лямбды (там `null` не нужен).
    const bareReturns = kt.match(/return@kilnFn_\d+[ \t]*$/gm) ?? [];
    assert.equal(bareReturns.length, 1, `ожидался 1 голый return во вложенной лямбде, найдено ${bareReturns.length}:\n${kt}`);
  });
});