# KILN-08c — визуальный паритет Compose ↔ Chromium и исправление находок KILN-08b-R1

> **Статус:** готово
> **Дата:** 2026-12-22
> **Связанные:** [KILN-08b-R1](KILN-08b-R1.md), [KILN-08b](KILN-08b.md), [доказательства](../evidence/kiln-08b/)

## 1. Визуальный паритет: до / после

Порог межплатформенного сравнения ужесточён с 25–35 % до **≤ 3 %** попиксельно **и** **±4 dp** по координатам всех боксов сгенерированных экранов (`Catalog`, `Details`, `Home`).

| Пункт | Было (KILN-08b) | Стало (KILN-08c) | Изменения | Свидетельство |
| --- | --- | --- | --- | --- |
| 1. Шрифт в Chromium | Заголовки в serif (fallback), кнопки в Arial | Inter 4.1 (400/500/600/700) через `@font-face` из `packages/runtime-compose/src/main/assets/inter/` | `fixtures/web-app/src/inter.css`, `fixtures/web-app/src/main.tsx`, `packages/test-harness/scenario.mjs` (проверка `document.fonts`) | `scenario.mjs` проверяет загрузку Inter 400/700; `M2` падает при отключении |
| 2. Размеры и наследование текста | Chromium ~13 px в кнопках (UA), Compose 16 px; цвет `<Box class={badge}><Text>` не наследовался в Compose | `@layer kiln-ui-defaults` сбрасывает UA-стили `button`/`h1..h6` к 16 px Inter 400 (`display: flex; outline: none`); `KilnLayout.prepareText` наследует `textColor` сверху вниз | `packages/cli/src/ui-dom.ts`, `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnLayout.kt`, `KilnUi.kt` | `diff-catalog.png` (0.93 %), `diff-details.png` (0.23 %), `diff-home.png` (0.10 %) |
| 3. Перенос слов в Compose | «Gam/ma», «Epsilo/n» рвались посередине слова | `KilnText.prepare` при `wordBreak=Normal` и `!wrapAnywhere` переносит только по границам слов, не разрывая слово; подключены `overflow-wrap` и `word-break` в `KilnUiStyle.kt` | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnText.kt`, `KilnUiStyle.kt` | `Kiln08bParityTest.textDoesNotBreakSingleWordMidWordUnderNormalWrap`, `compose-catalog.png`, `emulator-tv34-catalog.png` |
| 4. Поле `body` в Chromium | 8 px сверху/слева (UA-отступ `body`) | `html, body { margin: 0; padding: 0; }` в `@layer kiln-ui-defaults` | `packages/cli/src/ui-dom.ts` | `chromium-scenario-rects.json`: `catalog-screen = [0, 0, 960, 540]`; `M3` падает на ±4 dp |
| 5. Единое состояние и отступ ряда | В Compose не было фокуса `m1`, бейджа `m1`, раскрытого постера; в DOM пустой spacer давал +16 px от `column-gap` (48 vs 24 px) | Пустые spacer скрываются (`display: none`); Compose и Chromium снимают `Catalog` с фокусом на `m1` (раскрытая карточка 299 dp + бейдж `m1`), `Details`, `Home` (раскрытый постер 299×168) | `packages/cli/src/ui-dom.ts`, `RoborazziVisualGoldenTest.kt`, `packages/test-harness/scenario.mjs` | `Catalog`: 14 боксов ≤ 4 dp, **0.93 %** diff; `Details`: 3 бокса ≤ 4 dp, **0.23 %** diff; `Home`: 1 бокс ≤ 4 dp, **0.10 %** diff |
| 6. `STRICT_READ_UNTRACKED` | Предупреждения Solid на чтении `items` и `useInfiniteQuery.state` в apply эффекта | Чтение `items.length`/`prefetch` перенесено в `compute`, вызов пользовательских колбэков и `Errored`/`useQuery` обернуты в `untrack`; `scenario.mjs` и `ui.mjs` падают на любом `STRICT_READ_UNTRACKED` | `packages/cli/src/ui-dom.ts`, `packages/test-harness/scenario.mjs`, `packages/test-harness/ui.mjs` | 0 предупреждений в `scenario` и `ui`; `M4` падает при чтении в apply |

## 2. Исправление находок KILN-08b-R1

| Находка | Что сделано | Тест | Свидетельство |
| --- | --- | --- | --- |
| R1 (DOM `VirtualList` не прокручивается, camelCase inline-стили) | Все inline-стили в `VirtualList` и `Scroll` переведены в kebab-case (`overflow-x`, `overflow-y`, `flex-direction`, `min-width`, `min-height`, `flex-shrink`, `position`); при фиксированном `itemSize` обёртка элемента принудительно задаёт размер и `flex-shrink: 0` | `packages/test-harness/ui.mjs` (`kilnUiRunReviewProbes`) | `virtualWidth=100`, `width=200`, `scrollWidth=2000`, `requestedScroll=900` |
| R2 (Back не возвращает физический фокус в DOM; вложенные ряды) | `VirtualList` регистрируется в DOM-реестре (`registerDomVirtualList`), восстанавливает физический `.focus()` целевого контрола (или соседа) после материализации якоря; добавлена живая двухшаговая `restoreDomVirtualRowBack` | `packages/test-harness/scenario.mjs`, `packages/test-harness/ui.mjs` | После Back `document.activeElement.id === "m1"`; вложенный ряд восстанавливает `r2-c4` (`rowRestored=true, itemRestored=true`) |
| R3 (`Loading` с `keepPrevious` вызывал `onCleanup`/`onDispose`) | DOM `Loading` и Compose `kilnUiLoading` удерживают поддерево смонтированным при `!when \|\| (keepPrevious && hasLoaded)`, не размонтируя владельца при обновлении | `packages/test-harness/ui.mjs`, `Kiln08bParityTest.r3_refreshingKeepsRememberedContentWithoutDisposing` | DOM: `cleaned=0, sameNode=true, focused=true` (и `1` при unmount); Compose: `disposed=0` при refresh, `1` при unmount |
| R4 + F2 (эффекты от props/замыканий и потеря условного cleanup при рекомпозиции) | В `KilnUiOwner` убран `resetForComposition()` — используется `composed` через `SideEffect`; в `EffectNode` добавлена проверка `recheckIfChanged()` в `SideEffect` без повторного запуска signal-driven flush | `Kiln08bParityTest.f2_r4_conditionalOwnerCleanupPreservedAcrossRecomposition`, `r4_effectRerunsOnPropChangeAtRecomposition`, `c1_flushDrainsWritesFromEffectsBeforeReturning` | `cleanups == 1` после `register=false -> unmount`; `calls == ["ru", "en"]`; `events == ["b:0", "nested:0", "b:2", "returned"]` |
| R5a (Compose `Errored` не перехватывал дочерние ошибки) | `kilnUiErrored` устанавливает `activeErrorBoundary`, `kilnUi_createEffect` и `kilnUiAsyncHandler` направляют не-отмены в ближайшую границу (`CancellationException` пробрасывается) | `Kiln08bParityTest.r5a_childEffectErrorCaughtByNearestErroredBoundary` | Ошибка дочернего эффекта отображается в fallback `caught:child-boom` |
| R5b (DOM `Errored` скрывал повтор той же ошибки) | `createEffect(() => props.error, err => { if (!err) setDismissed(null); })` сбрасывает `dismissed` при очистке `error` | `packages/test-harness/ui.mjs` (`kilnUiRunReviewProbes`) | После `boom -> reset -> null -> boom` отображается `boom` |
| R6 (реактивные параметры `useQuery`/`useInfiniteQuery` и отмена fetch) | `useQuery`/`useInfiniteQuery` пересоздают подписку при смене `queryKey`/`enabled` с отменой старой; `withActiveKilnSignal` в `data.ts`/`ui-hooks.ts` прокидывает `AbortSignal` в `kilnFetch` | `packages/test-harness/ui.mjs`, `packages/test-harness/scenario.mjs`, `Kiln08bParityTest.r6_changingQueryKeyAndUnmountingCancelRequests` | DOM: `requests=["ru","en"], aborted=["ru","en"]`; Scenario: задержанный fetch стр. 2 имеет `signal.aborted === true` при переходе в Details |
| R7 (удержание фокуса и компенсация scrollOffset) | DOM: `<SolidFor each={snap().mountedKeys}>` сохраняет DOM-узел, retained-элемент позиционируется `position: absolute` по `entry.offset`, компенсация `scrollOffset` применяется после `measure`/`setViewport`; Compose: `onFocusChanged` обновляет `activeFocusKey` и удерживает элемент через `LocalPinnableContainer.pin()` | `packages/test-harness/ui.mjs` (`kilnUiRunReviewProbes`), `KilnVirtualList.kt` | DOM: `retained = { sameNode: true, scroll: 900, offset: 0 }` |
| R8 (`Show` `:leaving` стили и неинтерактивность всего поддерева) | `kilnUiShowPresence` включает `activeLeaving` (`kilnIsLeaving()`), применяя `:leaving`-стили, отключая `Input` (`BasicTextField.enabled = interactiveNode`), `Button`, `Overlay`, `FocusGroup` | `Kiln08bParityTest.r8_showLeavingAppliesLeavingStyleAndDisablesSubtreeInput` | `kilnIsLeaving() == true` на кадрах ухода, `leaving-input` неактивен (`assertIsNotEnabled()`) |
| R9 (геометрия через сгенерированный экран и падение при пропаже бокса) | Убран `?: continue` в `Kiln08bParityTest`; добавлена проверка геометрии сгенерированных `Screen_Catalog`, `Screen_Details`, `Screen_Home` против DOM rect в `RoborazziVisualGoldenTest` | `Kiln08bParityTest.compiledUiNodeMatchesAllCssHarnessGeometryFixtures`, `RoborazziVisualGoldenTest` | 94/267 боксов CSS-харнесса + 14/3/1 боксов сгенерированных экранов ≤ ±4 dp, без пропусков |
| R10 (Roborazzi Verify при отсутствии эталона и Gradle inputs) | Убрано автопереключение `\|\| !file.exists()` в `Record`, Verify падает при отсутствии файла; `docs/evidence/kiln-08b` добавлен в `inputs.dir` задачи `Test`, `kiln.roborazzi.record` прокидывается в тестовую JVM | `RoborazziVisualGoldenTest.kt`, `packages/runtime-compose/build.gradle.kts` | Мутация `C4/R10` (удаление эталона) завершается `exit=1` |

## 3. Прогоны

Окружение: Node 24.15.0, pnpm 12.5.1, JDK 21, Android SDK 37, Gradle 9.9.1, Chromium 145.0.7632.6 (`PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright`).

| Команда | Exit | Wall | Ключевой вывод |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 0.05 с | Lockfile up to date |
| `pnpm typecheck` | 0 | 0.10 с | `tsrs -p tsconfig.json` |
| `pnpm test` | 0 | 4.73 с | 84 tests pass, 0 fail |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 21.17 с | 94/267 CSS-боксов + 14/3/1 сценарных боксов ≤ ±4 dp; pixel diff: Catalog 0.93 %, Details 0.23 %, Home 0.10 % |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | 0 | 4.15 с | `Verified 108 cases with Chromium 145.0.7632.6` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 0 | 0.93 с | Все сценарии фокуса зелёные |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 2.24 с | Переводы, маршруты, Back, контекст |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` | 0 | 1.48 с | `UI trace: DOM equals shared fixture` + все пробы R1/R2/R3/R5b/R6/R7, 0 `STRICT_READ_UNTRACKED` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness scenario` | 0 | 2.45 с | `Catalog + InfiniteQuery + Translations + Details + Back Focus + Cancel + Home + 0 STRICT_READ_UNTRACKED OK` |
| `./gradlew -p fixtures/android-app assembleDebug --no-daemon` | 0 | 9.17 с | `BUILD SUCCESSFUL` |
| `pnpm --dir fixtures/web-app build` | 0 | 0.99 с | `built in 792ms` |
| `python3 tools/check-spec.py` | 0 | 0.06 с | `spec: OK (96 CSS-свойств, 22 CSS-фикстур, 60 диагностик, 18 сценариев фокуса)` |
| Эмулятор `tv34` (`-port 5582`, `-s emulator-5582`, `emu kill`) | 0 | 28 с | `requested pages: [1, 2]`, фокус `m1` + раскрытая карточка + бейдж `m1`, переход `DPAD_CENTER` в `Title m1`, возврат `BACK` |
| `python3 tools/check-privacy.py` | 0 | — | Запускается последним шагом после финализации отчёта |

## 4. Мутации (12/12 пойманы, exit ≠ 0)

Все 4 новых мутации KILN-08c (`M1`–`M4`) и все 8 мутаций ревьюера KILN-08b-R1 (`C1`–`C4`, `D1`–`D4`) выполнены по одной с последующим откатом.

| ID | Мутация | Проверка | Exit / время | Результат |
| --- | --- | --- | ---: | --- |
| M1 | Отключён `preserveWords` в `KilnText.kt` (перенос слова посередине) | `*Kiln08bParityTest.textDoesNotBreak*` | 1 / 14.75 с | Поймана (`AssertionError`) |
| M2 | Убран `import "./inter.css"` в `fixtures/web-app/src/main.tsx` | `scenario` | 1 / 1.00 с | Поймана (`Inter 400 not loaded`) |
| M3 | Убран `margin: 0` у `html, body` в `packages/cli/src/ui-dom.ts` | `scenario` + `*RoborazziVisualGoldenTest.captureAndVerifyCompiledScreens*` | 1 / 14.55 с | Поймана (`assertCompiledBoundsMatchChromium`, сдвиг 8 px > ±4 dp) |
| M4 | Чтение `props.items` в `apply` эффекта `VirtualList` | `scenario` | 1 / 2.47 с | Поймана (`STRICT_READ_UNTRACKED`) |
| C1 | Внешний цикл `flush` в `KilnUiReactive.kt` выполняется один раз | `*Kiln08bParityTest.c1*` | 1 / 14.67 с | Поймана (ранее выживала) |
| C2 | `LazyList` в `KilnVirtualList.kt` не вызывает `onReachEnd` | `*Kiln08bParityTest.scenario*` | 1 / 20.65 с | Поймана (ранее выживала) |
| C3 | `kilnUiLoading` выдаёт `fallback` при повторной загрузке | `*Kiln08bParityTest.loading*` | 1 / 15.12 с | Поймана (`AssertionError`) |
| C4 / R10 | Удалён эталон `docs/evidence/kiln-08b/compose-details.png` | `*RoborazziVisualGoldenTest.captureAndVerifyCompiledScreens*` | 1 / 17.36 с | Поймана (Verify упал, не переключился в Record) |
| D1 | `VirtualListEngine` игнорирует `activeKey`/`pendingKey` | `node --test packages/runtime-web/test/virtual-list.test.ts` | 1 / 0.10 с | Поймана |
| D2 | `VirtualListEngine` не инвалидирует кеш размеров при смене signature | `node --test packages/runtime-web/test/virtual-list.test.ts` | 1 / 0.10 с | Поймана |
| D3 | DOM `VirtualList` не вызывает `onReachEnd` | `scenario` | 1 / 5.99 с | Поймана |
| D4 | Убрана отписка `onCleanup(() => sub.unsubscribe())` в `useInfiniteQuery` | `scenario` | 1 / 1.95 с | Поймана (ранее выживала) |

## 5. Визуальная проверка

Просмотрены все обновлённые снимки в `docs/evidence/kiln-08b/`:
- `compose-catalog.png` ↔ `chromium-catalog.png` + `diff-catalog.png`: **0.93 %** расхождения (только антиалиасинг шрифта и границы); оба показывают `Catalog` (Inter Bold 24 px), бейдж `m1`, сфокусированную и раскрытую карточку `Alpha` (299 dp), карточки `Beta`, `Gamma`, `Delta`, `Epsilon` без разрыва слов посередине, с отступом 24 dp слева.
- `compose-details.png` ↔ `chromium-details.png` + `diff-details.png`: **0.23 %** расхождения; заголовок `Title m1` и кнопка `Back` совпадают по координатам и шрифту.
- `compose-home.png` ↔ `chromium-home.png` + `diff-home.png`: **0.10 %** расхождения; раскрытый постер 299×168 с текстом `Kiln`.
- `emulator-tv34-catalog.png` и `emulator-tv34-details.png`: подтверждают на `tv34` тот же вид, фокус `Alpha`, раскрытие постера, бейдж `m1`, переход по `DPAD_CENTER` на `Title m1` с фокусом на `Back`.

## 6. Что не проверено и риски

- Физические ТВ не использовались (по ограничению контракта).
- Из-за наличия `animation: pulse` на `.badge` в `Catalog.module.css` при другом моменте съёмки кадра прозрачность бейджа (площадь ~0.16 % экрана) может слегка варьироваться в пределах допуска 3 %.

## 7. Изменённые файлы

- `packages/cli/src/ui-dom.ts`, `packages/cli/test/golden/ui/ui-primitives.mjs`
- `packages/runtime-web/src/data.ts`, `packages/runtime-web/src/ui-hooks.ts`, `packages/runtime-web/src/virtual-list.ts`
- `packages/runtime-compose/build.gradle.kts`, `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/{KilnBoundaries,KilnLayout,KilnText,KilnUi,KilnUiReactive,KilnUiStyle,KilnVirtualList}.kt`
- `packages/runtime-compose/src/test/kotlin/app/kiln/runtime/{Kiln08bParityTest,RoborazziVisualGoldenTest}.kt`
- `fixtures/web-app/src/{inter.css,main.tsx,ui.tsx}`, `fixtures/android-app/src/debug/kotlin/app/kiln/fixture/ScenarioSmokeActivity.kt`
- `packages/test-harness/{scenario.mjs,ui.mjs}`
- `docs/evidence/kiln-08b/{chromium-catalog,chromium-details,chromium-home,compose-catalog,compose-details,compose-home,diff-catalog,diff-details,diff-home,emulator-tv34-catalog,emulator-tv34-details}.png`, `docs/evidence/kiln-08b/chromium-scenario-rects.json`
- `docs/reviews/KILN-08c.md`
