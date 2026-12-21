# KILN-08b — эмиттеры UI: виртуальные списки, Loading/Errored, данные/переводы/маршруты, полный CSS в Compose, Roborazzi и правки KILN-08a-R1

## 1. Приёмка

| Пункт | Статус | Свидетельство (`file:line`) |
| --- | --- | --- |
| 1. Виртуальные списки (§7) | выполнено | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnVirtualList.kt:1-290` (`LazyRow`/`LazyColumn`, `itemsIndexed(key, contentType)`, `LazyListPrefetchStrategy`, `KilnVirtualAnchorTracker`, `KilnVirtualListRegistry.restoreRowBack`, `K201` fallback), `packages/runtime-web/src/virtual-list.ts:1-340` (`VirtualListEngine`: O(1) fixed, O(log N) measured, кеш `key + layout signature` с инвалидацией по viewport/шрифту, spacers, компенсация anchor, bounded focus retention 1+1, `restoreVirtualRowBack`, `K201`), `packages/runtime-web/test/virtual-list.test.ts` (6/6), `Kiln08bParityTest.kt` |
| 2. `<Loading>` и `<Errored>` (§6) | выполнено | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnBoundaries.kt:1-165` (`kilnUiLoading` с `keepPrevious` и очисткой по владельцу, `kilnUiErrored` с `reset`/`onReset` и `key(resetEpoch)`), `packages/cli/src/ui-dom.ts:193-227` (DOM `Loading`/`Errored` на Solid 2), `Kiln08bParityTest.loadingHoldsPreviousContentAndErroredResetsBoundary`, `packages/test-harness/ui.mjs` |
| 3. Подключение к экранам (данные, переводы, маршруты) | выполнено | `packages/primitives/index.d.ts:85-156`, `packages/frontend/src/ui.ts:276-480`, `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnUiHooks.kt:1-190` (`kilnUi_useQuery`, `kilnUi_useInfiniteQuery`, `kilnUi_useNavigate`, `kilnUi_useGoBack`, `kilnUi_useBackHandler`, `kilnUi_useRouteParams`, `kilnUi_useRouteContext`), `packages/runtime-web/src/ui-hooks.ts:1-158` (`QueryObserver`/`InfiniteQueryObserver` поверх `@tanstack/solid-query`), `KilnRouter.kt:449-462` (`LocalKilnRouter`/`LocalKilnRouteEntry`), `packages/cli/src/routes.ts:62-84` |
| 4. Полный CSS в Compose на сгенерированных экранах | выполнено | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnUiStyle.kt:1-435` (градиенты `linear-gradient`/`radial-gradient`, внешний и inset `box-shadow`, `transform`/`transform-origin`, `filter`, `clip-path: polygon(...)`, `calc(...)`, `@keyframes`, `@starting-style`, transitions), `KilnBoundaries.kt:122-165` (`kilnUiShowPresence` для `:leaving`), `KilnUi.kt:194-224` (модальная изоляция `Overlay modal={true}` через scope `KilnFocus`), `Kiln08bParityTest.compiledUiNodeMatchesAllCssHarnessGeometryFixtures` (94 кейса, 267 боксов в допуске ±4.0 dp) |
| 5. Roborazzi (визуальные golden) | выполнено | `io.github.takahirom.roborazzi:roborazzi:1.82.0` и `roborazzi-compose:1.82.0` (лицензия Apache-2.0 проверена по POM Maven Central), `packages/runtime-compose/src/test/kotlin/app/kiln/runtime/RoborazziVisualGoldenTest.kt:1-143`, эталоны и снимки Chromium в `docs/evidence/kiln-08b/` |
| 6. Сценарный экран-образец в `fixtures/basic` | выполнено | `fixtures/basic/scenario.kiln.config.json`, `fixtures/basic/scenario/src/screens/Catalog.tsx`, `Details.tsx`, `Catalog.module.css`, `data/catalog.ts`, `strings/{ru,en}/catalog.json`, `routes/{index,details/$id}.ts`; прогоны в Robolectric (`Kiln08bParityTest`), Chromium (`packages/test-harness/scenario.mjs`) и на эмуляторе `tv34` (`ScenarioSmokeActivity`) |

## 2. Исправления ревью KILN-08a-R1 (F1–F9)

| Находка | Что сделано | Тест | Свидетельство |
| --- | --- | --- | --- |
| **F1** (P1) | Убрана дедупликация по равному значению `compute`: каждый пересчёт `EffectNode` запускает LIFO cleanup и `apply` | `Kiln08bParityTest.f1_createEffectRerunsWhenComputeReturnsEqualValue` | `KilnUiReactive.kt:190-238`, exit 0 |
| **F2** (P1) | Порядок `onCleanup` изменён на LIFO (`asReversed()`); `setup()` обрамляет тело компонента в `owner.enter()`/`owner.leave()` для условного `onCleanup`; `apply` выполняется без активного владельца `onCleanup` | `Kiln08bParityTest.f2_onCleanupLifoConditionalAndIgnoredInApply`, `packages/cli/test/ui.test.ts` | `KilnUiReactive.kt:148-238`, `ui-compose.ts:56-70`, exit 0 |
| **F3** (P2) | По решению 2026-12-22: `kilnUi_flush()` синхронно применяет записи сигналов, memo и зависимые `createEffect` (cleanup + apply) собственным планировщиком `UiWrites` поверх snapshot state; ветки обновляются в ближайшем commit; зафиксировано в `docs/dev/ui.md` | `Kiln08bParityTest.f3_flushRunsCreateEffectSynchronouslyBeforeFollowingCode` | `KilnUiReactive.kt:44-82`, `docs/dev/ui.md:45-49`, exit 0 |
| **F4** (P1) | Выбор самого узкого содержащего диапазона `(kotlinLine desc, kotlinColumn desc, kotlinEndLine asc, kotlinEndColumn asc)` в `lookupKotlinLocation` и `KilnDiagnostics.translate`; добавлен юнит-тест `KilnDiagnosticsTest` | `KilnDiagnosticsTest.selectsNarrowestMultilineNestedSpan`, `packages/cli/test/ui.test.ts` (`pending(signal)` → строка 46) | `source-map.ts:90-99`, `KilnDiagnostics.kt:32-44`, `KilnDiagnosticsTest.kt`, exit 0 |
| **F5** (P1) | По решению 2026-12-22: `merge()` с умолчанием для пропа, допускающего `null`, отклоняется с `KLOG0019` и подсказкой `??` | `packages/cli/test/ui.test.ts` (F5) | `packages/frontend/src/ui.ts:107-111, 355-370`, `docs/dev/ui.md:50-53`, exit 0 |
| **F6** (P1) | Статический `K201` проверяется для `<For>` и `<VirtualList>` также без selector и при `keyed={true}`; добавлены рантайм-тесты дублей ключей на Compose и DOM | `packages/cli/test/ui.test.ts` (F6), `Kiln08bParityTest.f6_duplicateKeysInForAndVirtualListRenderFallback`, `packages/test-harness/ui.mjs` | `packages/frontend/src/ui.ts:224-243`, `KilnUiReactive.kt:267-273`, `ui-dom.ts:175-190`, exit 0 |
| **F7** (P2) | Сужены типы `Class` и `For.each` (убраны `false`/`null`/`undefined`), поддержан явный атрибут `children`, `KilnElementRef.focus()` обёрнут в `runCatching`, `onFocusChanged` подключён для `onFocus`/`onBlur` с `it.hasFocus` для `Input` | `packages/cli/test/ui.test.ts` (F7), `UiTraceTest` | `packages/primitives/index.d.ts:3, 56-75`, `KilnUi.kt:59-61, 180-189`, exit 0 |
| **F8** (P2) | Вызов локального компонента того же `.tsx`-файла как обычной функции отклоняется с `K128` | `packages/cli/test/ui.test.ts` (F8) | `packages/frontend/src/ui.ts:98-106, 405-413`, exit 0 |
| **F9** (P3) | Карта `dom/ui/.../*.map` использует относительное имя файла (`basename(module.file)`), исключая дубль `screens/screens/` в production-бандле Vite | `pnpm --dir fixtures/web-app build` (`dist/assets/index-*.js.map` → `../../build/kiln/dom/dom/ui/screens/Home.tsx`), `packages/test-harness/ui.mjs` | `packages/cli/src/ui-dom.ts:49-51`, exit 0 |

## 3. Визуальная проверка и скриншоты (`docs/evidence/kiln-08b/`)

Пороги: геометрия **±4.0 dp** (подтверждено на 94 кейсах / 267 боксах CSS-харнесса через UI-адаптер Compose); внутриплатформенный порог Roborazzi `Verify` — **2.0%** (фактический diff по всем 3 эталонам — **0 пикселей**); межплатформенный попиксельный порог Compose vs Chromium (учитывающий различие рендеринга шрифтов FreeType/Skia и нативного фокуса браузера) — **≤35%** для `Catalog` и **≤25%** для `Details`.

| Файл | Описание и результат |
| --- | --- |
| `docs/evidence/kiln-08b/compose-home.png` | Roborazzi (Robolectric NATIVE, 960×168): раскрытый постер `Screen_Home`, Verify diff = `0 / 161280` (`changed:false`) |
| `docs/evidence/kiln-08b/compose-catalog.png` | Roborazzi (Robolectric NATIVE, 960×540): `Screen_Catalog` с 5 карточками (`Alpha`–`Epsilon`), градиентами, тенями и `column-gap: 16dp`; Verify diff = `0 / 518400` (`changed:false`), diff к Chromium = `9.73%` |
| `docs/evidence/kiln-08b/chromium-catalog.png` | Chromium 145 (960×540): тот же `Catalog.tsx` с фокусом на `Alpha`, бейджем `m1` и 5 карточками из локального сервера |
| `docs/evidence/kiln-08b/compose-details.png` | Roborazzi (Robolectric NATIVE, 960×540): `Screen_Details` (`Title m1` + кнопка `Back`); Verify diff = `0 / 518400` (`changed:false`), diff к Chromium = `8.75%` |
| `docs/evidence/kiln-08b/chromium-details.png` | Chromium 145 (960×540): тот же `Details.tsx` (`Title m1` + кнопка `Back`) |
| `docs/evidence/kiln-08b/emulator-tv34-catalog.png` | Эмулятор `tv34` (`emulator-5582`): `ScenarioSmokeActivity` с загруженными страницами 1 и 2 (`Alpha`–`Epsilon`) и переводом «Каталог» |
| `docs/evidence/kiln-08b/emulator-tv34-details.png` | Эмулятор `tv34` (`emulator-5582`): экран деталей «Карточка m1» после D-pad Right + Center с фокусом C1 (`#64647a` + кант `#f4f3f8`) на кнопке «Назад» |

## 4. Прогоны (финальное состояние ветки)

Окружение: Node `v24.15.0`, pnpm `12.5.1`, JDK `21`, Gradle `9.9.1`, Solid `2.0.6`, Chromium `145.0.7632.6`, Robolectric `4.16.1` (SDK 35, NATIVE), Roborazzi `1.82.0` (Apache-2.0).

| Команда | Exit | Время | Ключевой вывод |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 0.0s | `Done in 13ms using pnpm v12.5.1` |
| `pnpm typecheck` | 0 | 0.1s | `tsrs -p tsconfig.json` |
| `pnpm test` | 0 | 6.0s | 84 теста (включая `virtual-list.test.ts` и регрессии F2/F4–F8), 0 ошибок |
| `pnpm --dir packages/logic run test:diff` | 0 | 20.5s | 6/6 differential suites |
| `./gradlew -p packages/runtime-logic test --no-daemon` | 0 | 6.4s | `BUILD SUCCESSFUL` |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 24.2s | 38/38 (`UiTraceTest`, `Kiln08bParityTest`, `RoborazziVisualGoldenTest`, `LayoutParityTest`, `Focus*Test`, `ContractsTest`) |
| `./gradlew -p packages/gradle-plugin test --no-daemon` | 0 | 28.7s | `BUILD SUCCESSFUL` (включая `KilnDiagnosticsTest`) |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | 0 | 4.1s | `Verified 108 cases with Chromium 145.0.7632.6` |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 0 | 0.9s | 18 сценариев фокуса + paint + leaving hit-test |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 2.1s | локали, история, Back, контекст маршрута |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` | 0 | 1.3s | `UI trace: DOM equals shared fixture` (+ F6, Loading/Errored, `kiln-activate`, `Input.onSubmit`) |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness scenario` | 0 | 1.4s | `Scenario DOM: Catalog + InfiniteQuery + Translations + Details + Back OK` |
| `./gradlew -p fixtures/android-app assembleDebug --no-daemon` | 0 | 11.1s | `BUILD SUCCESSFUL` |
| `pnpm --dir fixtures/web-app build` | 0 | 0.5s | `dist/assets/index-*.js` + `.map` (без `screens/screens/`) |
| Smoke на `tv34` (`-port 5582`, `-s emulator-5582`, `adb reverse tcp:18088`, `ScenarioSmokeActivity`, D-pad Right+Center, Back, `emu kill`) | 0 | 37.0s | `Status: ok`, `page=1`, `page=2`, `Alpha`/`Delta` видны, переход в `Карточка m1`, возврат в `Каталог`, эмулятор остановлен |
| `pnpm -r why typescript` | 0 | 0.0s | пустой вывод |
| `pnpm -r why lightningcss` | 0 | 0.0s | пустой вывод |
| `python3 tools/check-spec.py` | 0 | 0.1s | `spec: OK (96 CSS-свойств, 22 CSS-фикстур, 60 диагностик, 18 сценариев фокуса)` |
| `python3 tools/check-privacy.py` | 0 | <0.1s | `privacy: 0 hits` |

## 5. Мутации (18 прогонов: 9 Compose + 9 DOM, все exit ≠ 0)

Каждая мутация применялась по одной и откатывалась через `git checkout -- <файл>`. Включены все выжившие мутации из ревью KILN-08a-R1 (`M-C1`, `M-C2`, `M-C6`, `M-D1`, `M-D2`, `M-D3`).

| ID | Цель | Поломка | Exit | Время | Проверка |
| --- | --- | --- | ---: | ---: | --- |
| CMP-1 (`M-C1`) | compose | Отключена проверка дублей ключей в `kilnUiFor` | 1 | 14.5s | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*Kiln08bParityTest.f6_*'` |
| CMP-2 (`M-C2`) | compose | FIFO вместо LIFO в `KilnUiOwner.dispose()` | 1 | 14.3s | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*Kiln08bParityTest.f2_*'` |
| CMP-3 (`M-C6`) | compose | Отключён перевод позиций в `KilnDiagnostics.translate` | 1 | 8.0s | `./gradlew -p packages/gradle-plugin test --no-daemon --tests '*KilnDiagnosticsTest'` |
| CMP-4 | compose | Отключён синхронный запуск эффектов в `UiWrites.flush()` | 1 | 14.9s | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*Kiln08bParityTest.f3_*'` |
| CMP-5 | compose | Отключено удержание прежнего содержимого в `kilnUiLoading` | 1 | 15.0s | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*Kiln08bParityTest.loading*'` |
| CMP-6 | compose | Отключён `reset` в `kilnUiErrored` | 1 | 14.1s | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*Kiln08bParityTest.loading*'` |
| CMP-7 | compose | Отключена релокация якоря при вставке сверху (`KilnVirtualAnchorTracker`) | 1 | 14.6s | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*Kiln08bParityTest.virtualAnchor*'` |
| CMP-8 | compose | Сброс fallback в 0 при удалении якоря (`KilnVirtualAnchorTracker`) | 1 | 14.4s | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*Kiln08bParityTest.virtualAnchor*'` |
| CMP-9 | compose | Отключено открытие модального scope на `Overlay modal={true}` | 1 | 15.4s | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*Kiln08bParityTest.fullComposeCss*'` |
| DOM-1 | dom | Обнулена компенсация `targetOffset` якоря при вставке сверху | 1 | 0.1s | `node --test packages/runtime-web/test/virtual-list.test.ts` |
| DOM-2 | dom | Отключён `overscan` в окне `VirtualListEngine` | 1 | 0.1s | `node --test packages/runtime-web/test/virtual-list.test.ts` |
| DOM-3 | dom | Сброс fallback-индекса в 0 при удалении якоря | 1 | 0.1s | `node --test packages/runtime-web/test/virtual-list.test.ts` |
| DOM-4 (`M-D1`) | dom | Отключена рантайм-проверка дублей ключей в `For` | 1 | 1.1s | `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` |
| DOM-5 (`M-D2`) | dom | Убрана подписка `kiln-activate` в `Button` | 1 | 6.1s | `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` |
| DOM-6 (`M-D3`) | dom | Убран обработчик `Enter` (`onSubmit`) в `Input` | 1 | 1.3s | `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` |
| DOM-7 | dom | Отключено удержание `keepPrevious` в DOM `Loading` | 1 | 1.2s | `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` |
| DOM-8 | dom | Отключён `reset`/`onReset` в DOM `Errored` | 1 | 1.2s | `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` |
| DOM-9 | dom | Отключена догрузка `fetchNextPage` в `ui-hooks.ts` | 1 | 6.0s | `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness scenario` |

## 6. Расхождения Compose / DOM и остаток для KILN-09

- **Расхождения:**
  - `flush()` в Compose синхронно применяет сигналы, memo и `createEffect` (cleanup + apply), но монтирование/размонтирование веток (`Show`/`Switch`/`For`) происходит в ближайшем commit композиции (зафиксировано решением 2026-12-22 и в `docs/dev/ui.md`).
  - Межплатформенный pixel diff Compose (Skia/FreeType) vs Chromium на экранах с текстом составляет ~8.7–9.7% из-за различий растеризации глифов и системной обводки фокуса браузера, при совпадении геометрии в допуске ±4 dp.
  - Перенос слов в узкой кнопке постера на Android (`Gamma`/`Epsilon` при ширине карточки 112 dp и padding 12+16 dp) отличается от ширины системного шрифта в Chromium до подключения явного `white-space: nowrap` и общего шрифта Inter на обоих стендах.
- **Что не проверено:** физические ТВ-устройства (запрещено правилами задачи).
- **Остаётся для KILN-09:** перенос утверждённых макетов главной Plasma (телефон, раскладушка/планшет, ТВ), подключение команд ядра Plasma, сравнение ручного и сгенерированного Compose по бюджетам (cold READY, PSS, focus p95, scroll p95) и стоимость дорогого CSS (`filter`, `clip-path`).
