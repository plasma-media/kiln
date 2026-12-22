# KILN-08d — закрытие остатка второго раунда ревью (KILN-08c-R1)

> **Статус:** готово
> **Дата:** 2026-12-22
> **Связанные:** [KILN-08c-R1](KILN-08c-R1.md), [KILN-08c](KILN-08c.md), [KILN-08b-R1](KILN-08b-R1.md), [KILN-02b](KILN-02b.md)

## 1. Закрытие находок

| Находка | Что сделано | Штатный тест | Свидетельство |
| --- | --- | --- | --- |
| R2 (вложенное восстановление фокуса из навигационных хостов; Compose `restoreRowBack`) | **DOM:** `VirtualList` при `focusin` во вложенном списке записывает цель в `recordDomNestedFocus(entry.id, …)`; `createBrowserRouter.publish` (при возврате `next.index < active.index`) и `restoreRouteFocus` вызывают `restoreDomVirtualRowBack` без ручных вызовов хелпера (`packages/cli/src/ui-dom.ts`, `packages/runtime-web/src/router.ts`, `packages/runtime-web/src/virtual-list.ts`). **Compose:** `kilnUiVirtualList` прокидывает `LocalKilnVirtualListItem` (с цепочкой `parent`), `kilnUiNode` регистрирует `FocusRequester` активных контролов и при фокусе записывает `NestedVirtualFocusTarget` в `KilnVirtualListRegistry`; `KilnNavDisplay` в `NavEntry` автоматически вызывает `registry.restoreRowBack`, который ждёт монтирования внешнего/внутреннего списка и `FocusRequester` через `snapshotFlow` и переносит физический фокус (`KilnRouter.kt`, `KilnVirtualList.kt`, `KilnUi.kt`). | `packages/test-harness/ui.mjs` (`fixtures/web-app/src/ui.tsx`), `Kiln08bParityTest.r2_nestedVirtualRowBackRestoresPhysicalFocusViaNavDisplay` | Реальный `router.navigate("/details")` → `router.back()` на обеих целях возвращает физический фокус на `r2-c4` (`document.activeElement.id === "r2-c4"` в Chromium; `assertIsFocused()` в Compose). |
| R4 (эффект после смены prop на другой сигнал с тем же значением) | В `EffectNode.recheckIfChanged()` (`KilnUiReactive.kt:290–311`) при пробе `compute()` подключён сборщик зависимостей `depCollector.set(nextDeps)`, и `deps = nextDeps` обновляется даже при `equal(probe, lastValue)`, без лишнего перезапуска `apply`. | `Kiln08bParityTest.r4_effectTracksNewSignalAfterPropSwitchWithSameValue` | Смена prop с сигнала `first=0` на `second=0`, затем `setSecond(1)` + `kilnUi_flush()` дают журнал `[0, 1]`. |
| R6 (последовательные `await kilnFetch` в одном query callback) | В `packages/runtime-web/src/data.ts` `withActiveKilnSignal` держит сигнал в стеке `activeSignals` до завершения возвращённого Promise (синхронные вызовы по-прежнему снимают сигнал в `finally`), а `kilnFetch`/`kilnInvoke` восстанавливают `resumedSignal` перед возвратом в продолжение `await` для изоляции конкурентных запросов. В `kilnInvoke` исправлено использование `effectiveSignal` вместо сырого `signal`. | `packages/runtime-web/test/data.test.ts` (`R6: sequential await kilnFetch calls in one query callback all receive and observe AbortSignal`) | Оба последовательных `await kilnFetch` в одном `queryFn` получают один и тот же `AbortSignal`; `sub.unsubscribe()` отменяет второй запрос и закрывает соединение на сервере. |
| R7 (компенсация якоря при вставке в начало прокрученного ряда на максимуме прокрутки) | **DOM:** в `packages/cli/src/ui-dom.ts` запись `scrollLeft`/`scrollTop` перенесена из синхронного вызова до `bump()` в отложенный `pendingScrollOffset`, применяемый в `queueMicrotask` из эффекта `snap()` уже после обновления DOM-разделителей (`beforeSpacer`/`afterSpacer`). **Compose:** добавлен живой тест вставки в начало прокрученного `kilnUiVirtualList`. | `packages/test-harness/ui.mjs` (`r7Prepend`), `Kiln08bParityTest.r7_composeVirtualListPreservesAnchorOnPrepend` | DOM: 20×100 px, viewport 200 px, `overflowAnchor: "none"`, `scrollLeft=1800` → вставка в начало → после 2 кадров `scrollLeft === 1900`, `scrollWidth === 2100`. Compose: якорь остаётся на `i18` (индекс 19). |
| R9 / N3 (отсутствие обязательных входов визуальных тестов Chromium) | В `RoborazziVisualGoldenTest.kt` убраны условные `if (file.isFile)` для `chromium-scenario-rects.json` и всех трёх `chromium-{catalog,details,home}.png`: добавлены обязательные `requireChromiumRects` и `requireChromiumPng`. | `RoborazziVisualGoldenTest.captureAndVerifyCompiledScreensWithRoborazzi`, `RoborazziVisualGoldenTest.captureAndVerifyCompiledHomePosterWithRoborazzi` | Удаление `chromium-scenario-rects.json` и `chromium-*.png` валит оба теста (M-N3, exit 1). |
| F2 / N1 (поздняя регистрация `onCleanup` в Compose) | В `KilnUiOwner` (`KilnUiReactive.kt:153–195`) бинарный флаг `composed` заменён подсчётом регистраций на сайт вызова (`registeredCounts` vs `passCounts`, сбрасываемых на `enter()` и в `SideEffect { owner.endPass() }`): повторные рекомпозиции не дублируют уже зарегистрированный cleanup, а поздняя первая регистрация (`register: false → true`) принимается и выполняется ровно один раз при размонтировании в порядке LIFO. | `Kiln08bParityTest.f2_r4_conditionalOwnerCleanupPreservedAcrossRecomposition`, `Kiln08bParityTest.n1_f2_lateOwnerCleanupRegistrationRunsOnceOnUnmount` | После `register=false → true → recomposition → unmount` тело регистрации выполнено 2 раза, cleanup вызван ровно 1 раз. |
| N2 (`focusKey` возвращает ключ только при реальном переносе DOM-фокуса) | В `packages/cli/src/ui-dom.ts` `tryFocusElement` проверяет `document.activeElement === el \|\| el.contains(document.activeElement)`; `focusExactKey` и `DomVirtualListHandle.focusKey` возвращают ключ только при фактическом переносе DOM-фокуса (для отключённой кнопки — `null`). `restoreDomVirtualRowBack` (`virtual-list.ts`) при `null` переходит к ближайшему фокусируемому соседу с `itemRestored: false` или возвращает `focusedKey: null`. | `packages/test-harness/ui.mjs` (`n2`, `nestedDisabledFallbackActive`, `nestedDisabledResult`) | В живом ряду с фокусом на `0` вызов `focusKey("1")` для отключённой кнопки возвращает `null`, фокус остаётся на `n2-btn-0`; во вложенном ряду при отключённой `r2-c4` восстановление переводит реальный фокус на соседа (`itemRestored=false`, `focusedKey !== "c4"`). |
| N4 (сравнение размеров кадров до вычисления pixel diff) | В `RoborazziVisualGoldenTest.pixelDiffAndWriteMap` добавлена обязательная проверка `a.width == b.width && a.height == b.height && a.width > 0 && a.height > 0` до расчёта diff. При первом прогоне проверка выявила реальное несовпадение `compose-home.png` (960×168 vs `chromium-home.png` 960×540): `Screen_Home` в тесте обёрнут в `Box(Modifier.fillMaxSize().background(Color.White))`, эталон `compose-home.png` перезаписан в 960×540 (diff 0,03 %). | `RoborazziVisualGoldenTest.captureAndVerifyCompiledHomePosterWithRoborazzi`, `RoborazziVisualGoldenTest.captureAndVerifyCompiledScreensWithRoborazzi` | Все три пары имеют строгий размер 960×540; подмена `chromium-home.png` на 1×1 PNG немедленно падает (M-N4, exit 1). |

## 2. Мутации (9/9 пойманы в рантайме, exit ≠ 0)

Каждая мутация применялась отдельно и откатывалась после прогона.

| ID | Мутация | Проверка | Exit / время | Свидетельство |
| --- | --- | --- | ---: | --- |
| M-R6 | В `packages/runtime-web/src/data.ts` снятие сигнала в `withActiveKilnSignal` выполняется синхронно даже для Promise | `node --test packages/runtime-web/test/data.test.ts` | 1 / 0,23 с | `second kilnFetch after await must receive AbortSignal` |
| M-R2-DOM | Отключён вызов `restoreDomVirtualRowBack` в `packages/runtime-web/src/router.ts` | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` | 1 / 2,35 с | `AssertionError: '' !== 'r2-c4'` |
| M-N2 | `tryFocusElement` в `packages/cli/src/ui-dom.ts` возвращает `true` без проверки `document.activeElement` | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` | 1 / 2,13 с | `probes.n2` падает (`disabledResult` стал `"1"` вместо `null`) |
| M-R7 | В `packages/cli/src/ui-dom.ts` `applyScrollOffset(target)` вызывается синхронно до обновления DOM-разделителей | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` | 1 / 1,73 с | `actual: { scrollLeft: 1800, scrollWidth: 2100 }, expected: { scrollLeft: 1900, scrollWidth: 2100 }` |
| M-N1 | В `KilnUiReactive.kt` отключена поздняя регистрация cleanup в `KilnUiOwner.register` | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*Kiln08bParityTest.n1_f2*'` | 1 / 20,95 с | `n1_f2_lateOwnerCleanupRegistrationRunsOnceOnUnmount FAILED` (`AssertionError`) |
| M-R4 | В `KilnUiReactive.kt` удалено `deps = nextDeps` в `EffectNode.recheckIfChanged()` | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*Kiln08bParityTest.r4_effectTracksNewSignal*'` | 1 / 14,78 с | `r4_effectTracksNewSignalAfterPropSwitchWithSameValue FAILED` (`AssertionError`) |
| M-R2-Compose | В `KilnRouter.kt` (`KilnNavDisplay`) отключён вызов `registry.restoreRowBack` | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*Kiln08bParityTest.r2_nestedVirtualRowBack*'` | 1 / 18,79 с | `r2_nestedVirtualRowBackRestoresPhysicalFocusViaNavDisplay FAILED` (`ComposeTimeoutException`) |
| M-N3 | Удалены `docs/evidence/kiln-08b/chromium-scenario-rects.json` и все три `chromium-*.png` | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*RoborazziVisualGoldenTest'` | 1 / 14,20 с | Оба визуальных теста упали на `requireChromiumRects` (`RoborazziVisualGoldenTest.kt:73`) |
| M-N4 | `docs/evidence/kiln-08b/chromium-home.png` подменён на 1×1 PNG | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*RoborazziVisualGoldenTest.captureAndVerifyCompiledHomePosterWithRoborazzi'` | 1 / 10,34 с | `captureAndVerifyCompiledHomePosterWithRoborazzi FAILED` на проверке размеров кадра (`RoborazziVisualGoldenTest.kt:88`) |

## 3. Прогоны на финальном состоянии ветки (после слияния `main` / KILN-02b)

Окружение: Node 24.15.0, pnpm 12.5.1, JDK 21, Gradle 9.9.1, Chromium 145.0.7632.6 (`PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright`).

| Команда | Exit | Время | Ключевой вывод |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 0,02 с | `Lockfile is up to date` |
| `pnpm typecheck` | 0 | 0,10 с | `tsrs -p tsconfig.json` |
| `pnpm test` | 0 | 4,72 с | `tests 86, pass 86, fail 0` |
| `pnpm --dir packages/logic run test:diff` | 0 | 20,39 с | `tests 6, pass 6, fail 0` |
| `./gradlew -p packages/runtime-compose test --no-daemon --rerun-tasks` | 0 | 38,00 с | Все 50 Compose-тестов зелёные (`FocusScenarioTest` 25 сценариев, `FocusPaintTest`, `Kiln08bParityTest`, `RoborazziVisualGoldenTest`: Catalog 0,93 %, Details 0,23 %, Home 0,03 %, 14/3/1 боксов ≤ ±4,0 dp) |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | 0 | 4,16 с | `Verified 108 cases with Chromium 145.0.7632.6` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 0 | 1,05 с | `Verified 25 focus scenarios with Chromium 145.0.7632.6` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 2,49 с | Переводы, маршруты, Back, контекст |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` | 0 | 1,81 с | `UI trace: DOM equals shared fixture` + R1/R2/R3/R5b/R6/R7/N2, 0 `STRICT_READ_UNTRACKED` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness scenario` | 0 | 2,46 с | `Catalog + InfiniteQuery + Translations + Details + Back Focus + Cancel + Home + 0 STRICT_READ_UNTRACKED OK` |
| `./gradlew -p fixtures/android-app assembleDebug --no-daemon` | 0 | 23,78 с | `BUILD SUCCESSFUL` |
| `pnpm --dir fixtures/web-app build` | 0 | 0,79 с | `built in 603ms` |
| `python3 tools/check-spec.py` | 0 | 0,06 с | `spec: OK (96 CSS-свойств, 22 CSS-фикстур, 60 диагностик, 25 сценариев фокуса)` |
| `python3 tools/check-privacy.py` | 0 | — | Запускается последним шагом по готовому отчёту |

## 4. Что не проверено и заметки

- Эмулятор и физические ТВ не запускались (все закрываемые находки воспроизводятся и проверяются в Chromium + Robolectric NATIVE).
- Ветка `main` (включая KILN-02b с 25 сценариями фокуса) слита без конфликтов; `focus` и `FocusScenarioTest` прошли.

## 5. Изменённые файлы

- `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/{KilnRouter,KilnUi,KilnUiReactive,KilnVirtualList}.kt`
- `packages/runtime-compose/src/test/kotlin/app/kiln/runtime/{Kiln08bParityTest,RoborazziVisualGoldenTest}.kt`
- `packages/runtime-web/src/{data,router,virtual-list}.ts`, `packages/runtime-web/test/data.test.ts`
- `packages/cli/src/ui-dom.ts`, `packages/cli/test/golden/ui/ui-primitives.mjs`
- `fixtures/web-app/src/ui.tsx`, `packages/test-harness/ui.mjs`
- `docs/evidence/kiln-08b/{compose-home,diff-home}.png`
- `docs/reviews/KILN-08d.md`
