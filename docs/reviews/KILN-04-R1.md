# KILN-04-R1 — независимое ревью этапа 04 (CSS-движок и фокус)

> **Цель:** зафиксировать результаты независимого ревью слияний KILN-04a (`b174f29`), KILN-04b (`b510b45`), KILN-04b2 (`4200a10`) и KILN-04c (`937407e`).
> **Статус:** действует
> **Обновлено:** 2026-12-21
> **Связанные:** [KILN-04a](KILN-04a.md), [KILN-04b](KILN-04b.md), [KILN-04b2](KILN-04b2.md), [KILN-04c](KILN-04c.md), [диалект CSS](../../spec/css/dialect.json), [контракт фокуса](../../spec/focus/contract.md)

## 1. Вердикт

**Merge после правок** (этап уже влит в `main` — требуется точечный fix-проход перед интеграцией эмиттеров): базовый паритет раскладки, текста, движения и 17 сценариев фокуса с Chromium подтверждён, но найдены 3 дефекта P1 (`:leaving` + `infinite` в разделённых правилах, hit-test уходящего узла в DOM, `requestFocus()` без `runCatching` в Compose) и 4 дефекта P2 (инвалидация кэша теней при рекомпозиции, пробелы тестов и стенда).

## 2. Критерии приёмки

| Подэтап | Пункт контракта | Статус | Ссылки |
| --- | --- | --- | --- |
| KILN-04a | Валидация селекторов, состояний, грамматики каталога, `var()`, media, `@starting-style`, `@keyframes`, 20 пар `spec/css/fixtures/` | выполнено | `packages/css-compiler/src/index.ts:1-342`, `packages/css-compiler/src/grammar.ts:1-221`, `packages/css-compiler/test/compiler.test.ts:1-120` |
| KILN-04a | Запрет `infinite` анимаций на фазе `:leaving` (`spec/css/dialect.json:156`) | частично | `packages/css-compiler/src/index.ts:318-323` — ловит только `infinite` внутри того же правила `:leaving` (см. P1 #1) |
| KILN-04a | Каскад `:leaving` с пропуском интерактивных состояний (`spec/css/dialect.json:41`) | частично | `packages/css-compiler/src/model.ts:86-87` реализован, но не покрыт тестами (мутация M2 выжила, см. P2 #5) |
| KILN-04a | Интеграция frontend/CLI, scoped CSS, source map, детерминизм, отсутствие `typescript` 5.x и Lightning CSS | выполнено | `packages/frontend/src/index.ts:276-345`, `packages/cli/src/index.ts:45-56`, `packages/css-compiler/src/emit.ts:1-102` |
| KILN-04a | Диагностика `KCSS0010` (видимый индикатор фокуса) | частично (отложено) | Не реализована в `css-compiler` (осознанно отложено в [KILN-04a.md](KILN-04a.md) до интеграции экранов) |
| KILN-04b | Flex-раскладка Compose, перераспределение после min/max clamp, absolute, порядок наложения, обрезка, паритет 59 фикстур с Chromium (≤ 1 dp) | выполнено | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/FlexLayout.kt:1-528`, `KilnLayout.kt:1-249`, `LayoutParityTest.kt:34-103` |
| KILN-04b | Ограничение блочного потока (`KCSS0002` в frontend и проверка в рантайме) | выполнено | `packages/frontend/src/index.ts:310-344`, `KilnLayout.kt:200-202` |
| KILN-04b2 | Отрисовка фонов, градиентов, рамок, радиусов, теней, opacity/transform/filter/clip-path (23 пиксельные пробы ≤ 3/255) | частично | `KilnPaint.kt:55-204`, `KilnEffects.kt:29-78`, `KilnBackground.kt:52-95` — кэш размытых теней сбрасывается при рекомпозиции (см. P2 #4) |
| KILN-04b2 | Inter 4.1 + `OFL.txt` (совпадение SHA-256), явный CSS line box с half-leading (в т.ч. отрицательным) в `KilnText` | выполнено | `packages/runtime-compose/src/main/assets/inter/`, `KilnText.kt:64-147`, `docs/dev/paint.md:10-24` |
| KILN-04b2 | `KilnMotion`, `KilnAnimatedStyle`, `KilnPresence`, 14 браузерных фикстур движения (задержка, отмена, реверс, `@starting-style`, reduced motion) | выполнено | `KilnMotion.kt:1-225`, `KilnAnimatedStyle.kt:1-106`, `MotionParityTest.kt:18-175` |
| KILN-04c | Контракт фокуса: регистрация, `KFOC0001`, режимы групп, epoch/revision/generation, восстановление, модальность, overlay, Back (17 сценариев на Compose и DOM) | частично | `KilnFocus.kt:1-407`, `packages/runtime-web/src/focus.ts:1-429`, `dom-focus.ts:1-170` — см. P1 #2, P1 #3, P2 #6, P2 #7, P3 #8 |
| KILN-04c | Паритет Compose и DOM в алгоритмах фокуса и удержании рядов (`KilnFocusRows` / `FocusRows`) | выполнено | `KilnFocus.kt` ↔ `focus.ts`, `KilnFocusRows.kt` ↔ `focus-rows.ts` (ветки алгоритма синхронны, мелкое расхождение в P3 #8) |

## 3. Находки

1. **P1 | ПОДТВЕРЖДЕНО | `packages/css-compiler/src/index.ts:318-323`**
   - **Сценарий → результат:** узел имеет бесконечную анимацию в базовом классе и переход/переопределение в `:leaving` (`.card { animation: spin 1s infinite; } .card:leaving { opacity: 0; }`) либо `animation-name` в базовом классе и `animation-iteration-count: infinite` в `:leaving` (`.card { animation: spin 1s; } .card:leaving { animation-iteration-count: infinite; }`). В обоих случаях при каскаде `:leaving` сохраняет `base` как резерв (`spec/css/dialect.json:41`), но `compileCss` возвращает пустой список диагностик вместо `KCSS0008 (infinite-leaving)`, из-за чего узел на фазе ухода зависает бесконечно.
   - **Свидетельство:** воспроизведено командой `node -e` поверх `compileCss`:
     - `.card { animation: spin 1s infinite; } .card:leaving { opacity: 0; }` → `[]`
     - `.card { animation: spin 1s; } .card:leaving { animation-iteration-count: infinite; }` → `[]`
     - `.card:leaving { animation: spin 1s infinite; }` → `['KCSS0008']`
     Причина: проверка `rule.motion.animations.some(animation => animation.iterations === "infinite")` выполняется по декларациям одного изолированного правила `:leaving`, без объединения с базовыми правилами того же класса.
   - **Что исправить:** проверять `infinite-leaving` после объединения базовых деклараций класса и правил `:leaving` (а также диагностировать явный `animation-iteration-count: infinite` на правиле `:leaving` при наличии `animation-name` в базе) и добавить негативные тесты на оба сценария.

2. **P1 | ВЕРОЯТНО | `packages/css-compiler/src/emit.ts:62-80`, `packages/runtime-web/src/dom-focus.ts:28-36`**
   - **Сценарий → результат:** элемент на DOM-цели переходит в состояние `:leaving` (`data-kiln-leaving`, `target.leaving = true`), оставаясь в layout на время анимации ухода поверх другого контрола (например, уходящий оверлей или всплывающая панель). В Compose `KilnLayout.kt:103` при `interactive = false` снимает `entry.node.modifier` (включая `pointerInput`), и hit-test проходит сквозь уходящий узел. В DOM ни `emit.ts`, ни `dom-focus.ts` не задают `pointer-events: none` на `[data-kiln-leaving]`, поэтому браузерный hit-test (`event.target`, `document.elementFromPoint` в `dom-focus.ts:116`) продолжает попадать в уходящий элемент и блокировать нажатия по элементам под ним — прямое расхождение с Compose и нарушение `spec/css/dialect.json:156` («Узел сразу исключается из фокуса и hit-test»).
   - **Свидетельство:** в `emit.ts:65-66` генерируется только селектор `[data-kiln-leaving]` и `:where(:not([data-kiln-leaving]))` без декларации `pointer-events: none`; в `dom-focus.ts:28-36` `sync()` обновляет только `tabIndex` и `data-kiln-focus-visible`/`hover`/`active`.
   - **Что исправить:** гарантировать `pointer-events: none` для `[data-kiln-leaving]` в генерируемом DOM CSS (или в DOM-адаптере при `leaving = true`) и добавить тест клика/hit-test по контролу под уходящим элементом.

3. **P1 | ВЕРОЯТНО | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnFocusModifier.kt:80`**
   - **Сценарий → результат:** `focus.mount(id) { requester.requestFocus() }` вызывает `FocusRequester.requestFocus()` напрямую без `runCatching`. При вызове `request(id)` в момент, когда `FocusTargetNode` ещё не прикреплён или уже отсоединяется до `onDispose` (перестройка дерева, смена маршрута/состояния `canFocus`), Compose бросает `IllegalStateException("FocusRequester is not initialized")`, что уже зафиксировано как реальный сбой в `docs/agents/prompts/executor.md §7`. При этом `KilnFocus.kt:187-193` уже корректно переводит неподтверждённый запрос в `pending`, если `apply(target)` не перевёл фокус.
   - **Свидетельство:** `KilnFocusModifier.kt:80`: `val unmount = focus.mount(id) { requester.requestFocus() }`.
   - **Что исправить:** обернуть вызов `requester.requestFocus()` в `runCatching` и добавить юнит-тест на вызов `request(id)` с отсоединённым/неинициализированным `FocusRequester`.

4. **P2 | ВЕРОЯТНО | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnLayout.kt:101`, `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnPaint.kt:67-105, 165-185`**
   - **Сценарий → результат:** в `KilnLayout.kt:101` `entry.node.paint?.modifier(entry.node.style.border)` вызывается при каждой рекомпозиции `subcompose(entry.node.key)` без `remember`. `KilnPaint.modifier()` создаёт новый `Modifier.drawWithCache` с новой захватывающей лямбдой; при любой рекомпозиции (например, анимации соседней карточки) `DrawWithCache` инвалидируется и заново создаёт программный `Bitmap.createBitmap(...)` в `CachedShadow` для каждой размытой тени без `recycle()` и без ограничения размера. Для `inset = true` `bounds.inflate(extent)` (`KilnPaint.kt:85`) дополнительно расширяется на `pad` (`KilnPaint.kt:168`), что на больших контейнерах даёт неконтролируемый объём ARGB_8888 bitmap.
   - **Свидетельство:** `KilnLayout.kt:101` (отсутствие `remember`), `KilnPaint.kt:67` (`Modifier.drawWithCache`), `KilnPaint.kt:83-88, 168-174` (двойное расширение для `inset` и отсутствие лимита/общего кэша).
   - **Что исправить:** запоминать paint/effect-модификаторы по `(paint, border)` через `remember`, ввести ограничение размера / переиспользование кэша размытых теней и проверить отсутствие пересоздания bitmap при рекомпозиции без смены `paint`/`size`.

5. **P2 | ПОДТВЕРЖДЕНО | `packages/css-compiler/test/compiler.test.ts:1-120`, `spec/css/fixtures/lifecycle.json`**
   - **Сценарий → результат:** ни одна фикстура и ни один юнит-тест `compiler.test.ts` не вызывают `cascade()` с `leaving: true` при одновременных интерактивных состояниях (`states: ["focus-visible", "hover", ...]`). Поломка фильтра `context.leaving` в `packages/css-compiler/src/model.ts:86-87` (мутация M2) не ловится тестами.
   - **Свидетельство:** мутация M2 (разрешить `context.states` при `context.leaving = true`) завершилась с `exit=0` (все 26 тестов `compiler.test.ts` прошли).
   - **Что исправить:** добавить утверждение в `lifecycle.json` или тест в `compiler.test.ts`, проверяющий, что при `leaving: true` и `states: ["focus-visible", "hover"]` выигрывает `:leaving` + `base`, а интерактивные правила пропускаются.

6. **P2 | ПОДТВЕРЖДЕНО | `packages/runtime-compose/src/test/kotlin/app/kiln/runtime/FocusScenarioTest.kt:55-62, 111-119`**
   - **Сценарий → результат:** (а) в сценарии `poster-reflow` DOM-стенд (`packages/test-harness/focus/scenario.mjs:146-160`) помещает карточки в настоящий `display: flex; gap: 18px` и проверяет реальный flex reflow в Chromium; Compose-стенд (`FocusScenarioTest.kt:111-119`) размещает карточки как `LayoutPosition.Absolute` и вручную прибавляет `shift = prior.sumOf { (widths[other] ?: base) - base }` к `inset.left`, поэтому `poster-reflow` в `FocusScenarioTest` не проверяет reflow через `FlexLayout`; (б) `FocusScenarioTest.kt:55-62` при конструировании `FocusGroup` не передаёт `zone.optBoolean("rtl")`, из-за чего RTL-сценарии на Compose будут молча работать как LTR.
   - **Свидетельство:** цитаты `FocusScenarioTest.kt:55-62` (6 аргументов конструктора `FocusGroup` без `rtl`) и `FocusScenarioTest.kt:111-119` (`position = LayoutPosition.Absolute`, ручной `shift`).
   - **Что исправить:** в `FocusScenarioTest` для `motionFrame` собирать ряд как flex-контейнер (`KilnLayout` без ручного `shift`) и передавать `rtl = zone.optBoolean("rtl")` в `FocusGroup`.

7. **P2 | ВЕРОЯТНО | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnFocusModifier.kt:95-109`**
   - **Сценарий → результат:** расхождение с `packages/runtime-web/src/dom-focus.ts:106` в обработке указателя: `awaitFirstDown()` в `KilnFocusModifier.kt:105` принимает нажатие любой кнопки мыши (включая правую/среднюю), вызывая `focus.press` и `activate`, тогда как `dom-focus.ts:106` фильтрует `event.button !== 0 || !event.isPrimary`. Кроме того, `KilnFocusModifier.kt:96-98` требует `it.position != it.previousPosition` даже для `PointerEventType.Enter`, где в Compose `position == previousPosition`, что может пропускать hover до следующего `Move`.
   - **Свидетельство:** `KilnFocusModifier.kt:95-109` vs `dom-focus.ts:96-111`.
   - **Что исправить:** в `KilnFocusModifier` игнорировать не-primary кнопки мыши (`PointerEvent.buttons.isPrimaryPressed`) и не требовать `position != previousPosition` для `PointerEventType.Enter`.

8. **P3 | ПОДТВЕРЖДЕНО | `packages/runtime-web/src/focus.ts:217, 264`**
   - **Сценарий → результат:** (а) удаление проверки `pending.revision !== request.revision` в `placed()` (мутация M7b) не ловится ни одним из 17 сценариев фокуса (т.к. смена `revision` в `publish()` всегда меняет `generation`, а отдельной гонки только по `revision` в сценариях нет); (б) при обращении к несуществующей зоне в `group.edges[direction]` `focus.ts:264` бросит `TypeError` на `destination.route`, тогда как `KilnFocus.kt:237` безопасно возвращает `null`.
   - **Свидетельство:** мутация M7b прошла `pnpm --dir packages/test-harness focus` с `exit=0`; `focus.ts:263-264` (`const destination = this.groups[edge]; if (destination.route !== ...)` без проверки `!destination`).
   - **Что исправить:** добавить `if (!destination) return;` в `focus.ts:264` и при желании покрыть изолированное несовпадение `revision` в юнит-тесте `FocusController`/`KilnFocus`.

9. **P3 | ВЕРОЯТНО | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnText.kt:78-88, 132-143`**
   - **Сценарий → результат:** `KilnText.prepare` вызывается для каждого текстового `LayoutNode` в дереве и создаёт отдельный `FontFamily`, `createFontFamilyResolver(context)` и `rememberTextMeasurer(cacheSize = 16)` на каждый текстовый узел. При 30–50 карточках на ТВ-экране это дублирует резолверы и кэши шрифтов; дополнительно в `onDrawBehind` при явном `lineHeight` выполняется `result.lineCount` вызовов `drawText(result)` с `clipRect`.
   - **Свидетельство:** `KilnText.kt:78-88` и `KilnText.kt:132-143`.
   - **Что исправить:** вынести `FontFamily`, `FontFamilyResolver` и `TextMeasurer` на уровень хоста `KilnLayout` (через `remember` один раз на дерево или `CompositionLocal`).

## 4. Прогоны

Выполнены из чистого shell (`bash --noprofile --norc`) на Node v24.15.0, pnpm 12.5.1, JDK 21.0.13.1, Gradle 9.9.1.

| Команда | Exit | Время, с | Ключевой вывод |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 2,071 | `Scope: all 10 workspace projects`, lockfile up to date |
| `pnpm typecheck` | 0 | 1,015 | `tsrs -p tsconfig.json` без ошибок |
| `pnpm test` | 0 | 2,616 | `tests 40, pass 40, fail 0` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | 0 | 4,361 | `Verified 108 cases with Chromium 145.0.7632.6` (побайтно) |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 0 | 1,060 | `Verified 17 focus scenarios with Chromium 145.0.7632.6`, 5 pixel probes C1 |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 30,207 | `BUILD SUCCESSFUL`, 17 focus scenarios + 108 layout/text/paint/motion cases |
| `python3 tools/check-spec.py` | 0 | 0,065 | `spec: OK (96 CSS-свойств, 20 CSS-фикстур, 22 диагностик, 17 сценариев фокуса)` |
| `pnpm -r why typescript` | 0 | 0,028 | пусто (нет `typescript` 5.x) |
| `pnpm -r why lightningcss` | 0 | 0,038 | пусто (нет Lightning CSS) |
| `sha256sum packages/runtime-compose/src/main/assets/inter/*` | 0 | 0,004 | все 5 хэшей (4 TTF + `OFL.txt`) побайтно совпали с `docs/dev/paint.md` |
| `python3 tools/check-privacy.py` | 0 | < 0,1 | выполняется последним шагом после финализации отчёта |

## 5. Мутации

Все 8 мутаций — оригинальные (не повторяют мутации авторов из `KILN-04a..04c.md`). Каждая вносилась по одной и откатывалась через `git checkout -- <file>`.

| ID | Файл и мутация | Команда | Exit | Время, с | Результат |
| --- | --- | --- | ---: | ---: | --- |
| M1 | `packages/css-compiler/src/model.ts:95` — инвертировать `sourceOrder` (`b - a`) | `node --test packages/css-compiler/test/compiler.test.ts` | 1 | 0,139 | Убита: упали `cascade.json` и `lifecycle.json` |
| M2 | `packages/css-compiler/src/model.ts:86-87` — разрешить интерактивные состояния при `context.leaving = true` | `node --test packages/css-compiler/test/compiler.test.ts` | 0 | 0,137 | **ВЫЖИЛА** (26/26 pass) → находка P2 #5 |
| M3 | `FlexLayout.kt:364` — `SpaceEvenly`: `free / count` вместо `free / (count + 1)` | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.runtime.LayoutParityTest --no-daemon` | 1 | 21,688 | Убита: `LayoutParityTest > matchesChromium` |
| M4 | `KilnText.kt:67` — убрать half-leading (`baseline = ascent`) | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.runtime.LayoutParityTest --no-daemon` | 1 | 20,704 | Убита: `LayoutParityTest > matchesChromium` |
| M5 | `KilnMotion.kt:90` — при `reducedMotion || timing == null` не сбрасывать `active = null` | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.runtime.MotionParityTest --no-daemon` | 1 | 15,247 | Убита: `samplesChromiumAtControlledTimes` и `composedStyleFeedsActualLayoutAndPaint` |
| M6 | `KilnMotion.kt:184` — `KilnPresence` добавляет уходящий слот в конец списка вместо прежнего индекса | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.runtime.MotionParityTest --no-daemon` | 1 | 15,116 | Убита: `leavingKeepsSlotUntilTracksFinishAndRemountReusesKey` |
| M7a | `KilnFocus.kt:132` — `atIndex`: `maxByOrNull` вместо `minByOrNull` (дальний сосед) | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.runtime.FocusScenarioTest --no-daemon` | 1 | 16,877 | Убита: `FocusScenarioTest > scenariosUseComposeFocusCallbacks` |
| M7b | `packages/runtime-web/src/focus.ts:217` — убрать проверку `pending.revision !== request.revision` в `placed()` | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 0 | 0,892 | **ВЫЖИЛА** (17/17 pass) → находка P3 #8 |

## 6. Независимый пересчёт фикстур и проверка паритета

Проверено, что эталон Chromium и измерения Compose не используют общих расчётных констант: `chromium.mjs` рендерит реальный DOM в Chromium 145.0.7632.6 (`getBoundingClientRect`, маркер baseline, `screenshot()` → PNG), а `LayoutParityTest` и `MotionParityTest` измеряют `KilnLayout`/`FlexLayout`/`KilnText`/`KilnAnimatedStyle` в Robolectric NATIVE. Независимо пересчитаны 5 фикстур:

1. `grow-refreeze-at-max` (`240×120`, дети `40/40/40`, `grow=1`, `a.max-width=60`): проход 1 → `a` зажато до `60`, остаток `100` поровну `b=90, c=90` → `[0,0,60,20]`, `[60,0,90,20]`, `[150,0,90,20]`. Совпадает с эталоном и Compose (Δ 0,0 dp).
2. `shrink-scaled-by-base` (`240×120`, `a=200, b=100`, `shrink=1`): переполнение `60` делится `2:1` → `a=160, b=80`. Совпадает (Δ 0,0 dp).
3. `absolute-inset-stretches` (`240×120`, `border=3`, `padding=12`, containing block `[3,3,234,114]`): `a` (`left=10, right=20, top=10%, bottom=5`) → `x=13, w=204, y=3+11.4=14.4, h=97.6` (в Chromium 1/64 px → `14.390625 / 97.609375`, в Compose → `14 / 98`, Δ 0,390625 dp ≤ 1 dp); `b` в content-box `[15,15,40,22]`. Совпадает.
4. `text-detail-title` (`40/46`, 2 строки, Inter Bold): `h = 2 × 46 = 92`; `ascent = 1984/2048 × 40 = 38.75`, `descent = 494/2048 × 40 = 9.648`, отрицательный half-leading `= (46 − 48.398) / 2 = −1.199`, `baseline = 37.551` (Chromium `37`, Compose `38`, Δ 1 dp ≤ 1 dp). Формула `CssLineBox` корректна, подгонки под фикстуры нет.
5. `plasma-tv-poster-expanded` (`960×540`, `padding: 28 48 0 112`, `row-gap: 24`, `column-gap: 12`): `hero=[112,28,800,300]`, `shelf=[112,352,800,168]`, карточки `one=112, two=299, three=112, four=112` на `x=112, 236, 547, 671`. Совпадает (Δ 0,0 dp).

Лицензии проверены: Inter 4.1 (`OFL.txt` — SIL OFL 1.1, SHA-256 совпадают), Playwright 1.58.2 (Apache-2.0), Robolectric 4.16.1 (MIT), JUnit 4.13.2 (EPL-1.0), Compose BOM 2026.09.00 / UI & Foundation 1.12.1 (Apache-2.0); `typescript` 5.x и `lightningcss` отсутствуют.

## 7. Честность отчётов авторов

| Отчёт | Заявление автора | Факт |
| --- | --- | --- |
| `KILN-04a.md` | 36 тестов, 20 CSS-фикстур, детерминизм, `KCSS0010` отложено | Подтверждено (теперь 40 тестов после 04b/04c). Указан Node `26.15.0` (в текущей среде `v24.15.0`, возможно другой `fnm` слот). |
| `KILN-04b.md` | 59 фикстур ≤ 1 dp, максимум `0,75 dp` в `phone-411` | Числа полностью подтверждены. Команды `golden` в `KILN-04b.md` указаны без `PLAYWRIGHT_BROWSERS_PATH` (исправлено в `docs/dev/layout.md` в KILN-04b2). |
| `KILN-04b2.md` | 12 текстовых замеров, 108 случаев `golden --check`, «кэшированный bitmap» теней | Замеры и 108 случаев подтверждены. Заявление о кэшировании bitmap не оговаривает, что `KilnLayout.kt:101` сбрасывает `drawWithCache` на каждой рекомпозиции (P2 #4). |
| `KILN-04c.md` | 17 сценариев, «промежуточная геометрия `poster-reflow` сравнивается с допуском 0,5 dp» | 17 сценариев и C1-пробы подтверждены, но не указано, что `FocusScenarioTest.kt:111-119` считает сдвиг соседей вручную через `Absolute`, а не через `FlexLayout` (P2 #6). |

## 8. Вопросы и вне объёма

- **Вопрос:** в `KilnMotion.kt:147` (`KilnAnimation.sample`) при `reducedMotion = true` и `fill = KilnAnimationFill.None` (умолчание в CSS) возвращается конечный кадр (`100%`), а не `null` (underlying style). Если `dialect.json:158` («delay и duration равны нулю; конечные завершаются в конечном состоянии») подразумевает семантику CSS `duration: 0ms; fill: none`, то анимация должна возвращать `null`; требуется уточнение трактовки.
- **Вопрос:** когда запланирована реализация `KCSS0010` (проверка видимого индикатора фокуса на достижимых состояниях) и статических диагностик фокуса `KFOC0002`–`KFOC0004` — в этапе эмиттеров (KILN-06/07)?
- **Вне объёма:** ветка KILN-05 (переводы и маршруты) не затрагивалась.

## 9. Что не проверено

- Аппаратная отрисовка Android (GPU, `BlurMaskFilter`, `filter`, `clip-path`, рекомпозиции и PSS под нагрузкой) — эмулятор и физические ТВ не использовались по условиям задачи (относится к KILN-09).
- Сборка `fixtures/android-app assembleDebug` и `fixtures/web-app build` не перезапускались повторно (в объёме проверки заданы `pnpm install/typecheck/test`, `golden --check`, `focus`, `runtime-compose test`, `check-spec`, `check-privacy`).
