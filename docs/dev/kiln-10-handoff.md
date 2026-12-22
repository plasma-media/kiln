# KILN-10 — Handoff

> **Цель:** точка передачи KILN-10 (статический Compose-эмиттер на штатных компонентах 1.13.1 и единый импорт `@plasma-media/kiln`).
> **Обновлено:** 2026-12-22
> **Связанные:** [проект](compose-emitter-v2.md), [расхождения](compose-differences.md), [KILN-11](../reviews/KILN-11.md)

## 1. Выполнено и закоммичено

1. **Единый импорт `@plasma-media/kiln` и диагностика `KFR0006`** (`5b380ab`): все экраны, фикстуры, `bench/ui-proto/kiln-home`, тесты и документация переведены; старые импорты диагностируются.
2. **Ограничения CSS, утверждённые владельцем**:
   - `KCSS0002` (`position: absolute` требует прямого `relative|absolute` родителя, `015d11f`).
   - `KCSS0014` (`error`, `#5` multi-grow + max/min), `KCSS0015` (`warning`, `#13` `overflow: hidden` shrink без `basis: 0`), `KCSS0016` (`error`, `#46` вложенный контейнер с детьми в `baseline`), `KCSS0017` (`error`, `#58` `z-index < 0` за фоном родителя) — добавлены в `spec/diagnostics.json`, `packages/frontend/src/index.ts` и `packages/frontend/test/frontend.test.ts` (каждая с падающим и проходящим тестом, `64f1cee`).
3. **Штатные API Compose 1.13.1 вместо собственного рантайма** (`db738f7` + текущее слияние `KILN-11`):
   - `KilnFlex.kt` удалён.
   - Тени: `Modifier.dropShadow` / `Modifier.innerShadow` + `KilnCornersShape` (`KilnPaint.kt`, `StockShadowAndTextParityTest.kt` — Δ=0/0/1 на 3 фикстурах).
   - Текст: `BasicText` + `KilnDefaultPlatformTextStyle` + `KilnDefaultLineHeightStyle` (`StockShadowAndTextParityTest.kt` — 12/12 ≤ 3 dp; 10/12 в 0 dp, 2 ненулевых: `text-hero-title` 1.00 dp, `text-detail-title` 3.00 dp).
   - Анимации: `KilnMotionV2.kt` поверх `Animatable`/`TargetBasedAnimation`/`tween`/`CubicBezierEasing` с сохранением CSS reversing shortening и `fill-mode: backwards` при `delay` (`MotionV2ParityTest.kt` — 14/14 фикстур `motion.fixtures.json`).
   - `VirtualList`: `KilnVirtualList` переведён на `LazyRow(..., cacheWindow = ...)` / `LazyColumn(..., cacheWindow = ...)` Compose 1.13.1.
   - `Input`: `KilnInput` переведён на `BasicTextField(state: TextFieldState)` с очередью эха и очисткой отклонённых значений (`KilnInputTest.kt` — 7 тестов).
4. **Статический Compose-эмиттер v2 (символьное правило A/B/C)** (`64f1cee` + обновление 1.13.1):
   - `packages/cli/src/compose-layout.ts`, `packages/cli/src/compose-styles.ts`, `packages/cli/src/ui-compose.ts`.
   - Прямые вызовы `Box`/`Row`/`Column`/`FlexBox`/`BasicText`/`KilnImageContent`/`KilnInput`/`KilnVirtualList`, `Ui_*` с прямыми параметрами и `modifier: Modifier = Modifier`, без `LayoutNode`/`KilnLayout`/`KilnUiRule`/`kilnUiNode`/`FlexLayout`, без `@OptIn(ExperimentalFlexBoxApi::class)`.
   - `#24` (`baseline` с `margin-bottom`) понижается в штатный `FlexBox` `alignSelf { it.measuredHeight - marginBottomPx }`.
   - Обновлены эталоны `packages/cli/test/golden/ui/Screen_*.kt`; пройдены `UiTraceTest`, `ContractsTest`, `Kiln08bParityTest`, `RoborazziVisualGoldenTest` (`home` 0.03%, `catalog` 0.93%, `details` 0.23% против Chromium), `pnpm typecheck`, `pnpm test` (108/108), `python3 tools/check-spec.py`.

## 2. Осталось сделать (в порядке приоритета)

1. **Прогон 59 + 6 реальных + 4 символьных кейсов через реально сгенерированный Kotlin (`CompiledLayoutParityTest.kt`):**
   - Доделать `packages/runtime-compose/scripts/generate-compiled-parity.mjs` (нормализовать `border-*-width/style` → `border-*: W solid #000` и обработать `direction: rtl` для `#41`) и подключить в `packages/runtime-compose/build.gradle.kts`.
   - Прогнать на Compose 1.13.1, убедиться: `>= 52/57` (с `#24` ожидается `53/57`), `phone-360`, `phone-411` и 6/6 реальных кейсов ≤ 4 dp, 3 новых символьных кейса проходят; подтвердить `#24` и обновить `docs/dev/compose-differences.md`.
2. **Release R8 сборка `bench/ui-proto/kiln-home` и регрессионные тесты производительности (шаг 4):**
   - `./gradlew -p bench/ui-proto/kiln-home assembleRelease --no-daemon`.
   - Тест числа рекомпозиций на сгенерированной `Screen_Home` (≤ 2 карточки + hero на перемещение фокуса), тест `0` intrinsics на Hero/Rows/PosterCards (без роста с глубиной), отчёты компилятора Compose (все `Screen_*` / `Ui_*` — `restartable skippable`, параметры `stable`).
3. **Удаление замещённого старого кода из `packages/runtime-compose/src/main` и миграция оставшихся тестов:**
   - Удалить `KilnLayout.kt`, `FlexLayout.kt`, `KilnUiStyle.kt`, `KilnText.kt`, `KilnMotion.kt`, `KilnAnimatedStyle.kt`, `kilnUiNode`/`kilnUiMount` из `KilnUi.kt`, `KilnShadowCache`/`CachedShadow`/`KilnShadowStats`/`LocalKilnShadowCache` из `KilnPaint.kt`.
   - Перевести оставшиеся старые тесты (`LayoutParityTest`, `MotionParityTest`, `ShadowAndTextCacheTest`, `FocusPaintTest`, `DeclarativeFocusGroupTest`, `FocusScenarioTest`, `KilnFocusModifierTest`, `MaskImageTest`, `KilnImageTest`) на API v2.
4. **Шаг 3 (визуальный паритет стенда `bench`) и шаг 5 (замеры на эмуляторе `tv34` `-port 5582`):**
   - Скриншоты `kiln-home` vs `reference-compose` в `docs/evidence/kiln-10/` с таблицей прямоугольников (±4 dp).
   - Release R8 `measure.py --home-only --runs 3 --warm-runs 2` с живыми картинками (`local/plasma-local.properties`, ключ не печатать/не логировать); цель: ≤ +15% от эталона по gfxinfo p95, KEY→FOCUS p95, холодному READY. Физические ТВ не трогать.
5. **Мутации (3–6 по Compose + компилятор), полная матрица проверок, отчёт `docs/reviews/KILN-10.md`, `python3 tools/check-privacy.py` последним, коммит, `worker_done`.**

## 3. Команды проверки текущего состояния

```bash
pnpm typecheck && pnpm test
python3 tools/check-spec.py
./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests 'app.kiln.runtime.KilnInputTest' --tests 'app.kiln.runtime.UiTraceTest' --tests 'app.kiln.runtime.ContractsTest' --tests 'app.kiln.runtime.Kiln08bParityTest' --tests 'app.kiln.runtime.RoborazziVisualGoldenTest' --tests 'app.kiln.runtime.MotionV2ParityTest' --tests 'app.kiln.runtime.StockShadowAndTextParityTest'
./gradlew -p bench/ui-proto/kiln-home assembleRelease --no-daemon
./gradlew -p fixtures/android-app assembleDebug --no-daemon
```

## 4. Известные проблемы / заметки

- В `packages/runtime-compose/scripts/generate-compiled-parity.mjs` ещё не нормализованы `border-*-width`/`border-*-style` → `border-*` и `direction: rtl` (`#41`, т. к. `direction` не входит в CSS-каталог — в Compose задаётся через `CompositionLocalProvider(LocalLayoutDirection provides Rtl)`).
- Старый рантайм (`KilnLayout.kt` и др.) временно сохранён до перевода оставшихся старых юнит-тестов, но сгенерированный код его уже не использует.
