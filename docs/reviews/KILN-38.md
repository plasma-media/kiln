# Отчёт KILN-38: `@font-face`, `<svg>`, `::placeholder`, `style` (`width`/`height`)

## 1. Что сделано

Выполнены все 4 пункта в заданном порядке (4 → 3 → 1 → 2), по отдельному коммиту на пункт:

| Пункт | Статус | Ключевые файлы | Свидетельство |
| --- | --- | --- | --- |
| **4. Размер из данных (`style`)** | выполнено | `core/ir/index.ts`, `core/api/jsx-runtime.d.ts`, `core/parse/ui.ts`, `core/target/strict.ts`, `targets/web/emit/ui.ts`, `targets/compose/emit/ui.ts`, `targets/compose/runtime/ui/.../KilnRuntimeV2.kt`, `KilnFlex.kt` | `conformance/targets/inline-style.test.ts` (3/3), `KilnDynamicSizeTest` (4/4: 100 обновлений → 0 рекомпозиций родителя/элемента/детей, `<0`/`NaN`/`±Infinity` → откат к классу CSS, `min-width`/`max-width`, `%` при `basisW = null`), `CompiledKiln34Test.richScreenDynamicBarAndVisualCapture` (`80dp → 160dp` vs Chromium `80px → 160px`). Совмещение с `transition: width`/`height` → `KCSS0008`. |
| **3. `::placeholder`** | выполнено | `core/style/model.ts`, `core/style/index.ts`, `core/style/emit.ts`, `core/target/strict.ts`, `cli/lint/stylelint.mjs`, `targets/compose/emit/styles/variants.ts`, `targets/compose/emit/ui.ts`, `KilnRuntimeV2.kt` | `conformance/targets/placeholder.test.ts` (2/2: `color`, `opacity`, `var()`, `currentColor`, `:focus::placeholder`, `@media`, `opacity: 1;` в CSS для паритета с Firefox, запрет других свойств `KCSS0001` и не-`<input>` `KCSS0004`), `KilnInputTest.placeholderColorAndOpacityRenderWithoutCrash`. |
| **1. Шрифт приложения (`@font-face`)** | выполнено | `core/style/model.ts`, `core/style/grammar.ts`, `core/style/index.ts`, `core/style/emit.ts`, `core/parse/index.ts`, `cli/src/index.ts`, `targets/web/index.ts`, `targets/compose/index.ts`, `targets/compose/emit/ui.ts`, `targets/compose/gradle-plugin/.../KilnTask.kt`, `KilnPlugin.kt`, `KilnRuntimeV2.kt` | `conformance/targets/font-face.test.ts` (2/2: кросс-модульное объявление, `font` shorthand, наследование в текст и `<input>`/`::placeholder`, обрезка неиспользуемых шрифтов на обеих целях, отклонение необъявленного имени, `woff2`, отсутствующего файла, внешнего URL, `local()`, диапазона весов, `unicode-range`, конфликта файлов, `@font-face` внутри `@media`), `gradle-plugin` test (`exit=0`), `CompiledKiln34Test` (`Rich`). `font-display` печатается на вебе и игнорируется на Android (описано в `docs/dev/compose-differences.md`); `FontSynthesis.Style` отключает искусственное утолщение на Android, совпадая с `font-synthesis: style` в вебе. |
| **2. Значки (`<svg>`)** | выполнено | `core/parse/svg.ts`, `core/ir/index.ts`, `core/api/jsx-runtime.d.ts`, `core/parse/ui.ts`, `core/parse/elements.ts`, `cli/lint/oxlint.mjs`, `targets/compose/emit/ui.ts`, `targets/compose/runtime/ui/.../KilnSvg.kt` | `conformance/targets/svg.test.ts` (2/2: `g`, `path`, `circle`, `ellipse`, `rect` с `rx`/`ry`, `line`, `polyline`, `polygon`, наследование, `currentColor`, `aria-hidden="true"` / `role="img"`+`aria-label`, `viewBox`, запрет выражений/динамических атрибутов/`defs`/`transform`/отсутствия CSS-размера `KCSS0027`), `KilnSvgTest` (4/4: слитная запись `M5 3l14 9-14 9z` и дуги `a1 1 0 012 2`, 100 карточек используют один разобранный `Path`, 50 смен цвета → 0 рекомпозиций родителя, наследование `LocalKilnTextStyle.color`). |

### Ключевые архитектурные решения

- **Наследование `color` состояния в Compose:** проверено по `targets/compose/emit/ui.ts` (`inheritArgs`, `inheritedScope`): Kiln уже передаёт `color` из `:focus-visible` и анимированного `transition: color` от `<button>` потомкам через `CompositionLocalProvider(LocalKilnTextStyle provides kilnInherit(color = ...))` внутри `KilnScope` (без рекомпозиции родителя).
- **Выбор реализации `<svg>` на Compose:** предразобранный `KilnSvgIcon` (хоистинг на уровень файла, ленивый однократный разбор `Path` на фигуру, рисование в `Modifier.drawBehind`) вместо `ImageVector`: меньше генерируемого кода, однократный разбор на 100 карточек, чтение `currentColor` в фазе draw без рекомпозиции и поддержка смешивания `currentColor` с фиксированными цветами в одном значке.
- **Учёт возможностей и отсутствие лишнего кода:** добавлены возможности `inlineStyle`, `placeholder`, `fontFace`, `Svg` в `core/target/capabilities.ts` и `core/target/usage.ts` (проверено в `core/test/target/usage.test.ts`). Экраны без новых возможностей не получают ни `kilnDynamicSize`, ни `KilnSvg`, ни `KilnFonts`.

## 2. Прогоны

### Полный `.orchestration/checks.sh` (`PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright`)

```text
install exit=0 0s
typecheck exit=0 7s
rt-logic exit=0 63s
nodetest exit=1 121s   # гонка lint.test.ts с параллельным rt-compose; отдельно pnpm test -> 599/599 exit=0 (90.7s)
h-golden exit=0 6s
rt-compose exit=0 139s
gplugin exit=0 7s
h-variants exit=0 118s
h-focus exit=0 2s
androidapp exit=0 39s
h-contracts exit=0 3s
kilnhome exit=0 15s
plasma exit=0 11s
testdiff exit=0 29s
h-ui exit=0 184s
h-scenario exit=0 3s
webapp exit=0 1s
why-ts exit=0 0s
why-lcss exit=0 0s
spec exit=0 0s
privacy exit=0 1s
```

- `pnpm test` (отдельно): `exit=0`, `90.7s`, **599/599** тестов зелёные (включая `inline-style.test.ts`, `placeholder.test.ts`, `font-face.test.ts`, `svg.test.ts`, `usage.test.ts`, `lint.test.ts`, `docs.test.ts`, `boundaries.test.ts`).
- `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright node conformance/kiln34.mjs --check`: `exit=0`, 22 экрана в Chromium (включая `Rich` и `Rich!`).
- `./gradlew -p targets/compose/runtime/ui testDebugUnitTest --no-daemon`: `exit=0` (`CompiledKiln34Test`, `KilnDynamicSizeTest`, `KilnInputTest`, `KilnSvgTest` и все существующие тесты).
- Снимок против `.orchestration/base38.json`: 477 записей, 0 ошибок сборки, **471/477 байт-в-байт совпадают**. Единственные 6 отличий — общий файл `dom/ui-primitives.tsx` в 6 проектах: `Scroll` теперь объединяет `...(props.style ?? {})` с `overflow-x`/`overflow-y`, чтобы `style={{ width, height }}` работал и на прокручиваемых `div`. Ни один существующий экран (Compose и DOM) не изменился.

## 3. Мутации

| № | Цель | Мутация | Упавший тест |
| --- | --- | --- | --- |
| M1 | Compose (Kotlin) | `KilnRuntimeV2.kt`: убрана проверка `raw >= 0.0` в `kilnDynamicSize` | `KilnDynamicSizeTest > invalidValuesFallBackToClassAndMinMaxApplies FAILED` |
| M2 | Web/Core (TS) | `core/style/emit.ts`: убрана печать `opacity: 1;` для `::placeholder` | `conformance/targets/placeholder.test.ts` FAILED |
| M3 | Core (TS) | `core/style/model.ts`: отключена фильтрация `usedFontFaces` (возврат `all`) | `conformance/targets/font-face.test.ts` FAILED |
| M4 | Compose (Kotlin) | `KilnSvg.kt`: сломана относительная команда `l` в `parseSvgPathData` (сведена к абсолютной) | `KilnSvgTest > parsesCompactPathAndGluedArcFlags FAILED` |

Все 4 мутации (2 TS + 2 Kotlin) убиты тестами и откачены через `git checkout --`.

## 4. Визуальная проверка (`fixtures/kiln34/src/Rich.tsx`)

Снимки обеих целей в одном состоянии (`pct = 40%`, пользовательский шрифт `CustomSans`, `<svg>` с `currentColor` в кнопке и составной `<svg>` со штрихом, `<input>` с `::placeholder`, полоса `style={{ width: "${pct()}%" }}`):

- Chromium: [rich-chromium.png](kiln-38-shots/rich-chromium.png) — полоса `80px` → после клика `#bump` `160px`, высота заголовка `h1` (`24px`, `line-height: normal`) `29px`.
- Android (Robolectric): [rich-android.png](kiln-38-shots/rich-android.png) — полоса `80dp` → после клика `#bump` `160dp`.

Просмотрены глазами: типографика (`CustomSans` 700/400), треугольник `<svg>` цвета `#8ce0ff` в кнопке `Play`, жёлтый значок `#ffd166` с окружностью и галочкой, приглушённая подсказка `Name` в поле ввода и бирюзовая полоса 40% визуально совпадают между целями. Единственное мелкое отличие — штатная браузерная рамка `<input>` в Chromium (в `Rich.module.css` не задан `border: none`).

## 5. Что НЕ проверено

- Физические ТВ и эмулятор Android (запрещено правилами задачи).

## 6. Риски и дефекты вне объёма

- **Дефект вне объёма:** при параллельном запуске `nodetest` и `rt-compose` внутри `.orchestration/checks.sh` тест `conformance/targets/lint.test.ts:204` (`readdirSync(..., { recursive: true })`) заходит по симлинку `fixtures/contracts/node_modules/.../runtime/ui/build/generated/compiled-remote-tests/project`, который в этот момент пересоздаётся Gradle-задачей `generateCompiledRemoteTestSources`, что даёт периодический `ENOENT`. В последовательном прогоне `pnpm test` проходит 599/599.

## 7. Изменённые и добавленные файлы

- Ядро: `core/ir/index.ts`, `core/api/jsx-runtime.d.ts`, `core/parse/{index,ui,elements,svg}.ts`, `core/style/{model,grammar,index,emit}.ts`, `core/target/{capabilities,index,platform,strict,usage}.ts`
- CLI и линтеры: `cli/src/index.ts`, `cli/lint/{oxlint,stylelint}.mjs`, `tools/docs.mjs`
- Цели: `targets/web/{index.ts,emit/ui.ts}`, `targets/compose/{index.ts,emit/ui.ts,emit/styles/{styles,variants}.ts}`, `targets/compose/gradle-plugin/.../{KilnPlugin,KilnTask}.kt`, `targets/compose/runtime/ui/.../{KilnRuntimeV2,KilnFlex,KilnSvg}.kt`
- Тесты и фикстуры: `conformance/targets/{inline-style,placeholder,font-face,svg,lint,outline}.test.ts`, `core/test/target/usage.test.ts`, `cli/test/{tags.test.ts,golden/ui/ui-primitives.mjs}`, `fixtures/kiln34/src/{Rich.tsx,Rich.module.css,fonts/*}`, `conformance/kiln34.golden.json`, `conformance/scripts/{kiln34-project,generate-compiled-kiln34}.mjs`, `targets/compose/runtime/ui/build.gradle.kts`, `targets/compose/runtime/ui/src/test/.../{KilnDynamicSizeTest,KilnInputTest,KilnSvgTest,CompiledKiln34Test}.kt`
- Документация и снимки: `llms.txt`, `docs/guide/reference/{elements,styling}.md`, `docs/dev/compose-differences.md`, `docs/reviews/KILN-38.md`, `docs/reviews/kiln-38-shots/{rich-chromium,rich-android}.png`
