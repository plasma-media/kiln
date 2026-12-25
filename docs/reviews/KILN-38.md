# Отчёт KILN-38 (r3): `@font-face`, `<svg>`, `::placeholder`, `style` (`width`/`height`) и слияние с `main` (KILN-39)

## 1. Что сделано (включая исправления второго раунда r2)

Ветка синхронизирована с `main` (`git merge main`). Все 4 пункта исходного контракта и все 8 пунктов замечаний ревью (`KILN-38-r2`) закрыты и закоммичены.

### Пункты контракта

| Пункт | Статус | Ключевые файлы | Свидетельство |
| --- | --- | --- | --- |
| **4. Размер из данных (`style`)** | выполнено | `core/ir/index.ts`, `core/api/jsx-runtime.d.ts`, `core/parse/ui.ts`, `core/target/strict.ts`, `targets/web/emit/ui.ts`, `targets/compose/emit/ui.ts`, `KilnRuntimeV2.kt`, `KilnFlex.kt` | `conformance/targets/inline-style.test.ts` (3/3: включая отклонение невалидных строковых литералов `style={{ width: "NaN%", height: "-5px", width: "Infinitypx" }}` с `K127` и `file:line`), `KilnDynamicSizeTest` (5/5: 100 обновлений → 0 рекомпозиций, `<0`/`NaN`/`±Infinity` из данных → откат к классу CSS, `minWidth` побеждает `maxWidth` при `min > max`, `%` при `basisW = null`). `min-width`/`max-width`/`min-height`/`max-height` через `style` не задаются (разрешены только `width` и `height`). Совмещение с `transition: width`/`height` → `KCSS0008`. |
| **3. `::placeholder` и рамка `<input>`** | выполнено | `core/style/{model,index,emit}.ts`, `core/target/strict.ts`, `cli/lint/stylelint.mjs`, `targets/compose/emit/styles/variants.ts`, `targets/compose/emit/ui.ts`, `targets/web/emit/ui.ts`, `KilnRuntimeV2.kt` | `conformance/targets/placeholder.test.ts` (2/2: `color`, `opacity`, `var()`, `currentColor`, `:focus::placeholder`, `@media`, `opacity: 1;` для Firefox, запрет других свойств `KCSS0001` и не-`<input>` `KCSS0004`), `KilnInputTest`. В `ui-defaults.css` добавлен `border: none` для `input[data-kiln-ui]` — обе цели без рамки по умолчанию (в Chromium `borderTopWidth = 0px`). |
| **1. Шрифт приложения (`@font-face`) и `kilnLineBox`** | выполнено | `tools/make-test-font.mjs`, `core/style/{font-metrics,model,grammar,index,emit}.ts`, `core/parse/index.ts`, `cli/src/index.ts`, `targets/web/index.ts`, `targets/compose/index.ts`, `targets/compose/emit/ui.ts`, `targets/compose/gradle-plugin/.../{KilnTask,KilnPlugin}.kt`, `targets/compose/runtime/ui/build.gradle.kts`, `KilnRuntimeV2.kt` | `conformance/targets/font-face.test.ts` (2/2), `gradle-plugin` test (`exit=0`), `KilnCustomFontTest` (3/3: `CustomSans` Regular `16sp` = `96dp`, Bold `24sp` = `180dp`, отличие от Inter ≥ 25 dp; `kilnLineBox` с фактической метрикой шрифта `1.60` обрезает `line-height: 20sp` до `20dp`; отсутствующий asset или незарегистрированное семейство бросает `IllegalStateException` с именем шрифта). |
| **2. Значки (`<svg>`)** | выполнено | `core/parse/svg.ts`, `core/ir/index.ts`, `core/api/jsx-runtime.d.ts`, `core/parse/{ui,elements}.ts`, `cli/lint/oxlint.mjs`, `targets/compose/emit/ui.ts`, `KilnSvg.kt` | `conformance/targets/svg.test.ts` (3/3: все фигуры, наследование, `currentColor`, `aria-hidden="true"` / `role="img"`+`aria-label`, `viewBox`, `KilnSvgShape.Group` только когда под `opacity < 1` более одной отрисовки, запрет выражений/`defs`/`transform`/отсутствия CSS-размера `KCSS0027`), `KilnSvgTest` (6/6: слитная запись `M5 3l14 9-14 9z` и дуги `a1 1 0 012 2`, 100 карточек делят один `Path`, 50 смен цвета → 0 рекомпозиций, клиппинг круга за пределами `viewBox`, попиксельный тест `<g opacity="0.5">` и фигуры `fill + stroke` с `opacity="0.5"` → однократное наложение `R ≈ 128`). |

### Причина сбоя шрифта в первом раунде (r1) и исправление (r2)

В первом раунде на снимке `rich-android.png` текст действительно рисовался системным шрифтом Roboto вместо пользовательского шрифта (прежнее утверждение в отчёте о совпадении шрифтов было ошибочным). Найдены две реальные причины:

1. В `targets/compose/runtime/ui/build.gradle.kts` регистрация через `variant.hostTests[UNIT_TEST_TYPE]?.sources?.assets?.addGeneratedSourceDirectory(...)` в AGP 8/9 для library unit tests возвращала `null`, поэтому задача `syncCompiledKiln34Assets` вообще не запускалась и каталог `kiln-fonts/` не попадал в `mergeDebugUnitTestAssets`.
2. `androidx.compose.ui.text.font.Font(path, assetManager, ...)` при отсутствующем файле в `AssetManager` молча проглатывает `IOException` и откатывается к системному шрифту Roboto. Поскольку в r1 тестовый шрифт был копией Inter под другим именем, отличить сбой по ширине строки было невозможно.

**Исправлено:**
- `targets/compose/runtime/ui/build.gradle.kts`: подключён `android.sourceSets.named("test") { assets.srcDir(compiledKiln34AssetsOutput.get().asFile) }` с явной зависимостью `merge*UnitTestAssets -> syncCompiledKiln34Assets`.
- `KilnRuntimeV2.kt`: `rememberKilnCustomFontFamily` явно проверяет `assets.open(spec.assetPath).use {}` и при отсутствии файла или незарегистрированном семействе бросает `IllegalStateException` с именем шрифта (никакого молчаливого отката).
- `tools/make-test-font.mjs` (лицензия Apache-2.0, как у репозитория): генерирует минимальные `.ttf` с резко отличными от Inter/Roboto метриками — `CustomSans` Regular (`advance = 1.0em`, `ascent = 1200`, `descent = -400`, `contentHeight = 1.60`) и Bold (`advance = 1.25em`, `contentHeight = 1.60`).
- `core/style/font-metrics.ts` + `KilnRuntimeV2.kt`: из SFNT-таблиц (`OS/2` при `USE_TYPO_METRICS` или `hhea`) на сборке извлекается `contentHeight`, передаётся в `KilnFontAsset` и используется в `Modifier.kilnLineBox(style)` вместо зашитого `InterContentHeight = 1.21f`.

### Места процентов с неизвестной базой (оставлены для KILN-39, п. 8 r2)

По п. 8 логика `BoxWithConstraints` для процентов с неизвестной базой не перерабатывалась; затронутые места:
- `targets/compose/emit/ui.ts`: `summarizeFlowChildren` (пометка `width`/`height` с `percent` для `childUsesPercent`), `planContainer` (`needsBwc`), `emitContainer` (`BoxWithConstraints`), `kilnDynamicSize` (`basisW`/`basisH` из `ctx.basisWExpr`/`ctx.basisHExpr`).
- `targets/compose/runtime/ui/src/main/kotlin/app/kiln/runtime/KilnRuntimeV2.kt`: `Modifier.kilnDynamicSize` (`basisW: Double?`, `basisH: Double?`).
- `targets/compose/runtime/ui/src/main/kotlin/app/kiln/runtime/KilnFlex.kt`: `KilnFlexItem` (`dynamicBasisW: Double?`, `dynamicBasisH: Double?`).

### Третий раунд (r3): слияние с `main` (KILN-39) и проверка стыков

Выполнено слияние с `main` (`6daaac7`, включающим KILN-39: `<dialog>`, Back, фокус поля, `caret-color`, проценты через `kilnSubcomposed`). Разрешены конфликты во всех 9 файлах с сохранением смысла обеих веток:
- `core/ir/index.ts`: `onFocus`/`onBlur` оставлены только у `<button>` и `<input>`, `style` и `<svg>` сохранены; `<svg onFocus>` даёт ту же ошибку сборки с подсказкой, что и `<div>`. `conformance/targets/attributes.test.ts` расширен на `svg` и `style` (3/3 зелёные на обеих целях).
- `targets/compose/emit/ui.ts` и `KilnRuntimeV2.kt`: в `KilnInput` объединены `placeholderColor`/`placeholderOpacity` и `onFocus`/`onBlur`/`ref`/`caretColor`. Проверено попиксельно (`CaretTest.caretKeepsTextColorWhenPlaceholderIsPresent`): при наличии `::placeholder` каретка сохраняет цвет текста (`#00ff00`), не цвет подсказки.
- `tools/docs.mjs`: объединены строки `<svg>` и интерфейс `Focusable`; генерируемые таблицы справочника пересобраны `node tools/docs.mjs` (`node tools/docs.mjs --check` → `exit=0`).
- `conformance/kiln34.golden.json` пересобран из Chromium (26 экранов).

Проверены стыки на Chromium и Android (`87651df`):
- `ref` на `<svg>`: работает одинаково с `<div>` на обеих целях (`.kilnRef(...)` в Compose, `ref={...}` в DOM); проверено компиляцией (`attributes.test.ts`) и в рантайме (`Rich.tsx`).
- `style={{ width: `${pct()}%` }}` в контейнере с неизвестной на сборке шириной:
  - потомок `flex: 1` в строке (`#flexBar`, контейнер `240px`): Chromium `96px → 192px`, Android `96dp → 192dp` без падений (`kilnSubcomposed`).
  - внутри `<dialog>` (`#dlgBar`, `width: 50%` = `480px`): Chromium `192px → 384px`, Android `192dp → 384dp` без падений.
- Свой шрифт `CustomSans` внутри `<dialog>` (`#dlgFont`, наследование от `.page`): ширина `"Movies"` (`16px`) в Chromium `96px`, на Android `96dp` (совпадает с метрикой `CustomSans`, 6 × 16).

## 2. Прогоны (на финальном коде r3)

### Полный `.orchestration/checks.sh` (`PLAYWRIGHT_BROWSERS_PATH=/mnt/sdc1/kiln-playwright`)

Все 21 шаг завершились с `exit=0` (`ALLDONE`, общее время `10m 21s`):

```text
install exit=0 0s
typecheck exit=0 2s
rt-logic exit=0 77s
nodetest exit=0 197s
rt-compose exit=0 135s
gplugin exit=0 12s
h-golden exit=0 71s
androidapp exit=0 84s
kilnhome exit=0 71s
h-variants exit=0 118s
h-focus exit=0 2s
h-contracts exit=0 4s
plasma exit=0 54s
testdiff exit=0 72s
h-ui exit=0 212s
h-scenario exit=0 5s
webapp exit=0 1s
why-ts exit=0 0s
why-lcss exit=0 0s
spec exit=0 0s
privacy exit=0 10s
ALLDONE
```

### Отдельные целевые прогоны r3

- `node --experimental-strip-types --test conformance/targets/attributes.test.ts`: `exit=0` (3/3, включая все атрибуты `<svg>` и `style`).
- `flock /tmp/kiln-checks.lock ./gradlew -p targets/compose/runtime/ui testDebugUnitTest --no-daemon --tests 'app.kiln.runtime.CompiledKiln34Test' --tests 'app.kiln.runtime.CaretTest' --tests 'app.kiln.runtime.KilnInputTest'`: `exit=0` (`1m 01s`).
- `node tools/docs.mjs --check`: `exit=0`.
- `python3 tools/check-privacy.py`: `privacy: 0 hits`.

## 3. Мутации

| № | Цель | Мутация | Упавший тест |
| --- | --- | --- | --- |
| M1 | Compose (Kotlin) | `KilnRuntimeV2.kt`: убрана проверка `raw >= 0.0` в `kilnDynamicSize` | `KilnDynamicSizeTest > invalidValuesFallBackToClassAndMinMaxApplies FAILED` |
| M2 | Web/Core (TS) | `core/style/emit.ts`: убрана печать `opacity: 1;` для `::placeholder` | `conformance/targets/placeholder.test.ts` FAILED |
| M3 | Core (TS) | `core/style/model.ts`: отключена фильтрация `usedFontFaces` (возврат `all`) | `conformance/targets/font-face.test.ts` FAILED |
| M4 | Compose (Kotlin) | `KilnSvg.kt`: сломана относительная команда `l` в `parseSvgPathData` | `KilnSvgTest > parsesCompactPathAndGluedArcFlags FAILED` |

## 4. Визуальная проверка (обновлённые снимки r2)

Снимки `fixtures/kiln34/src/Rich.tsx` с уникальным шрифтом `CustomSans` (`1.0em` Regular / `1.25em` Bold, `contentHeight = 1.60`) и сброшенной рамкой `<input>`:

- Chromium: [rich-chromium.png](kiln-38-shots/rich-chromium.png) — `Play` `64×25px`, `h1` высота `39px` (`24 × 1.60`), `<input>` `borderTopWidth = 0px`, полоса `80px → 160px`.
- Android (Robolectric): [rich-android.png](kiln-38-shots/rich-android.png) — `CustomSans` Regular `16sp` `"Movies"` = `96dp` (`6 × 16`), Bold `24sp` = `180dp` (`6 × 30`), полоса `80dp → 160dp`.

Просмотрены глазами: на обоих снимках отчётливо видны блочные глифы `CustomSans` (Bold в заголовке, Regular в кнопке, подсказке поля ввода и счётчике), отсутствуют рамки у `<input>`, совпадают цвета и формы обоих `<svg>` значков и полосы прогресса.

## 5. Что НЕ проверено

- Физические ТВ и эмулятор Android (запрещено правилами задачи).

## 6. Риски и дефекты вне объёма

- **Известная гонка вне объёма:** при параллельном запуске `nodetest` и `rt-compose` внутри `.orchestration/checks.sh` `lint.test.ts` может встретить `ENOENT` в `build/generated/compiled-remote-tests/project`, а `behaviour.mjs` в `h-ui` чувствителен к параллельной CPU-нагрузке. Отдельно `pnpm test` (600/600) и `pnpm --dir conformance ui` проходят с `exit=0`.
