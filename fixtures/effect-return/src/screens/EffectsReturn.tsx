import styles from "./EffectsReturn.module.css";
import { createEffect, createSignal, untrack } from "@plasma-media/kiln";

/**
 * KILN-15-FIX 6: голые `return;` в `createEffect` apply (подпись Kotlin `apply: (T) -> Any?`).
 * Все пять форм из docs/reviews/KILN-15-R1.md; эмиттер обязан выдать `return@… null`,
 * иначе Kotlin-компиляция падает «return type mismatch: expected 'Any?', actual 'Unit'».
 * Экран компилируется в runtime-compose через generateEffectReturnTestSources.
 * (Форма 2/5: `!v` для числа запрещён KLOG0005 — заменено на `v === 0`, смысл тот же.)
 */
export function EffectsReturn() {
  const [count] = createSignal<number>(0);
  const items = [1, 2, 3];
  let last = 0;

  // Форма 1: смешанный — голый `return;` и возврат очистки.
  createEffect(() => count(), v => {
    if (v === 0) return;
    const t = setTimeout(() => {}, 10);
    return () => clearTimeout(t);
  });

  // Форма 2: ранний выход без очистки (самая частая форма).
  createEffect(() => count(), v => {
    if (v === 0) return;
    untrack(() => v);
  });

  // Форма 3: ранний `return;` внутри цикла.
  createEffect(() => count(), v => {
    for (const x of items) { if (x === v) return; }
    untrack(() => v);
  });

  // Форма 4: `return;` в конце блока.
  createEffect(() => count(), v => {
    untrack(() => v);
    return;
  });

  // Форма 5: ранний `return;` и присваивание последним оператором.
  createEffect(() => count(), v => {
    if (v === 0) return;
    last = v;
  });

  return <div class={styles.row}><span>{count()}</span></div>;
}