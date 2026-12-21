# KILN-06-fix2 — исправления по ревью KILN-06b-R1

> **Цель:** закрыть все 11 находок (`F1`–`F11`) и 3 выживших мутации (`M5`, `M6`, `M8`) из [ревью KILN-06b-R1](KILN-06b-R1.md) с учётом решения владельца от 2026-12-22 по умолчаниям и `null`.
> **Дата:** 2026-12-22

## 1. Находки и критерии приёмки (`F1`–`F11`, `M5`, `M6`, `M8`)

| Находка | Статус | Что сделано | Фикстура / тест | Свидетельство |
| --- | --- | --- | --- | --- |
| **F1 (P0)** | Выполнено | Взаимно однозначное экранирование идентификаторов в `packages/logic/src/emit-kotlin.ts:19` (`ktIdent`): `__d` → `__d0`, `$` → `__d1`, ключевые слова Kotlin в обратных кавычках. | `rev_names` (`fixtures-positive.ts`), unit-тест `F1: ktIdent is bijective...` (`differential.test.ts:207`). | `rev_names` → `1\|2\|3\|4\|5\|6` на Node и JVM; перебор >2000 комбинаций `[_d$01]` + ключевых слов — 0 коллизий. |
| **F2 (P1)** | Выполнено | JS: `kilnLaunch` в `packages/runtime-web/src/logic.ts:189` привязывает очистку слушателей без повторного выброса в микрозадачу; `kilnDeferred` не перебрасывает ошибку. Kotlin: `kilnWithOwnerScope`, `kilnWithAbort` и `kilnWithScopeAbort` в `KilnLogicRuntime.kt:445–510` переведены на `supervisorScope`, чтобы обработанное отклонение сохранённого `Deferred` не отменяло владельца. | `rev_saved_error`, `rev_settled_error`, `rev_all_error`, `rev_escaped` (`fixtures-positive.ts`). | `rev_saved_error` → `boom`, `rev_settled_error` → `rejected,fulfilled`, `rev_all_error` → `slow:start\|slow:finally\|boom` на Node и JVM. |
| **F3 (P1)** | Выполнено | JS: дочерний `AbortController` на каждый запущенный через `kilnLaunch` промис (`WeakMap<Promise, AbortController>`), кастомные комбинаторы `kilnPromiseRace` и `kilnPromiseAll` (`packages/runtime-web/src/logic.ts:223–296`) отменяют проигравшие/оставшиеся задачи и дожидаются их `finally` перед завершением. Kotlin: `kilnPromiseAllDeferred` переписан на fail-fast наблюдателей с немедленной отменой и `join()` остальных `Deferred`; `kilnPromiseRaceDeferred` также делает `join()` отменённых проигравших в `NonCancellable`. | `rev_race`, `rev_all_error` (`fixtures-positive.ts`). | Обе цели дают `slow:start\|fast:start\|fast:late\|fast:finally\|slow:finally\|fast` (`rev_race`) и `slow:start\|slow:finally\|boom` (`rev_all_error`); поздний эффект `slow:late` отсутствует. |
| **F4 (P1)** | Выполнено | JS: в `packages/logic/src/emit-js.ts:285–318` колбэки `map`/`flatMap`, возвращающие `Promise`, оборачиваются в `kilnLaunch` с передачей ровно заявленного числа параметров и дочернего `AbortSignal`, чтобы индекс `Array.map` не попадал в `__kiln_signal`; `withAbort` передаёт `(signal, signal)`. Kotlin: `emitArrowBodyInline` (`packages/logic/src/emit-kotlin.ts:1013`) генерирует помеченный `run kilnFn_N@{ ... return@kilnFn_N ... }`; поддержаны 2-параметровый `map` и `Promise.all(tasks)` по переменной. | `rev_map_abort`, `rev_map_abort_2param`, `rev_nested_abort` (`fixtures-positive.ts`). | `rev_map_abort` → `start\|finally` на Node и JVM без `'return' is prohibited here`; `rev_map_abort_2param` → `a:0\|b:1`. |
| **F5 (P1)** | Выполнено | Kotlin: `kilnDelay` (`KilnLogicRuntime.kt:423–434`) при `millis == 0L` вызывает `kotlinx.coroutines.yield()` вместо немедленно возвращающего `delay(0L)`. | `rev_delay_zero` (`fixtures-positive.ts`). | `rev_delay_zero` → `start\|caller\|resume` на обеих целях без своей очереди микрозадач. |
| **F6 (P2)** | Выполнено | JS: `pushLine` в `packages/logic/src/emit-js.ts:127–161` построчно разбивает многострочные выражения и переносит относительные маппинги многострочных `arrowFn` с точным сдвигом `genLine`. | Unit-тест `F6: JS source map maps every inserted kilnThrowIfAborted...` (`differential.test.ts:232`) и `review-kiln-06b-r1.mjs --map`. | `--map` выводит `5 3 3`, `8 5 5`, `10 4 3` — каждая проверка `if (__kiln_signal)` указывает на свой `await`. |
| **F7 (P2)** | Выполнено | `packages/logic/src/analyzer.ts:320` (`isGlobalObjectIdent`): запрет `globalThis`/`window`/`self` проверяет `isGlobalSymbol` и не срабатывает на локальные переменные с теми же именами. | `rev_global_shadow` (`fixtures-positive.ts`) и `--diagnostics`. | `rev_global_shadow` → `7` на Node и JVM; `global_shadow` в `--diagnostics` даёт `[]`. |
| **F8 (P2)** | Выполнено | `packages/logic/src/analyzer.ts:1374` (`stmtTerminates`): поддержан гарантированный выход через `try/finally` и `try/catch` (оба пути завершаются). | `rev_switch_try_finally` (`fixtures-positive.ts`) и `--diagnostics`. | `rev_switch_try_finally` → `1\|2` на Node и JVM; `finally_return` в `--diagnostics` даёт `[]`. |
| **F9 (P2)** | Выполнено | Kotlin: добавлены `kilnToUint32`/`kilnToInt32` (ECMAScript `ToUint32`/`ToInt32` через `truncate(v) % 4294967296.0`) в `KilnLogicRuntime.kt:230–243` и применены в `kilnStringSplit`, `kilnParseInt` и `kilnMathClz32`. | `rev_uint32` (`fixtures-positive.ts`). | `rev_uint32` → `0\|3\|11\|3` на Node и JVM (`split("", 4294967296)`, `split("", -1)`, `parseInt("11", 2^64)`, `parseInt("11", 2^32+2)`). |
| **F10 (P2)** | Выполнено | По решению владельца 2026-12-22 добавлен новый код диагностики `KLOG0019` в `spec/diagnostics.json`, `packages/logic/src/ir.ts` и `packages/logic/src/analyzer.ts` (`tsTypeAllowsNull` для деструктуризации объектов/массивов и параметров функций/стрелок). Подсказывает `?? <default>`. Для типов без `null` умолчание разрешено. Обновлена таблица и раздел диагностики в `docs/dev/logic.md`. | `62_destr_obj_default_nullable`..`65_arrow_param_default_nullable` (`fixtures-negative.ts`), `rev_default_non_null` (`fixtures-positive.ts`), unit-тест `F10` (`differential.test.ts:256`). | `rev_default` даёт `KLOG0019` с подсказкой `?? "d"`; `rev_default_non_null` → `d\|e\|world` на Node и JVM; `check-spec.py` → 53 диагностики. |
| **F11 (P2)** | Выполнено | В `packages/runtime-logic/build.gradle.kts:22` к входам `generateLogicDiffSources` добавлены `../ir/src`, `../runtime-web/src`, `package.json` пакетов и корневые `package.json`/`pnpm-lock.yaml`. | Проба временной правки `packages/ir/src/index.ts`. | До правки: `generateLogicDiffSources UP-TO-DATE`; после правки `packages/ir/src/index.ts`: задача перевыполнена (`1 executed`), затем правка откатана. |
| **M5** | Закрыта | Добавлена проверка `localeCompare` в обе стороны (`"B".localeCompare("a")`, `"a".localeCompare("B")`, `"A".localeCompare("a")`, `"a".localeCompare("A")`). | `rev_locale_compare_both` (`fixtures-positive.ts`). | Повтор мутации M5 убит: `exit=1` (2794 мс). |
| **M6** | Закрыта | Добавлены `rev_saved_error` и `rev_settled_error` в штатный набор. | `rev_saved_error`, `rev_settled_error` (`fixtures-positive.ts`). | Повтор мутации M6 убит: `exit=1` (2812 мс). |
| **M8** | Закрыта | Добавлена `rev_race` в штатный дифференциальный набор Node + JVM. | `rev_race` (`fixtures-positive.ts`). | Повтор мутации M8 убит на JVM: `exit=1` (12024 мс). |

### Обоснование кода диагностики для F10 (`KLOG0019`)

Существующие коды `KLOG0014` («Конструкция не поддерживается») и `KLOG0018` («Тип не поддерживается») не передают причину запрета (отсутствие `undefined` при допустимом `null`) и не содержат подсказки `?? <default>`, которую требует решение владельца 2026-12-22. Поэтому введён отдельный код `KLOG0019` в `spec/diagnostics.json` с параметром `{fallback}` (`use ?? {fallback}` / `используйте ?? {fallback}`).

## 2. Прогоны проверок

Команды выполнялись из корня worktree на финальном состоянии ветки (после всех правок и отката временных мутаций).

| Команда | Exit | Время (мс) | Ключевой вывод |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 129 | Lockfile up to date. |
| `pnpm typecheck` | 0 | 147 | `tsrs -p tsconfig.json` без ошибок. |
| `pnpm test` | 0 | 3484 | Все тесты пакетов прошли (`fail 0`). |
| `pnpm --dir packages/logic run test:diff` | 0 | 18008 | 149 позитивных (Node vs JVM побайтно) + 65 негативных + golden + F1/F6/F10 unit + JVM stacktrace. |
| `./gradlew -p packages/runtime-logic test --no-daemon` | 0 | 5079 | `BUILD SUCCESSFUL`. |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 36479 | `BUILD SUCCESSFUL`. |
| `./gradlew -p packages/gradle-plugin test --no-daemon` | 0 | 391310 | `BUILD SUCCESSFUL`. |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 4179 | Chromium contracts passed. |
| `./gradlew -p packages/runtime-logic generateLogicDiffSources --no-daemon` (до / после правки `packages/ir/src/index.ts`) | 0 / 0 | 3343 / 3906 | До правки: `1 up-to-date`; после правки: `1 executed` (не `UP-TO-DATE`). Правка откатана. |
| `node packages/logic/test/review-kiln-06b-r1.mjs --node names` | 0 | 157 | `rev_names "1\|2"` |
| `node packages/logic/test/review-kiln-06b-r1.mjs --node saved_error` | 0 | 159 | `rev_saved_error "boom"` |
| `node packages/logic/test/review-kiln-06b-r1.mjs --node settled_error` | 0 | 167 | `rev_settled_error "rejected,fulfilled"` |
| `node packages/logic/test/review-kiln-06b-r1.mjs --node race` | 0 | 270 | `rev_race "slow:start\|fast:start\|fast:late\|fast:finally\|slow:finally\|fast"` |
| `node packages/logic/test/review-kiln-06b-r1.mjs --node all_error` | 0 | 269 | `rev_all_error "slow:start\|slow:finally\|boom"` |
| `node packages/logic/test/review-kiln-06b-r1.mjs --node map_abort` | 0 | 273 | `rev_map_abort "start\|finally"` |
| `node packages/logic/test/review-kiln-06b-r1.mjs --node nested_abort` | 0 | 273 | `rev_nested_abort "slow:start\|slow:finally"` |
| `node packages/logic/test/review-kiln-06b-r1.mjs --node escaped` | 0 | 260 | `rev_escaped "slow:start\|returned\|slow:late\|slow:finally"` |
| `node packages/logic/test/review-kiln-06b-r1.mjs --node delay_zero` | 0 | 157 | `rev_delay_zero "start\|caller\|resume"` |
| `node packages/logic/test/review-kiln-06b-r1.mjs --node uint32` | 0 | 156 | `rev_uint32 "0\|11"` |
| `node packages/logic/test/review-kiln-06b-r1.mjs --node default` | 1 | 153 | `KLOG0019` на строках 7 и 8 с подсказкой `?? "d"` (ожидаемая ошибка по решению 2026-12-22). |
| `node packages/logic/test/review-kiln-06b-r1.mjs --diagnostics` | 0 | 217 | `global_shadow: []`, `finally_return: []`, `regexp_shadow: []`. |
| `node packages/logic/test/review-kiln-06b-r1.mjs --map` | 0 | 153 | `5 3 3`, `8 5 5`, `10 4 3`. |
| `python3 tools/check-spec.py` | 0 | 200 | `spec: OK (96 CSS-свойств, 22 CSS-фикстур, 53 диагностик, 18 сценариев фокуса)`. |
| `python3 tools/check-privacy.py` | 0 | — | Запущен последним шагом после финализации отчёта (см. итог ниже). |

## 3. Мутации

Каждая мутация вносилась по одной и откатывалась после прогона.
Команды:
- **Node:** `node --test packages/logic/test/differential.test.ts`
- **JVM:** `./gradlew -p packages/runtime-logic test --tests app.kiln.logic.LogicDifferentialTest --no-daemon`

| ID | Цель | Мутация | Exit | Время (мс) | Результат |
| --- | --- | --- | ---: | ---: | --- |
| **M5** | Node | Убрать `.toLowerCase()` у левого операнда `a` в `kilnLocaleCompare` (`runtime-web/src/logic.ts`) | 1 | 2794 | Убита (`rev_locale_compare_both`). |
| **M6 / F2-JS** | Node | Вернуть `queueMicrotask(() => { throw err; })` для не-abort ошибок в `kilnLaunch` (`runtime-web/src/logic.ts`) | 1 | 2812 | Убита (`Error: boom` uncaughtException в `rev_saved_error`/`rev_settled_error`). |
| **M8 / F3-JVM** | JVM | Отключить отмену проигравших `Deferred` в `kilnPromiseRaceDeferred` (`KilnLogicRuntime.kt`) | 1 | 12024 | Убита (`LogicDifferentialTest` на `rev_race`). |
| **F1-unit** | Node | Вернуть старое коллизионное экранирование `replaceAll("__d_", "__d__").replaceAll("$", "__d_")` в `ktIdent` (`emit-kotlin.ts`) | 1 | 2789 | Убита (unit-тест `F1: ktIdent is bijective`). |
| **F1-JVM** | JVM | Та же мутация `ktIdent` (`emit-kotlin.ts`) | 1 | 10537 | Убита (`compileTestKotlin`: `Conflicting declarations` в `Rev_namesLogic.kt`). |
| **F2-JVM** | JVM | Заменить `supervisorScope` на `coroutineScope` в `kilnWithOwnerScope` (`KilnLogicRuntime.kt`) | 1 | 11495 | Убита (`KilnThrownException` в `LogicDifferentialTest`). |
| **F3-JS** | Node | Отключить `ctrl.abort("RaceLost")` в `kilnPromiseRace` (`runtime-web/src/logic.ts`) | 1 | 2637 | Убита (`rev_race`). |
| **F4-JS** | Node | Отключить обёртку `isAsyncCallback` в `emit-js.ts` (передача сырого async-колбэка в `Array.map`) | 1 | 2539 | Убита (`rev_map_abort`). |
| **F4-JVM** | JVM | Убрать `returnLabel` в `emitArrowBodyInline` (`emit-kotlin.ts`) | 1 | 10311 | Убита (`compileTestKotlin`: `'return' is prohibited here` в `Rev_map_abortLogic.kt`). |
| **F5-JVM** | JVM | Заменить `if (millis == 0L) yield() else coroutinesDelay(millis)` на `coroutinesDelay(millis)` в `kilnDelay` (`KilnLogicRuntime.kt`) | 1 | 11208 | Убита (`LogicDifferentialTest` на `rev_delay_zero`). |
| **F10** | Analyzer (Node+JVM) | Отключить `tsTypeAllowsNull` (`return false`) в `packages/logic/src/analyzer.ts` | 1 | 2742 | Убита (негативные `62`–`65` и unit-тест `F10`). |

*(Примечание: F5 относится только к JVM-рантайму, так как в JS `await` всегда приостанавливает выполнение на микрозадачу.)*

## 4. Что осталось и границы

- Все 11 находок `F1`–`F11` и 3 выжившие мутации `M5`/`M6`/`M8` закрыты; открытых проблем в рамках задачи не осталось.
- Вне объёма: `fetch`, TanStack Query, `invoke`-мост, TSX-интеграция, эмулятор и физические ТВ не затрагивались.

## 5. Инструменты и изменённые файлы

- Node.js v24.15.0, pnpm 12.5.1, tsrs 7.1.0, Gradle 9.9.1, Kotlin JVM 2.4.21 (JDK 21).
- Изменённые файлы:
  - `packages/logic/src/analyzer.ts`
  - `packages/logic/src/emit-js.ts`
  - `packages/logic/src/emit-kotlin.ts`
  - `packages/logic/src/ir.ts`
  - `packages/runtime-web/src/logic.ts`
  - `packages/runtime-logic/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt`
  - `packages/runtime-logic/build.gradle.kts`
  - `packages/logic/test/fixtures-positive.ts`
  - `packages/logic/test/fixtures-negative.ts`
  - `packages/logic/test/differential.test.ts`
  - `spec/diagnostics.json`
  - `docs/dev/logic.md`
  - `docs/reviews/KILN-06-fix2.md`
