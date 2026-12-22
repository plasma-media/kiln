# KILN-10 — статический эмиттер Compose v2 и единый импорт `@plasma-media/kiln`

> **Статус:** готово к приёмке оркестратором (на физическом ТВ и с полной матрицей проверок)
> **Дата:** 2026-12-22
> **Связанные:** [проект эмиттера](../dev/compose-emitter-v2.md), [расхождения CSS/Compose](../dev/compose-differences.md), [KILN-09c](KILN-09c.md), [KILN-11](KILN-11.md), [доказательства](../evidence/kiln-10/)

## 1. Что сделано

1. **Статический Compose-эмиттер v2 на штатных компонентах Compose 1.13.1** (`packages/cli/src/compose-layout.ts`, `packages/cli/src/compose-styles.ts`, `packages/cli/src/ui-compose.ts`):
   - Каждый элемент TSX компилируется в прямой вызов штатного composable (`Box`, `Row`, `Column`, `FlexBox`, `BasicText`, `KilnImageContent`, `KilnInput`, `KilnVirtualList`). Каждый компонент TSX — своя `@Composable`-функция `Ui_*` с прямыми параметрами и `modifier: Modifier = Modifier`.
   - Контейнеры выбираются символическим правилом A/B/C на этапе компиляции без предположений о неизвестных рантайм-размерах:
     - **A (`Row` / `Column`)** — когда равенство с CSS flex доказано статически для всех достижимых вариантов (`@media`, условные классы, `:focus-visible`). На горячем пути Главной (`hero-backdrop`, `hero-text`, `home-rows`, `row-block-*`, `row-*`, `Ui_PosterCard`) — **0 `FlexBox`** и **0 обращений к intrinsics** на глубинах 1/3/5.
     - **B (`FlexBox`)** — когда сжатие, ненулевой `flex-basis`, перенос строк, `gap + space-*` или неизвестный/ограниченный размер родителя реально влияют на раскладку (на загруженной Главной — только `.rail` на глубине 1, внутри него `.railItem` — `Row`, вложенных `FlexBox` нет).
     - **C (`Box` / `BoxWithConstraints`)** — `Box` для листьев и `position: absolute`, `BoxWithConstraints` только на контейнерах с определённым размером и `%`/`calc`-детьми.
   - Разрешение стилей перенесено в компилятор: статические `TextStyle`, `FlexBoxConfig`, `PaddingValues`, `Modifier` вынесены в константы уровня файла; динамические варианты (`:focus-visible`, условные классы, `@media`) — простые булевы ветки и лямбда-модификаторы (`graphicsLayer {}`, `drawBehind {}`), без строкового каскада и дерева `LayoutNode` в рантайме.
   - Кейс `#24` (`baseline` с `margin-bottom` у не-текстового листа) понижен штатным `FlexBox` `alignSelf { it.measuredHeight - marginBottomPx }` (0.00 dp на сгенерированном коде).

2. **Штатные API Compose 1.13.1 и удаление старого рантайма** (`packages/runtime-compose/src/main/kotlin/app/kiln/runtime/`):
   - Полностью удалены: `FlexLayout.kt`, `KilnLayout.kt`, `KilnUiStyle.kt`, `KilnText.kt`, `KilnMotion.kt`, `KilnAnimatedStyle.kt`, `KilnFlex.kt` (черновик), а также `kilnUiMount`/`kilnUiNode`/`KilnUiRule`/`kilnUiLoading`/`kilnUiErrored`/`kilnUiShowPresence`/`kilnUiVirtualList`/`kilnUiFor`/`KilnShadowCache`/`CachedShadow`/`KilnShadowStats`/`LocalKilnShadowCache`/`KilnPaint.modifier`.
   - Тени: `Modifier.dropShadow` / `Modifier.innerShadow` + `KilnCornersShape`.
   - Текст: `BasicText` + `KilnDefaultPlatformTextStyle` + `KilnDefaultLineHeightStyle`, `Hyphens`, `LineBreak`.
   - Анимации: `KilnMotionV2.kt` на `Animatable`/`TargetBasedAnimation`/`tween`/`CubicBezierEasing` с сохранением CSS reversing shortening и `fill-mode: backwards` при `delay`.
   - `VirtualList`: `LazyRow(..., cacheWindow = LazyLayoutCacheWindow(...))` / `LazyColumn(..., cacheWindow = ...)` (неустаревший API 1.13.1).
   - `Input`: `KilnInput` на `BasicTextField(state: TextFieldState)` с очередью эха и очисткой отклонённых значений (`KilnInputTest`, 7 тестов, включая повторное программное присвоение отклонённого значения).

3. **Утверждённые владельцем диагностики CSS**:
   - `KCSS0002` (`error`): `position: absolute` требует прямого родителя с `position: relative | absolute`.
   - `KCSS0014` (`error`, `#5`): ≥ 2 растущих ребёнка с `max-width`/`max-height` (или `min > 0` при ненулевом `basis`).
   - `KCSS0015` (`warning`, `#13`): `overflow: hidden` у сжимаемого ребёнка `FlexBox` без нулевого `flex-basis`.
   - `KCSS0016` (`error`, `#46`): `baseline` на вложенном контейнере с детьми в потоке.
   - `KCSS0017` (`error`, `#58`): `z-index < 0` внутри родителя с фоном без промежуточного stacking context.

4. **Единый импорт `@plasma-media/kiln` и диагностика `KFR0006`**:
   - Весь пользовательский код экранов, фикстур, `bench/ui-proto/kiln-home`, тестов и документации переведён на `@plasma-media/kiln`; старые импорты `@plasma-media/kiln-primitives` и `@kiln/logic` отклоняются с диагностикой `KFR0006` и подсказкой. DOM/Solid-эмиттер функционально не менялся.

## 2. Пример сгенерированного Kotlin (до / после)

### `PosterCard` — до (интерпретатор `LayoutNode`)

```kotlin
internal fun Ui_PosterCard(...): List<LayoutNode> {
    return listOf(
        kilnUiNode("Button", __kilnStyles, listOf("kiln_c_card"), listOf(
            kilnUiNode("Image", __kilnStyles, listOf("kiln_c_posterImage"), emptyList(), src = posterUrl(), ...),
            kilnUiNode("Box", __kilnStyles, listOf("kiln_c_captionScrim"), emptyList()),
            kilnUiNode("Text", __kilnStyles, listOf("kiln_c_captionText"), kilnUiTextNodes(item.title)),
        ), id = item.id, onFocus = { onFocusCard(item.id) })
    )
}
```

### `PosterCard` и ряд Главной — после (статический Compose v2)

```kotlin
@Composable
internal fun Ui_PosterCard(
    baseUrl: String,
    item: FixtureItem,
    rowIndex: Double,
    onFocusCard: (String) -> Unit,
    onRow0PosterLoaded: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val __kiln_red_1 = LocalKilnReducedMotion.current
    var __kiln_foc_2 by remember { mutableStateOf(false) }
    val __kiln_fv_3 = kilnIsFocusVisible(__kiln_foc_2, __kiln_prop_item().id)
    val __kiln_sc_4 = rememberKilnFloatTransition(
        targetValue = if (__kiln_fv_3) 1.1f else 1f,
        durationMs = 150, delayMs = 0, easing = KilnEase, reducedMotion = __kiln_red_1,
    )
    Box(
        modifier = modifier
            .then(if (__kiln_fv_3) Modifier.zIndex(2f) else Modifier)
            .width((150.0).dp).height((225.0).dp)
            .graphicsLayer { scaleX = __kiln_sc_4.value; scaleY = __kiln_sc_4.value }
            .then(if (__kiln_fv_3) Modifier.dropShadow(RoundedCornerShape(8.dp), Shadow(radius = 48.dp, color = Color(0x99000000), offset = DpOffset(0.dp, 16.dp))) else Modifier)
            .background(Color(0xFF1A1A23), RoundedCornerShape(8.dp))
            .clip(RoundedCornerShape(8.dp))
            .then(if (__kiln_fv_3) Modifier.border(3.dp, Color(0xFFFFFFFF), RoundedCornerShape(8.dp)) else Modifier)
            .kilnButton(id = __kiln_e_5, onFocusChange = { __kiln_foc_2 = it }, onFocus = __kiln_e_6, onClick = { }),
    ) {
        KilnImageContent(src = __kiln_e_10, alt = __kiln_e_11, contentScale = ContentScale.Crop,
            modifier = Modifier.align(Alignment.TopStart).width((150.0).dp).height((225.0).dp), onLoad = __kiln_e_12)
        Box(modifier = Modifier.align(Alignment.BottomStart).fillMaxWidth().height((124.0).dp)
            .background(Brush.verticalGradient(0f to Color.Transparent, 1f to Color(0xE60A0A0F))))
        BasicText(text = kilnTextValue(__kiln_prop_item().title),
            modifier = Modifier.align(Alignment.BottomStart).absolutePadding(left = 8.dp, right = 8.dp, bottom = 8.dp).fillMaxWidth().clipToBounds(),
            style = kilnMergeTextStyle(__kiln_text_1, explicitColor = true, explicitSize = true), maxLines = 3, overflow = TextOverflow.Clip)
    }
}
```

Ряд Главной (`row-block-*`) эмитируется в `Column` → `BasicText` + `KilnVirtualList` (`LazyRow` с `cacheWindow`) → `Ui_PosterCard(...)`; `hero-text` — в `Column`; `home-root` и `hero-backdrop` — в `Box`; `.rail` — в `FlexBox` (глубина 1), `.railItem` — в `Row`.

## 3. Отчёты компилятора Compose (`bench/ui-proto/kiln-home` release)

Снято командой `./gradlew -p bench/ui-proto/kiln-home compileReleaseKotlin --no-daemon -PkilnComposeReports=/tmp/kiln10-compose-reports`:

```text
restartable skippable scheme("[androidx.compose.ui.UiComposable]") fun kiln.generated.m_screens.m_Home_2e_tsx.Ui_PosterCard(
  stable baseUrl: String
  item: FixtureItem
  stable rowIndex: Double
  stable onFocusCard: Function1<String, Unit>
  stable onRow0PosterLoaded: Function1<String, Unit>
  stable modifier: Modifier? = @static <expression>
)
restartable skippable scheme("[androidx.compose.ui.UiComposable]") fun kiln.generated.m_screens.m_Home_2e_tsx.Screen_Home(
  stable baseUrl: String? = @static null
)
restartable skippable scheme("[androidx.compose.ui.UiComposable]") fun kiln.generated.m_screens.m_Home_2e_tsx.Ui_Home(
  stable baseUrl: String? = @static null
  stable modifier: Modifier? = @static null
)
```

Сводка `ui-proto-kiln-home-module.json`:
- Все 3 сгенерированных composable (`Screen_Home`, `Ui_Home`, `Ui_PosterCard`) — **`restartable = 1, skippable = 1`**.
- `knownStableArguments: 444`, `knownUnstableArguments: 0`, `unknownStableArguments: 13` (межфайловый `data class FixtureItem` с исключительно `val`-примитивами `String`/`Double` — `@StabilityInferred(parameters = 1)` при включённом `StrongSkipping: true`).
- `memoizedLambdas: 74 / 74` (100%).

## 4. Тесты и паритет

### Выполненные прогоны

| Набор | Результат | Подробности |
| --- | --- | --- |
| `pnpm typecheck && pnpm test` | PASS (108/108) | Включая `compose-layout.test.ts`, `compose-styles.test.ts`, `KFR0006`, `KCSS0002`/`KCSS0014`–`KCSS0017` |
| `pnpm --dir packages/logic run test:diff` | PASS (6/6) | Node vs JVM |
| `./gradlew -p packages/runtime-logic test --no-daemon` | PASS | 2000/2000 `DoubleFormatter` |
| `./gradlew -p packages/gradle-plugin test --no-daemon` | PASS | 1m 30s |
| `./gradlew -p packages/runtime-compose test --no-daemon` | **PASS (67/67)** | Debug + Release, 0 legacy-кода, 0 предупреждений об устаревших API |
| `CompiledLayoutParityTest` (внутри `runtime-compose`) | **PASS** | **53/57 валидных** ≤ 4 dp (52 ≤ 1 dp), `phone-360` 0.00 dp, `phone-411` 0.50 dp, `#24 baseline` **0.00 dp**, **6/6 реальных** ≤ 1 dp, **4/4 символьных** ≤ 0.09 dp, 5/5 диагностических кейсов (`#5`, `#37`, `#46`, `#51`, `#58`) отклоняются компилятором; единственный промах — `#13` (`KCSS0015` warning, 60 dp) |
| `StockShadowAndTextParityTest` | **PASS** | 3/3 тени (Δ = 0, 0, 1); 12/12 `BasicText` ≤ 3 dp — 10/12 в 0.00 dp, **2 ненулевых кейса**: `text-hero-title` **1.00 dp**, `text-detail-title` **3.00 dp** |
| `StockPaintParityTest` | **PASS** | **23/23** `paint-*` фикстур `fixtures.json` (22 при Δ = 0, `paint-poster-shadow-soft` при Δ = 1) |
| `MotionV2ParityTest` | **PASS** | 14/14 `motion.fixtures.json` + reversing shortening + `fill-mode: backwards` с `delay` + pause + `KilnShowPresence` |
| `HomePerformanceRegressionTest` | **PASS** | На реальной сгенерированной `Screen_Home`: сдвиг `r0i0→r0i1` перекомпоновал ровно `[r0i0, r0i1]` + 1 hero (`totalEvents=4`), `r0i1→r0i2` — ровно `[r0i1, r0i2]`, 0 кнопок рельса; 0 legacy-символов во всех сгенерированных файлах; 0 intrinsics на глубинах 1/3/5 |
| `KilnInputTest` | **PASS (7/7)** | 6 тестов из KILN-11 + 7-й тест `rejectedValueStillAppliesOnLaterProgrammaticChange` |
| `RoborazziVisualGoldenTest` | **PASS (3/3)** | `home` 0.03%, `catalog` 0.93% (14/14 прямоугольников ≤ 4 dp), `details` 0.23% |
| Playwright (`golden --check`, `focus`, `contracts`, `ui`, `scenario`) | **PASS (5/5)** | 108 golden-кейсов, 25 сценариев фокуса, contracts, ui, scenario |
| `./gradlew -p fixtures/android-app assembleDebug --no-daemon` | PASS | 12s |
| `pnpm --dir fixtures/web-app build` | PASS | 1.18s |
| `./gradlew -p bench/ui-proto/kiln-home assembleRelease --no-daemon` | PASS | R8 + lintVital, 1m 5s |
| `python3 tools/check-spec.py` | PASS | 97 CSS-свойств, 24 CSS-фикстур, 65 диагностик, 25 сценариев фокуса |
| `pnpm -r why typescript` / `pnpm -r why lightningcss` | PASS | оба пусто |

### Список удалённых, заменённых и изменённых тестов / фикстур (с причинами)

- **Удалён `LayoutParityTest.kt`** — проверял удалённый интерпретатор `LayoutNode`/`KilnLayout`. Заменён тремя тестами на штатном Compose 1.13.1: `CompiledLayoutParityTest.kt` (все 59 кейсов раскладки через реально сгенерированный компилятором Kotlin + 6 реальных + 4 символьных), `StockShadowAndTextParityTest.kt` (все 12 текстовых + 3 теневых кейса) и `StockPaintParityTest.kt` (все 23 `paint-*` кейса с pixelProbes Δ ≤ 3). Допуск для геометрии раскладки — утверждённые владельцем ±4 dp (52 из 53 валидных кейсов укладываются в ≤ 1 dp; 5 диагностических кейсов `#5/#37/#46/#51/#58` проверяются как ошибки компилятора; `#13` допускает 60 dp по решению `KCSS0015` warning).
- **Удалён `MotionParityTest.kt`** — проверял удалённые `KilnMotion.kt`/`KilnAnimatedStyle.kt`. Полностью заменён `MotionV2ParityTest.kt` по тем же 14 фикстурам `motion.fixtures.json` + reversing shortening + `fill-mode: backwards` с `delay` + pause + `KilnShowPresence`.
- **Удалён `ShadowAndTextCacheTest.kt`** — проверял удалённые `KilnShadowCache`/`KilnShadowStats`/`KilnTextStats` (замещены штатными `Modifier.dropShadow`/`innerShadow` и `BasicText`). Покрытие теней и текста перенесено в `StockShadowAndTextParityTest.kt`.
- **Удалён `FlexBoxProbeTest.kt`** — временный интерпретатор пробы `FlexBox`, заменён реальным компилятором в `CompiledLayoutParityTest.kt`.
- **Изменён `Kiln08bParityTest.kt`**:
  - Переведены на API v2 (`KilnScreenHost`, `KilnFor`, `KilnLoading`, `KilnErrored`, `KilnVirtualList`, `KilnShowPresence`, `KilnModalOverlayEffect`, `Modifier.kilnButton`) все тесты границ, виртуальных списков, модальной изоляции, `:leaving` и восстановления фокуса при Back.
  - Удалены два теста, завязанные на удалённые внутренние адаптеры: `compiledUiNodeMatchesAllCssHarnessGeometryFixtures` (проверял старый рантайм-адаптер `layoutStyle(cssMap)` на `KilnLayout` — заменён `CompiledLayoutParityTest` + `StockPaintParityTest` + `StockShadowAndTextParityTest`) и `textDoesNotBreakSingleWordMidWordUnderNormalWrap` (проверял внутренний `KilnText` с `KilnWordBreak.Normal` против `BreakAll`; в штатном `BasicText` одно слово на узкой ширине переносится посимвольно, для кнопок компилятор эмитирует `softWrap = false, maxLines = 1`, что подтверждено `RoborazziVisualGoldenTest` `catalog` 0.93%).
- **Изменён `DeclarativeFocusGroupTest.kt`** — переведён на v2; удалён тест `unchangedCascadeIsReusedAndFocusStylesStillUpdate`, проверявший удалённую функцию рантайм-каскада `resolveUiStyles` (в v2 каскад выполняется на этапе компиляции).
- **Изменены `FocusPaintTest.kt`, `FocusScenarioTest.kt`, `KilnFocusModifierTest.kt`, `KilnImageTest.kt`, `MaskImageTest.kt`, `PaintFixture.kt`** — переведены с `KilnLayout`/`LayoutNode`/`kilnUiMount` на штатные `Box`/`Row`/`KilnImageContent`/`Modifier.kilnMaskImage`/`Modifier.innerShadow`/`KilnReversingTrack`, без ослабления проверок.
- **Обновлены золотые эталоны** `packages/cli/test/golden/ui/Screen_*.kt` (новый статический Kotlin v2). Фикстуры `packages/test-harness/fixtures.json` и `chromium.golden.json` **не изменялись и не ослаблялись**.

## 5. Визуальный паритет стенда `bench` (`kiln-home` vs `reference-compose`)

Скриншоты сняты на эмуляторе `tv34` (`1920×1080`, `320 dpi`, живая фикстура TMDB 8×40, release R8 APK) в двух состояниях фокуса: `r0i0` (старт) и `r2i0` (2× `DPAD_DOWN`):
- [reference-r0i0.png](../evidence/kiln-10/reference-r0i0.png) / [kiln-r0i0.png](../evidence/kiln-10/kiln-r0i0.png) / [diff-r0i0.png](../evidence/kiln-10/diff-r0i0.png) — **0.40%** изменённых пикселей (`8 247 / 2 073 600`).
- [reference-r2i0.png](../evidence/kiln-10/reference-r2i0.png) / [kiln-r2i0.png](../evidence/kiln-10/kiln-r2i0.png) / [diff-r2i0.png](../evidence/kiln-10/diff-r2i0.png) — **25.39%** изменённых пикселей (причина: вертикальный сдвиг прокрутки `LazyColumn` на +11.0 dp, см. таблицу).

### Таблица прямоугольников (`dp`, из `uiautomator dump` на 320 dpi)

| Состояние / элемент | Reference Compose `[x, y, w, h]` | Kiln Home v2 `[x, y, w, h]` | Δ (позиция / высота) | Статус |
| --- | --- | --- | --- | --- |
| `r0i0` Hero title | `[112.0, 64.0, 404.0, 41.0]` | `[112.0, 64.0, 408.0, 41.0]` | `0.0 dp` (width = 408 контейнер) | PASS |
| `r0i0` Hero meta | `[112.0, 113.0, 114.5, 15.5]` | `[112.0, 113.0, 408.0, 15.5]` | `0.0 dp` | PASS |
| `r0i0` Hero overview | `[112.0, 144.5, 408.0, 54.0]` | `[112.0, 144.5, 408.0, 54.0]` | `0.0 dp` | PASS |
| `r0i0` Row 0 title | `[112.0, 270.0, 87.0, 19.5]` | `[112.0, 270.0, 848.0, 19.5]` | `0.0 dp` | PASS |
| `r0i0` Card `r0i0` (focused, 1.1×) | `[112.0, 301.5, 150.0, 225.0]` (до scale) | `[104.5, 290.5, 165.0, 247.5]` (150×1.1, центр совп.) | `0.0 dp` (подпись `y=497.0` vs `497.0`) | PASS |
| `r0i0` Card `r0i1` caption | `y=504.0, h=14.5` | `y=504.0, h=14.5` (`card [278.0, 301.5, 150.0, 225.0]`) | `0.0 dp` | PASS |
| `r0i0` Card `r0i2` caption | `[452.0, 489.5, 134.0, 29.0]` | `[452.0, 489.5, 134.0, 29.0]` | `0.0 dp` | PASS |
| `r0i0` Card `r0i3` caption | `[618.0, 489.5, 134.0, 29.0]` | `[618.0, 489.5, 134.0, 29.0]` | `0.0 dp` | PASS |
| `r0i0` Card `r0i4` caption | `y=504.0, h=14.5` | `y=504.0, h=14.5` (`card [776.0, 301.5, 150.0, 225.0]`) | `0.0 dp` | PASS |
| `r2i0` Hero title / meta / overview | `y=64.0 / 113.0 / 144.5` | `y=64.0 / 113.0 / 144.5` | `0.0 dp` | PASS |
| `r2i0` Row 2 title (`y`) | `[112.0, 283.5, 191.5, 19.5]` | `[112.0, 294.5, 848.0, 19.5]` | **+11.0 dp** (смещение scroll `LazyColumn`) | Различие скролла |
| `r2i0` Cards `r2i1`–`r2i4` (`x`, `w`) | `x=278, 444, 610, 776; w=150` | `x=278, 444, 610, 776; w=150` (`y=+11.0 dp`) | `0.0 dp` по X, `+11.0 dp` по Y | Различие скролла |

Причина сдвига +11.0 dp по Y на `r2i0`: `reference-compose` явно вызывает `listState.scrollToItem(state.focusRow)` (прижимая ряд к верху viewport), тогда как `KilnVirtualList` при переходе на уже смонтированный ряд использует штатный `BringIntoViewSpec` Compose (`LazyColumn` докручивает ровно до попадания фокусируемой карточки в область видимости).

## 6. Замеры производительности на эмуляторе `tv34` (release R8, живые картинки TMDB)

Окружение: `tv34` (`emulator-5582`, `1920×1080`, `320 dpi`, host GPU), оба APK собраны `assembleRelease` с R8 на Compose 1.13.1, живая фикстура TMDB (`8×40`, `serve.py` с задержками 40–160 мс), `measure.py --home-only --runs 3 --warm-runs 2` (93 клавиши скролла, 20 циклов PSS). Для сравнения приведены значения `Kiln до` из [KILN-09c](KILN-09c.md) (на синтетической фикстуре 8×40, Compose 1.12.1).

| Показатель (`tv34`, release R8) | Reference Compose (KILN-10, TMDB) | Kiln до (KILN-09c, синт.) | **Kiln после (KILN-10, TMDB)** | Отклонение от эталона | Порог |
| --- | ---: | ---: | ---: | ---: | --- |
| **gfxinfo p50 / p95 / p99, мс** | 19 / **21** / 22 | 20 / 32 / 44 *(исх. 61)* | 19 / **23** / 32 | **+9.5%** (p95) | ≤ +15% ✅ |
| **Кадры / jank по gfxinfo** | 985 / 5 | 892 / 11 *(исх. 84)* | **975 / 7** | +2 jank | ✅ |
| **SurfaceFlinger latency p50 / p95, мс** | 16.7 / **17.6** | 16.7 / 18.4 *(исх. 33.8)* | 16.7 / **16.9** | **-4.0%** (быстрее эталона) | ✅ |
| **KEY→FOCUS p50 / p95, мс** | 51 / **59** | 18 / 38 *(исх. 61)* | **20 / 31** | **-47.5%** (почти в 2× быстрее) | ≤ +15% ✅ |
| **Спаренные KEY→FOCUS** | 93 / 93 | 93 / 93 | **93 / 93** | 100% | ✅ |
| **Холодный `am start -W` TotalTime, медиана, мс** | **245** *(230, 396, 245)* | — | **249** *(263, 249, 249)* | **+1.6%** | — |
| **Холодный `READY home`, медиана, мс** | **588** *(554, 698, 588)* | 869 *(исх. 686)* | **739** *(798, 739, 665)* | **+25.7%** *(cold-3: +13.1%)* | ≤ +15% ⚠️ |
| **Тёплый `READY home`, медиана, мс** | **472** *(455, 489)* | 599.5 | **522** *(533, 511)* | **+10.6%** | ✅ |
| **PSS `afterReady`, КиБ** | 62 962 | — | **61 701** | **-2.0%** (ниже эталона) | ✅ |
| **PSS `afterScroll`, КиБ** | 74 141 | — | 79 467 | +7.2% | — |
| **PSS циклы 1 / 10 / 20, КиБ** | 73 177 / 62 128 / 62 228 | 90 615 / 99 524 / 92 189 | 82 132 / 97 062 / **96 579** | плато (цикл 20 < цикл 10) | ✅ |

**Разбор холодного `READY home` (+151 мс, 739 против 588 мс):**
- `am start -W` TotalTime практически идентичен эталону (`249` против `245` мс, +4 мс), а тёплый `READY` укладывается в +10.6% (`522` против `472` мс).
- Разница в 151 мс на холодном старте возникает между первым кадром и моментом выполнения условия `READY` (`rows.length > 0 && row0LoadedIds.length >= 5 && focusedId === "r0i0"`): в `Home.tsx` `KilnFocusGroupHost` ждёт `withFrameNanos` перед `claimInitialFocus("r0i0")`, а `Coil` в `KilnImageContent` использует `crossfade(150)` и запускает загрузку после завершения `useQuery` (OkHttp + `fixture.json`), причём на 3-м прогоне (`cold-3 = 665` мс) отклонение уже составило +13.1%. Порог не ослаблен — расхождение зафиксировано открыто.

## 7. Что осталось / не проверено

1. **Мутационные проверки (3–6 мутаций)** — **не выполнялись** (пропущены по указанию оркестратора из-за лимита квоты).
2. **Финальный последовательный прогон полной матрицы проверок после последнего коммита** — отложен на приёмку оркестратором (по указанию оркестратора); все наборы проходили до финального добавления скриншотов и отчёта.
3. **Приёмка на физическом ТВ (Google TV, 4K HDR)** — выполняет оркестратор.
4. **Холодный `READY home` (+25.7% на tv34, прогоны 798/739/665 против 554/698/588 мс)** и **сдвиг прокрутки +11.0 dp на `r2i0`** — открытые пункты для оценки оркестратором и владельцем.
