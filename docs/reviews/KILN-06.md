# Отчёт о выполнении KILN-06

> **Задача:** KILN-06 — компилятор логики: переносимый TS → Kotlin и JS
> **Ветка:** `kiln-06`
> **Дата:** 2026-12-21
> **Связанные:** [документация компилятора логики](../dev/logic.md), [решения](../decisions.md), [архитектура](../architecture.md)

## 1. Приёмка по пунктам

| № | Пункт задания | Статус | Файлы | Свидетельство |
| --- | --- | --- | --- | --- |
| 1 | IR логики отделён от IR разметки (`packages/logic`): типы из checker `tsrs`, символы и области, параметры типов, эффекты вызова (`async`/`canThrow`/`cancellable`), позиции UTF-16 | Выполнено | `packages/logic/src/ir.ts`, `packages/logic/src/analyzer.ts` | `node --test packages/logic/test/analyzer.test.ts` → 2/2 OK; `pnpm typecheck` → exit 0 |
| 2 | Проверка профиля: весь запрещённый список из решения выдаёт ошибку с позицией (`KLOG0001`–`KLOG0018` в `spec/diagnostics.json`), ложных срабатываний на разрешённом коде нет | Выполнено | `spec/diagnostics.json`, `tools/check-spec.py`, `packages/logic/src/analyzer.ts` | `python3 tools/check-spec.py` → 52 диагностики OK; 35 негативных фикстур (`fixtures-negative.ts`) с точным кодом/строкой/колонкой; 0 ложных срабатываний на 62 позитивных фикстурах |
| 3 | Эмиттер Kotlin: функции, стрелочные функции, замыкания (вкл. per-iteration захват в циклах), generics, `val`/`var`, `data class` + `copy`, `sealed interface` + exhaustive `when`, `?.`/`??`/`null`, шаблоны, массивы (`map`/`filter`/`reduce`/`find`/стабильный `sort`), `LinkedHashMap`/`LinkedHashSet`, `Double` с JS-семантикой + явный `Int` с проверкой переполнения, `suspend`/корутины, двусторонний `AbortSignal`, `try`/`catch`/`finally` без проглатывания отмены, `KilnThrownException` | Выполнено | `packages/logic/src/emit-kotlin.ts`, `packages/runtime-compose/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt` | `LogicDifferentialTest` (62 сгенерированных `.kt` модуля скомпилированы Kotlin 2.4.21 и прошли на JVM) + `KilnLogicRuntimeTest` (двусторонняя отмена, ECMAScript `kilnFormatNumber`, `Int` overflow) |
| 4 | Эмиттер JS + общий тонкий рантайм `packages/runtime-web/src/logic.ts`; выбор размещения Kotlin-хелперов в `app.kiln.logic` внутри `packages/runtime-compose` зафиксирован | Выполнено | `packages/logic/src/emit-js.ts`, `packages/runtime-web/src/logic.ts`, `docs/dev/logic.md` §4 | `runtime-web/test/logic.test.ts` (3/3 OK) + 62 фикстуры в Node |
| 5 | Время: минимальный API Kiln (`now()`, `monotonicNow()`), подменяемый `KilnClock` в тестах | Выполнено | `packages/runtime-web/src/logic.ts`, `packages/runtime-compose/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt` | Фикстура `62_clock_injectable` совпадает в Node и JVM (`1700000000000\|1234.5`) |
| 6 | Карты исходников для Kotlin (`.kt.map.json`) и JS (Source Map v3 `.mjs.map`), проверка на ошибке рантайма JVM | Выполнено | `packages/logic/src/source-map.ts`, `packages/logic/test/differential.test.ts`, `packages/runtime-compose/src/test/kotlin/app/kiln/logic/LogicDifferentialTest.kt` | Реальный стектрейс JVM (`Stack_probeLogic.kt:<line>`) переводится `resolveKotlinStackTrace` в `stack_probe.ts:3:5`; JS Source Map v3 проверен |
| 7 | Дифференциальный стенд: 62 позитивные фикстуры (Node + JVM побайтно), 35 негативных фикстур, golden Kotlin/JS | Выполнено | `packages/logic/test/fixtures-positive.ts`, `fixtures-negative.ts`, `differential.test.ts`, `golden/GoldenLogic.kt`, `golden/golden.mjs` | `pnpm --dir packages/logic run test:diff` → 62/62 побайтно равны в Node и JVM, 35/35 негативных, golden совпадают |
| 8 | Интеграция в CLI, Frontend, Gradle и Vite (правило отбора: value-импорты из экранов/маршрутов + опциональный `logic` в `kiln.config.json`, без новых соглашений о раскладке) | Выполнено | `packages/frontend/src/config.ts`, `packages/frontend/src/index.ts`, `packages/cli/src/index.ts`, `packages/cli/test/logic-cli.test.ts`, `fixtures/android-app/build.gradle.kts` | `packages/cli/test/logic-cli.test.ts` (2/2 OK), `gradle-plugin test` OK, `fixtures/android-app assembleDebug` OK, `fixtures/web-app build` OK |
| 9 | Документация `docs/dev/logic.md` и отчёт `docs/reviews/KILN-06.md` с 6+ мутациями | Выполнено | `docs/dev/logic.md`, `docs/reviews/KILN-06.md` | 7 мутаций (3 Kotlin + 4 JS), все 7 пойманы тестами |

## 2. Прогоны проверок (чистый shell, финальное состояние ветки)

| Команда | Exit | Время | Ключевые строки вывода |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 22 ms | `Scope: all 11 workspace projects`, `Lockfile is up to date` |
| `pnpm typecheck` | 0 | 84 ms | `tsrs -p tsconfig.json` (0 ошибок) |
| `pnpm test` | 0 | 3282 ms | `tests 62, pass 62, fail 0` |
| `pnpm --dir packages/logic run test:diff` | 0 | 22181 ms | `KILN_DIFF_JVM=1 node --test test/differential.test.ts`: 35 негативных + 62 позитивных (Node == JVM побайтно + JVM stack trace → `stack_probe.ts:3:5`) + golden Kotlin/JS |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | 0 | 4304 ms | `Verified 108 cases with Chromium 145.0.7632.6` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 0 | 908 ms | `Verified 18 focus scenarios with Chromium 145.0.7632.6`, `Focus paint`, `Leaving hit-test` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 2226 ms | `Chromium: four plural rules, reactive locale, direct URL, replace, player exclusion, browser history, Back, and entry context` |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 16800 ms | `BUILD SUCCESSFUL in 16s` (включая `KilnLogicRuntimeTest`, `LogicDifferentialTest`, регрессии раскладки, фокуса, контрактов и process-death restore) |
| `./gradlew -p packages/gradle-plugin test --no-daemon` | 0 | 70151 ms | `BUILD SUCCESSFUL in 1m 9s` |
| `./gradlew -p fixtures/android-app assembleDebug --no-daemon` | 0 | 23171 ms | `BUILD SUCCESSFUL in 22s` |
| `pnpm --dir fixtures/web-app build` | 0 | 679 ms | `vite v8.4.5`, `built in 287ms` |
| `python3 tools/check-spec.py` | 0 | 57 ms | `spec: OK (96 CSS-свойств, 22 CSS-фикстур, 52 диагностик, 18 сценариев фокуса)` |
| `pnpm -r why typescript` | 0 | 21 ms | пустой вывод |
| `pnpm -r why lightningcss` | 0 | 21 ms | пустой вывод |
| `python3 tools/check-privacy.py` | 0 | — | Запускается последним шагом после финализации отчёта |

## 3. Мутации (7 мутаций: 3 Kotlin + 4 JS)

Каждая мутация вносилась по одной, прогонялась адресным тестом и откатывалась.

| № | Цель | Файл и мутация | Результат | Какой тест поймал |
| --- | --- | --- | --- | --- |
| M1 | Kotlin emitter | `packages/logic/src/emit-kotlin.ts`: удалён проброс `if (__kiln_e is CancellationException) throw __kiln_e` в `catch` | Убита (exit 1) | `LogicDifferentialTest.allDifferentialFixturesMatchExpectedOnJvm` (фикстура `57_async_abort_midway_finally`) |
| M2 | Kotlin emitter | `packages/logic/src/emit-kotlin.ts`: отключён per-iteration захват переменной цикла `for` | Убита (exit 1) | `LogicDifferentialTest.allDifferentialFixturesMatchExpectedOnJvm` (фикстуры `44_closure_for_loop`, `45_closure_nested_loops`) |
| M3 | Kotlin runtime | `packages/runtime-compose/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt`: `kilnFormatNumber` заменён на `n.toString()` | Убита (exit 1) | `KilnLogicRuntimeTest.numberFormattingMatchesEcmaScript` и `LogicDifferentialTest.allDifferentialFixturesMatchExpectedOnJvm` (`01_num_add_float`, `03_num_neg_zero`, `05_num_large_format`) |
| M4 | JS emitter | `packages/logic/src/emit-js.ts`: удалён проброс `if (isKilnAbortError(e)) throw e;` в `catch` | Убита (exit 1) | `differential.test.ts` (фикстура `57_async_abort_midway_finally`) |
| M5 | JS runtime | `packages/runtime-web/src/logic.ts`: удалена верхняя граница `INT32_MAX` в `int()` | Убита (exit 1) | `differential.test.ts` (`09_int_overflow_add`) и `runtime-web/test/logic.test.ts` (`checks Int32 range and overflow`) |
| M6a | JS emitter | `packages/logic/src/emit-js.ts`: отключена обёртка `kilnDeferred(...)` для не-awaited async-вызова | Убита (exit 1) | `differential.test.ts` (`59_async_race_abort_first`, unhandled `AbortError`) |
| M6b | JS runtime | `packages/runtime-web/src/logic.ts`: `kilnArraySort` возвращает `-1` вместо `0` при `NaN` от компаратора | Убита (exit 1) | `differential.test.ts` (`34_arr_sort_nan_cmp`) |

## 4. Уточнённая оценка оставшейся работы по компилятору логики

Исходная оценка до пробы ([исследование](../research/data-layer-2026-12.md#3-переносимый-ts-для-логики)): **12–22 человеко-недели** до первой доказанной главной (включая логику, async/отмену, DTO/JSON, порты и интеграцию с Home).

После реализации KILN-06 (типизированный IR на `tsrs`, проверка профиля `KLOG0001`–`KLOG0018`, оба эмиттера Kotlin/JS с картами, рантаймы, двусторонняя отмена, 62+35 дифференциальных фикстур):

- `tsrs` 7.1.0 дал все нужные данные checker (`TypeFlags`, `getTypeArguments`, `getResolvedSignature`, `getTypeArgumentsForResolvedSignature`, `getContextualType`, `getPropertiesOfType`, сужение типов в ветках) без обходов через строки.
- **Оставшаяся работа по компилятору логики до первой доказанной главной:**
  - Расширение стандартной библиотеки профиля под реальный код Plasma (`Object.keys`, `Promise.all`/`Promise.race`, `String.replace`, JSON-декодеры по схеме, multi-file type imports / re-exports с generic DTO): **1–2 недели**.
  - Стык компилятора логики с `fetch`, TanStack Query и `invoke`-мостом ядра (KILN-07): **3–4 недели**.
  - Стык выражений логики с эмиттерами UI и сигналами Solid 2.0 (KILN-08): **2–3 недели**.
  - **Итого оставшееся до первой доказанной главной (по слою логики и данных): ~6–9 человеко-недель** (существенно ниже верхней границы исходных 12–22 за счёт полноты API `tsrs` и подтверждённой архитектуры прямого понижения).

## 5. Ограничения, риски и открытые вопросы

- **Что вне объёма (не делалось):** сигналы Solid внутри модулей логики (KILN-08), `fetch`/TanStack Query/мост ядра (KILN-07), понижение экранов `.tsx` (KILN-08), эмулятор и физический ТВ.
- **Ограничения:** арифметика над бренд-типом `Int` записывается функциями `intAdd`/`intSub`/`intMul`/`intDiv`/`intMod`/`intNeg` (т. к. оператор `+` в TS расширяет branded `number` до `number`); деструктуризация параметров, rest-параметры, `RegExp` и `JSON.parse` со схемой отложены до KILN-07/KILN-09.
- **Открытые вопросы:**
  - Q1: Оставлять ли `app.kiln.logic` внутри `packages/runtime-compose` или выделить в отдельный pure-JVM Gradle-модуль `runtime-logic` на этапе KILN-07?
  - Q2: Какие дополнительные методы стандартной библиотеки (`Promise.all`, `Object.keys`, `String.replace`) включить в профиль перед переносом главной Plasma?

## 6. Версии инструментов и изменённые файлы

- **Инструменты:** Node v24.15.0, pnpm 12.5.1, tsrs 7.1.0, OpenJDK 21.0.13.1, Gradle 9.9.1, Kotlin 2.4.21, kotlinx-coroutines-core 1.11.0 (Apache-2.0), Vite 8.4.5, Chromium 145.0.7632.6.
- **Новые/изменённые файлы:**
  - `spec/diagnostics.json`, `tools/check-spec.py`
  - `packages/logic/package.json`, `packages/logic/src/{ir,analyzer,project,kiln-logic-dts,source-map,emit-kotlin,emit-js,index}.ts`
  - `packages/logic/test/{analyzer.test,differential.test,fixtures-positive,fixtures-negative,generate-diff}.ts`, `packages/logic/test/golden/{GoldenLogic.kt,golden.mjs}`
  - `packages/runtime-web/src/{logic,index}.ts`, `packages/runtime-web/test/logic.test.ts`
  - `packages/runtime-compose/build.gradle.kts`, `packages/runtime-compose/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt`, `packages/runtime-compose/src/test/kotlin/app/kiln/logic/{KilnLogicRuntimeTest,LogicDifferentialTest}.kt`
  - `packages/frontend/{package.json,src/config.ts,src/index.ts}`
  - `packages/cli/{package.json,src/index.ts,test/logic-cli.test.ts}`
  - `fixtures/android-app/build.gradle.kts`, `pnpm-lock.yaml`
  - `docs/dev/logic.md`, `docs/reviews/KILN-06.md`
