# KILN-15. Таймеры: `setTimeout` / `setInterval` / `clearTimeout` / `clearInterval`

> **Цель:** зафиксировать результат задачи KILN-15 и свидетельства проверки.
> **Статус:** действует
> **Обновлено:** 2026-12-23 · **Решения:** 2026-12-19…2026-12-21
> **Связанные:** [логика](../dev/logic.md), [интерфейс](../dev/ui.md), [спецификации](../../spec/README.md)

## Что сделано

1. Таймеры распознаются **по символу** (`isGlobalSymbol` / проверка либ-декларации), а не по имени: собственный `setTimeout` пользователя остаётся его. В анализаторе (`packages/frontend/src/analyzer.ts`) до `resolveType`; аргументы понижаны через `lowerExpr`; возврат `{kind:"number"}` для `set*`, `{kind:"void"}` для `clear*`.
2. Семантика одинакова на Compose и DOM: уникальные `number`-идентификаторы с 1; `ms` нормализуется (отсутствие/NaN/отрицательное → 0, дробное усекается); колбэк **никогда не синхронный** даже при `0`; `clearTimeout`/`clearInterval` взаимозаменяемы и терпимы к `null`/неизвестным/повторным id; интервал повторяется до отмены, отмена из своего колбэка работает.
3. Compose: `KilnTimers` (`packages/runtime-logic/.../KilnLogicRuntime.kt`) на `scope` + сменяемый диспетчер; `rememberKilnTimers()` (`KilnUiReactive.kt`) чистит всё при размонтировании, ошибка колбэка уходит в ближайший `LocalKilnErrorBoundary`, остальные таймеры живут. `ui-compose.ts` внедряет `__kiln_timers` только в компоненты с таймерами — компоненты без таймеров получают **ноль новых строк** (золотые не изменились).
4. DOM: `createKilnTimers` + `kilnTimerMs` (`packages/runtime-web/src/logic.ts`); `frontend/ui.ts` подменяет вызовы на `__kiln_timers.*` и внедряет `createKilnTimers`/`onCleanup(clearAll)` в тело компонента (блок- и concise-формы); `ui-dom.ts` добавляет импорты.
5. Диагностика: `KLOG0015` — строковый первый аргумент, 3-й+ аргумент, async-колбэк (подсказка `delay` в async `onClick`); `KLOG0022` — async-вызов/`await` в `onFocus`/`onBlur`/`onLoad`/`onError` и в `apply`/`compute` `createEffect` (`onClick` компилируется). Записи в `spec/diagnostics.json` (67 кодов, `check-spec` OK) и таблицы `docs/dev/logic.md`, `docs/dev/ui.md`.
6. Тесты: JVM `KilnTimersTest` (6, `ManualTimerDispatcher` — детерминированный виртуальный часы), DOM `timers.test.ts` (10, `mock.timers`), CLI `ui.test.ts` (KLOG0022 + эмиссия clearAll), дифференциальный фикстур `timer_order_and_clear` (`"0|10|20|"` на обоих таргетах).
7. Bench `Home.tsx`: задержка героя 700 мс через `createEffect(focusedId)` + `setTimeout`/`clearTimeout` (новый фокус отменяет предыдущий таймер); `selectHero` убран, строка о задержке удалена из README.

## Проверки

Команды приведены ровно как запускались (с переменными окружения).

| Команда | Exit | Время |
| --- | ---: | ---: |
| `pnpm install --frozen-lockfile` | 0 | ~1 с |
| `pnpm typecheck` | 0 | 0,11 с |
| `pnpm test` | 0 | 10,4 с · 138 тестов, 0 провалов |
| `python3 tools/check-spec.py` | 0 | 0,06 с · 67 диагностик |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 2,7 с |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` | 0 | 1,9 с |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness scenario` | 0 | 2,5 с (стабильно, 3 прогона) |
| `./gradlew -p packages/runtime-logic test --no-daemon` | 0 | 6 с |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 29 с |
| `./gradlew -p fixtures/android-app assembleDebug --no-daemon` | 0 | 29 с |
| `./gradlew -p bench/ui-proto/kiln-plasma assembleRelease --no-daemon` | 0 | 41 с |
| `pnpm --dir packages/logic run test:diff` | 0 | 21 с · 6 тестов |
| `python3 tools/check-privacy.py` | 0 | < 1 с · 0 попаданий |

## Мутации (каждая — отдельно, с восстановлением)

| Мутация | Убита тестом |
| --- | --- |
| Убрать `clearAll` при размонтировании (DOM-эмиссия `onCleanup`) | CLI `timer component emits clearAll-on-unmount cleanup for DOM` |
| Синхронный колбэк при `ms=0` (JVM `setTimeout` и DOM `schedule`) | JVM `timerAtZeroFiresOnTickNotSynchronously`; DOM `normalizes missing, NaN and negative ms to 0` |
| `clearTimeout` не отменяет (JVM `clear()` и DOM `clear()`) | JVM `effectRestartCleanupCancelsPreviousTimer` + `clearIntervalFromOwnCallbackStops`; DOM `clear cancels an interval` |

## Найдено

- **Compose-эмиттер не принимает смешанный тип возврата в `apply` `createEffect`** (`return;` + `return () => …`): Kotlin не выводит тип возврата лямбды (`Return type mismatch: expected 'Any?', actual 'Unit'`). В bench обошли единообразным возвратом `() => {}`. Это ограничение эмиттера, не таймеров; требует отдельного решения.
- **`clearAll` при размонтировании в Compose избыточен**: `rememberCoroutineScope` уже отменяет задачи, поэтому JVM-тест размонтирования нечувствителен к удалению `clearAll` (мутация 1 убита только на DOM-эмиссии). Оставлено как страховка.
- README bench «Таймеров нет» устарел — оставлен вне рамок задачи (только удалена строка про героя).

## Осталось

- Решить смешанный возврат `createEffect`-`apply` в Compose-эмиттере (см. «Найдено»).
- Аппаратная проверка на ТВ не выполнялась (запрет без разрешения владельца).

## Правки по R1

Правки из [KILN-15-R1](KILN-15-R1.md), каждая — с тестом, падающим на текущем коде до правки (где это уместно).

| Пункт | Правка | Тест |
| --- | --- | --- |
| P1-1 нулевой интервал голодает диспетчер | `setInterval` приостанавливается каждую итерацию, минимальный период 4 мс | JVM `KilnTimersTest.zeroIntervalDoesNotStarveDispatcher` / `zeroIntervalSelfClearStops` |
| P1-2 голый `return;` в `createEffect`-`apply` не компилируется | эмиттер выдаёт `return@… null` для лямбды с ожидаемым `Any?` | фикстур `fixtures/effect-return` (5 форм, реальная компиляция `runtime-compose`) + `packages/logic/test/effect-return.test.ts` |
| P1-3 правило задержки расходилось | общее правило: не конечное/отрицательное/>2147483647 → 0, дробное усекается | JVM `kilnTimerMillisNormalizesDelays` + DOM `normalizes delays` |
| P2-1 сработавший `setTimeout` остаётся в реестре | удаление до вызова колбэка (JVM LAZY-старт + `jobs.remove`; DOM `handles.delete`) | JVM `firedTimeoutsLeaveRegistryEmpty` + DOM `fired timeouts leave the registry empty` |
| P2-2 id не уникальны между экземплярами | общий счётчик на процесс; `clear(id)` чужого экземпляра — no-op | JVM `clearForeignIdDoesNotTouchOtherInstance` + DOM `ids are unique process-wide` |
| P2-3 таймеры из `.ts`-хелпера не снимаются при уходе с экрана | задокументировано (снимают сами) | `docs/dev/logic.md` §4 «Таймеры» |
| P2-4 `KLOG0022` пропуски/ложные | детекция `onFocus={asyncFnRef}` и вызова `Promise<T>\|undefined`; убрано ложное на объявление без вызова | `packages/cli/test/ui.test.ts` (3 теста) |
| P2-5 слабый тест размонтирования | поведенческий JVM-тест владения в `For` | JVM `KilnTimersTest.forItemRemovalClearsItsTimerOnly`; DOM-монтирование — отдельный вопрос оркестратору (в `runtime-web/test` нет способа монтировать) |
| тайминг сетки интервала (P1-1, точный сет) | **оставлено как есть**: корутинный планировщик не даёт абсолютных часов, а `System.nanoTime()` сломает виртуальные тест-часы | — |
| баннер героя в бенче | форма из задания: первая карточка сразу (`heroId()` через `untrack`), последующие через 700 мс | `bench/ui-proto/kiln-plasma assembleRelease` зелёный |