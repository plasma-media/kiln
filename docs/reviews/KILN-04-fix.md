# KILN-04-fix — исправления по ревью KILN-04-R1

> **Цель:** зафиксировать исправления находок 1–9 из [KILN-04-R1](KILN-04-R1.md), тесты, прогоны и мутационную проверку.
> **Статус:** выполнено
> **Обновлено:** 2026-12-21
> **Связанные:** [KILN-04-R1](KILN-04-R1.md), [CSS](../dev/css.md), [отрисовка](../dev/paint.md), [фокус](../dev/focus.md)

## 1. Находки → изменения → тесты

| № | Приоритет | Статус | Изменение | Тест / свидетельство |
| --- | --- | --- | --- | --- |
| 1 | P1 | выполнено | `packages/css-compiler/src/index.ts`: проверка `KCSS0008 (infinite-leaving)` выполняется по итоговому каскаду `cascade(module, { classes: [className], leaving: true, ... })` (с учётом `@media`, кроме `prefers-reduced-motion: reduce`); позиция указывает на `computed["animation-iteration-count"].span`. | Негативные фикстуры `spec/css/fixtures/bad-leaving-base-infinite.{css,json}` и `bad-leaving-infinite-count.{css,json}`, а также тест отмены и позиции в `packages/css-compiler/test/compiler.test.ts`. |
| 2 | P1 | выполнено | `packages/css-compiler/src/emit.ts`: для правил `:leaving` эмитируется `pointer-events: none;`. `packages/runtime-web/src/focus.ts` (`isLeaving`) и `dom-focus.ts` (`sync` / очистка): проставляют `data-kiln-leaving` и `style.pointerEvents = "none"` уходящему узлу. | Chromium-проба `verifyLeavingHitTest` в `packages/test-harness/focus/chromium.mjs`: клик по области уходящего CSS-оверлея и фокусного оверлея попадает в контрол под ним. |
| 3 | P1 | выполнено | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnFocusModifier.kt`: `focus.mount(id) { runCatching { requester.requestFocus() } }`, выделен `internal` перегруженный `kilnFocusTarget(focus, id, requester)`. Неподтверждённый запрос остаётся `pending` в `KilnFocus.request`. | `KilnFocusModifierTest.requestFocusOnDetachedTargetDoesNotThrowAndStaysPending` и `requestFocusCatchesIllegalStateExceptionAndStaysPending` под Robolectric. |
| 4 | P2 | выполнено | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnLayout.kt`: `remember` для `paint` (по `(paint, border, shadowCache)`) и `effects` (по `paint`), `KilnShadowCache` с `DisposableEffect` очистки. `KilnPaint.kt`: переиспользование `CachedShadow` по `ShadowCacheKey`, `recycle()` устаревших bitmap, ограничение размера (`MAX_SHADOW_BITMAP_DIM = 2048`, `MAX_SHADOW_BITMAP_PIXELS = 2_097_152`), устранено двойное расширение `inset` (`pad = 0f` для `inset`, внешний контур расширяется один раз на `blurPad`). | `ShadowAndTextCacheTest.shadowBitmapSurvivesSiblingRecompositionAndRecyclesOnChangeOrDispose` (счётчик `KilnShadowStats.bitmapCreations` не растёт при рекомпозиции соседа, растёт при смене стиля с `recycle` старого, освобождается при удалении) и `insetShadowDoesNotDoubleExpandAndHugeShadowIsBounded`. Все 108 эталонов `LayoutParityTest` без изменений. |
| 5 | P2 | выполнено | `packages/css-compiler/test/compiler.test.ts`: тест `cascade()` с `leaving: true` при одновременных `states: ["focus-visible", "hover"]`, проверяющий приоритет `:leaving` + `base` и пропуск интерактивных правил. | `leaving cascade skips interactive states and keeps base fallback` (убивает мутацию M2). |
| 6 | P2 | выполнено | `packages/runtime-compose/src/test/kotlin/app/kiln/runtime/FocusScenarioTest.kt`: зоны с `motionFrame` собираются через настоящий `FlexLayout` (`columnGap = 18.0`, `shrink = 0.0`) без ручного `shift`; в `FocusGroup` передаётся `zone.optBoolean("rtl")`. `spec/focus/scenario.schema.json`: добавлено поле `rtl`. Добавлен общий сценарий `spec/focus/scenarios/rtl-row.json`. | Все 18 сценариев фокуса (включая `poster-reflow` и `rtl-row`) проходят на Chromium и Compose. |
| 7 | P2 | выполнено | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnFocusModifier.kt`: hover на `PointerEventType.Enter` без требования `position != previousPosition`; нажатие принимается только от primary pointer и основной кнопки (`down.type == PointerType.Touch || currentEvent.buttons.isPrimaryPressed`). | `KilnFocusModifierTest.mouseHoverOnEnterAndOnlyPrimaryButtonActivates` под Robolectric. |
| 8 | P3 | выполнено | `packages/runtime-web/src/focus.ts`: добавлена проверка `!destination` при переходе по `group.edges[direction]` (как в `KilnFocus.kt:237`). Создан `packages/runtime-web/test/focus.test.ts`. | Тест гонки только по `revision` в `placed()` (убивает M7b) и тест `group.edges` на несуществующую зону. |
| 9 | P3 | выполнено | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnText.kt` и `KilnLayout.kt`: общие `FontFamily`, `FontFamily.Resolver` и `TextMeasurer` (`KilnTextEnvironment`) создаются один раз на дерево `KilnLayout`. В `TextStyle` передаётся `lineHeight` с `LineHeightStyle(Center, None)`; при совпадении базовых линий с `CssLineBox` в пределах 0,5 px многострочный текст рисуется одним `drawText(result)` (с откатом на построчный проход при расхождении). | `ShadowAndTextCacheTest.textEnvironmentIsSharedAcrossTreeAndMultiLineExplicitLineHeightUsesSinglePass` (1 окружение на 5 текстовых узлов, однопроходная отрисовка) + все 12 текстовых эталонов `LayoutParityTest` (включая `text-detail-title` 40/46). |
| 10 | — | выполнено | Точечно обновлены `docs/dev/css.md`, `docs/dev/paint.md`, `docs/dev/focus.md`; подготовлен этот отчёт. | `python3 tools/check-privacy.py` → 0. |

## 2. Прогоны (чистый shell `bash --noprofile --norc`)

Инструменты: Node `v24.15.0`, pnpm `12.5.1`, OpenJDK `21.0.13.1`, Gradle `9.9.1`, Chromium `145.0.7632.6`.

| Команда | Exit | Время, с | Ключевой вывод |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 0,087 | `Lockfile is up to date`, `Done in 74ms using pnpm v12.5.1` |
| `pnpm typecheck` | 0 | 0,145 | `tsrs -p tsconfig.json` без ошибок |
| `pnpm test` | 0 | 3,231 | `tests 46, pass 46, fail 0` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | 0 | 4,784 | `Verified 108 cases with Chromium 145.0.7632.6` (эталоны не менялись) |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 0 | 1,041 | 18 сценариев фокуса + 5 пиксельных проб канта + leaving hit-test |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 23,343 | `BUILD SUCCESSFUL`, 18 сценариев фокуса + 108 эталонов + `KilnFocusModifierTest` + `ShadowAndTextCacheTest` |
| `./gradlew -p packages/gradle-plugin test --no-daemon` | 0 | 68,291 | `BUILD SUCCESSFUL` |
| `./gradlew -p fixtures/android-app assembleDebug --no-daemon` | 0 | 19,319 | `BUILD SUCCESSFUL` |
| `pnpm --dir fixtures/web-app build` | 0 | 0,581 | `dist/assets/index-B_4BiCJV.js 25.66 kB`, `built in 276ms` |
| `python3 tools/check-spec.py` | 0 | 0,086 | `spec: OK (96 CSS-свойств, 22 CSS-фикстур, 22 диагностик, 18 сценариев фокуса)` |
| `pnpm -r why typescript` | 0 | 0,022 | пусто |
| `pnpm -r why lightningcss` | 0 | 0,122 | пусто |
| `python3 tools/check-privacy.py` | 0 | < 0,1 | выполняется последним шагом после финализации отчёта |

## 3. Мутации

Каждая мутация вносилась по одной и откатывалась через `git checkout -- <file>`.

| ID | Цель / файл | Мутация | Команда | Exit | Время, с | Результат |
| --- | --- | --- | --- | ---: | ---: | --- |
| M2 | CSS / `packages/css-compiler/src/model.ts` | Разрешить `context.states` при `context.leaving = true` | `node --test packages/css-compiler/test/compiler.test.ts` | 1 | 0,255 | Убита: `leaving cascade skips interactive states and keeps base fallback` |
| M7b | Web / `packages/runtime-web/src/focus.ts` | Убрать `pending.revision !== request.revision` в `placed()` | `node --test packages/runtime-web/test/focus.test.ts` | 1 | 0,132 | Убита: `placed() rejects a request whose revision does not match pending` |
| P1-1 | CSS / `packages/css-compiler/src/index.ts` | Отключить проверку `infinite-leaving` по итоговому каскаду | `node --test packages/css-compiler/test/compiler.test.ts` | 1 | 0,198 | Убита: упали `bad-leaving-base-infinite.json`, `bad-leaving-infinite-count.json` и unit-тест |
| P1-2a | DOM CSS / `packages/css-compiler/src/emit.ts` | Убрать `pointer-events: none;` у `:leaving` | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 1 | 4,102 | Убита: `verifyLeavingHitTest` (CSS-оверлей заблокировал клик) |
| P1-2b | DOM runtime / `packages/runtime-web/src/dom-focus.ts` | Убрать `element.style.pointerEvents = leaving ? "none" : ""` | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 1 | 0,968 | Убита: `verifyLeavingHitTest` (фокусный оверлей заблокировал клик) |
| P1-3 | Compose / `KilnFocusModifier.kt` | Убрать `runCatching` вокруг `requester.requestFocus()` | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.runtime.KilnFocusModifierTest --no-daemon` | 1 | 20,028 | Убита: `requestFocusCatchesIllegalStateExceptionAndStaysPending` (`IllegalStateException`) |
| P2-4 | Compose / `KilnLayout.kt` | Убрать `remember` вокруг `entry.node.paint?.modifier(...)` | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.runtime.ShadowAndTextCacheTest --no-daemon` | 1 | 17,040 | Убита: `shadowBitmapSurvivesSiblingRecompositionAndRecyclesOnChangeOrDispose` |

Примечание по P1-3: в Compose UI 1.12.1 (проверено через `javap -c` на `androidx.compose.ui.focus.FocusRequester`) пустой `FocusRequester` выводит `FocusRelatedWarning` и возвращает `false`, тогда как unattached-узел (`visitChildren called on an unattached node`) и `FocusRequester.Default`/`Cancel` бросают `IllegalStateException`. Поэтому `KilnFocusModifierTest` проверяет обе ветки: не прикреплённый узел (остаётся `pending`, затем подтверждается через `placed`) и перехват `IllegalStateException` через `runCatching`.

## 4. Ограничения и что не проверено

- Эмулятор и физические ТВ не использовались (по условиям задачи; аппаратные замеры GPU, `BlurMaskFilter`, PSS и рекомпозиций относятся к KILN-09).
- Новые зависимости не добавлялись; эталоны Chromium не перезаписывались.
- Ветки параллельной задачи KILN-05 не затрагивались; экспорты `packages/runtime-web/src/index.ts` не изменялись.

## 5. Изменённые файлы

- `packages/css-compiler/src/index.ts`, `packages/css-compiler/src/emit.ts`, `packages/css-compiler/test/compiler.test.ts`
- `spec/css/fixtures/bad-leaving-base-infinite.{css,json}`, `spec/css/fixtures/bad-leaving-infinite-count.{css,json}`
- `packages/runtime-web/src/focus.ts`, `packages/runtime-web/src/dom-focus.ts`, `packages/runtime-web/test/focus.test.ts`
- `packages/test-harness/focus/chromium.mjs`
- `spec/focus/scenario.schema.json`, `spec/focus/scenarios/rtl-row.json`
- `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/{KilnFocusModifier.kt,KilnLayout.kt,KilnPaint.kt,KilnText.kt}`
- `packages/runtime-compose/src/test/kotlin/app/kiln/runtime/{FocusScenarioTest.kt,KilnFocusModifierTest.kt,ShadowAndTextCacheTest.kt}`
- `docs/dev/{css.md,paint.md,focus.md}`, `docs/reviews/KILN-04-fix.md`
