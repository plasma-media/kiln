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

5. **Прогон 59 + 6 реальных + 4 символьных кейсов через реально сгенерированный Kotlin (`CompiledLayoutParityTest.kt`):**
   - `packages/runtime-compose/scripts/generate-compiled-parity.mjs` компилирует все 59 кейсов раскладки + 6 реальных экранных кейсов + 4 символьных кейса через реальный компилятор `packages/cli` (Задача Gradle `generateCompiledParityTestSources`).
   - Итог на Compose 1.13.1: **53/57 валидных** ≤ 4 dp (52/53 ≤ 1 dp), `phone-360` 0.00 dp, `phone-411` 0.50 dp, **#24 baseline 0.00 dp**, **6/6 реальных** ≤ 1 dp, **4/4 символьных** ≤ 0.09 dp, 5/5 диагностических кейсов (`#5 KCSS0014`, `#37 KCSS0002`, `#46 KCSS0016`, `#51 KCSS0002`, `#58 KCSS0017`) пойманы компилятором; единственный промах — `#13` (`KCSS0015` warning, 60 dp). `docs/dev/compose-differences.md` обновлён.

6. **Release R8 сборка `bench/ui-proto/kiln-home`, исправление `stretchedH` для `hero-text`, отчёты компилятора Compose и регрессионные тесты производительности (шаг 4):**
   - `classifySymbolicMainAxis` исправлен для `position: absolute` и `Box`-родителей (`hero-text` → `Column`, `0` `FlexBox` на горячем пути Главной; единственный `FlexBox` на загруженной Главной — `rail` на глубине 1, `railItem` — `Row`).
   - `./gradlew -p bench/ui-proto/kiln-home assembleRelease --no-daemon` (R8 + lintVital) — `BUILD SUCCESSFUL`.
   - Compose compiler reports (`-PkilnComposeReports`): `Screen_Home`, `Ui_Home`, `Ui_PosterCard` — все `restartable skippable`, `knownUnstableArguments = 0`, `memoizedLambdas = 74/74`.
   - `HomePerformanceRegressionTest` (на реально сгенерированной `Screen_Home`): перемещение фокуса `r0i0→r0i1` и `r0i1→r0i2` перекомпоновывает ровно 2 карточки (`[r0i0, r0i1]` / `[r0i1, r0i2]`) + 1 hero (`totalEvents=4`, 0 лишних карточек, 0 кнопок рельса); `0` legacy-символов; `0` intrinsics на глубинах 1/3/5.

7. **Удаление замещённого старого рантайма и перевод всех юнит-тестов на v2:**
   - Удалены из `packages/runtime-compose/src/main`: `FlexLayout.kt`, `KilnLayout.kt`, `KilnUiStyle.kt`, `KilnText.kt`, `KilnMotion.kt`, `KilnAnimatedStyle.kt`, а также `kilnUiMount`/`kilnUiNode`/`KilnUiRule`/`kilnUiLoading`/`kilnUiErrored`/`kilnUiShowPresence`/`kilnUiVirtualList`/`kilnUiFor`/`KilnShadowCache`/`CachedShadow`/`KilnShadowStats`/`LocalKilnShadowCache`/`KilnPaint.modifier`.
   - Все тесты переведены на штатный Compose 1.13.1 API (`StockPaintParityTest` — 23/23 `paint-*` фикстур Δ ≤ 1, `StockShadowAndTextParityTest` — 12/12 текст + 3/3 тени, `MotionV2ParityTest` — 14/14, `CompiledLayoutParityTest` — 53/57 + 6/6 + 4/4, `HomePerformanceRegressionTest`, `FocusPaintTest`, `FocusScenarioTest`, `DeclarativeFocusGroupTest`, `KilnFocusModifierTest`, `KilnImageTest`, `MaskImageTest`, `Kiln08bParityTest`, `RoborazziVisualGoldenTest`, `KilnInputTest`, `ContractsTest`, `UiTraceTest`, `ProcessDeathRestoreTest`).
   - `./gradlew -p packages/runtime-compose test --no-daemon` — **67/67 PASS** (0 предупреждений об устаревших API); все 5 Playwright-наборов (`golden --check`, `focus`, `contracts`, `ui`, `scenario`) — PASS.

8. **Замеры на эмуляторе `tv34` (release R8, живые картинки TMDB 8×40) и визуальные скриншоты стенда `bench`:**
   - Скриншоты `docs/evidence/kiln-10/{reference,kiln,diff}-{r0i0,r2i0}.png` сняты на `emulator-5582` (`1920x1080`, `320dpi`). На `r0i0` расхождение пикселей **0.40%**, прямоугольники совпадают с точностью **0.0 dp**. На `r2i0` hero и горизонтальная геометрия карточек совпадают (**0.0 dp**), вертикальный сдвиг прокрутки `LazyColumn` на +11.0 dp (25.39% пикселей).
   - `measure.py --home-only --runs 3 --warm-runs 2`: `gfxinfo p95` **23 vs 21 мс (+9.5%)**, `SF latency p95` **16.9 vs 17.6 мс (-4.0%)**, `KEY→FOCUS p95` **31 vs 59 мс (-47.5%)**, тёплый `READY` **522 vs 472 мс (+10.6%)**, `PSS afterReady` **61 701 vs 62 962 КиБ (-2.0%)**, `PSS` циклы 1/10/20 **82 132 / 97 062 / 96 579 КиБ** (плато), холодный `READY` **739 vs 588 мс (+25.7%, `totalTimeMs` 249 vs 245 мс)**.

9. **Итоговый отчёт [`docs/reviews/KILN-10.md`](../reviews/KILN-10.md) готов**, `python3 tools/check-privacy.py` пройден.

10. **KILN-10b: варианты стилей** ([отчёт, раздел 8](../reviews/KILN-10.md#8-kiln-10b--варианты-стилей)): находки F1–F3 [ревью](../reviews/KILN-10-R1.md) закрыты. Один механизм `compose-variants.ts` + `compose-motion.ts`; новые проверки — сверка каталога, `CompiledVariantsParityTest`, `CompiledVariantsStateTest`. F4, F5, F6, R1, R2 — задача KILN-10c.

11. **KILN-10c** ([отчёт, раздел 9](../reviews/KILN-10.md#9-kiln-10c--ограниченный-родитель-корень-компонента-отрицательный-margin-рантайм)): закрыты F4, F5, R1, R2; F6 записан как отличие на решение; отрицательный `margin` там, где выражается штатно; `KCSS0018`; входы задач генерации Gradle. Нерешённое владельцем — [расхождения, раздел 5](compose-differences.md#5-записано-kiln-10b-ждёт-решения-владельца).

## 2. Осталось сделать (на стороне оркестратора)

- Приёмка на физическом ТВ (Google TV, 4K HDR), финальный прогон полной матрицы проверок и при необходимости мутационные проверки (пропущены по указанию оркестратора из-за лимита квоты).

## 3. Команды проверки текущего состояния

```bash
pnpm typecheck && pnpm test
python3 tools/check-spec.py
./gradlew -p packages/runtime-compose test --no-daemon
PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check
PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness variants --check
./gradlew -p bench/ui-proto/kiln-home assembleRelease --no-daemon
./gradlew -p fixtures/android-app assembleDebug --no-daemon
python3 tools/check-privacy.py
```

## 4. Известные проблемы / заметки

- Старый рантайм (`KilnLayout.kt`, `FlexLayout.kt`, `KilnUiStyle.kt`, `KilnText.kt`, `KilnMotion.kt`, `KilnAnimatedStyle.kt`, `KilnShadowCache`) полностью удалён; сгенерированный код и весь тестовый набор работают исключительно на штатном Compose 1.13.1.
- **Активные процессы:** `emulator-5582` (`tv34`) и сервер `serve.py` на порту `8765` **остановлены**.
- Холодный `READY home` на эмуляторе tv34 составил 739 мс (медиана) против 588 мс эталона (+25.7%, прогоны 798/739/665 vs 554/698/588 при одинаковом `totalTimeMs` 249 vs 245 мс). На `r2i0` вертикальная позиция `LazyColumn` ниже эталона на 11.0 dp (разница между Compose `BringIntoViewSpec` и явным `scrollToItem(focusRow)` в эталоне).
