**Брать `KilnFlex`.** Все пороги пройдены (56/57, 6/6, 4/4, 947 проверок вариантов), из 13 случаев раздела 3, где `FlexBox` расходится с Chromium, `kiln` закрывает 9, а `kiln-margins` — 12; на эмуляторе он нигде не медленнее сверх разброса. Перед встраиванием оркестратору решить маршрутизацию `kiln-margins` (её скорость на эмуляторе не мерялась).

# KILN-12 — `KilnFlex` против `FlexBox`

> **Статус:** сравнение выполнено, решение за оркестратором
> **Дата:** 2026-12-22
> **Связанные:** [решения](../decisions.md), [проект эмиттера](../dev/compose-emitter-v2.md), [расхождения CSS/Compose](../dev/compose-differences.md), [KILN-10](KILN-10.md)

## 1. Что сделано

- `KilnFlex.kt` возвращён из черновика `3af3e55` и сокращён: **486 строк** вместо 1196 ([код](../../packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnFlex.kt)). Только дети в потоке; размер контейнера, `padding`, фон и `position: absolute` — модификаторы эмиттера, как у `FlexBox`.
- Переключатель `KILN_FLEX_CONTAINER=flexbox|kiln|kiln-margins`, по умолчанию `flexbox`. Переменная объявлена входом задач генерации в `packages/gradle-plugin` и `packages/runtime-compose`.
- `kiln` меняет только ветку `FlexBox`, с одним исключением: контейнер, который родитель выравнивает по baseline, тоже становится `KilnFlex` (штатные `Row`/`Column`/`Box` не отдают baseline по правилу CSS; без этого #46 расходится на 28 dp).
- `kiln-margins` — третье значение, которого не было в задании: дополнительно отдаёт `KilnFlex` те `Row`/`Column`, у чьих детей есть отрицательный `margin`. Нужно для пункта 2.4 «что даст выбор `KilnFlex`».
- KCSS0014, 0015, 0016 в режимах `kiln*` пропускаются (временно, `packages/frontend/src/index.ts`).

Вывод обычного режима совпадает с `HEAD` (`25ba75d`) байт в байт: parity 65 файлов `.kt`, variants 100, `kiln-home` 4, `ui` 6, `scenario` 5, `contracts` 7.

## 2. Совпадения с Chromium (Robolectric)

| Набор | `flexbox` | `kiln` | `kiln-margins` |
| --- | --- | --- | --- |
| Раскладка, годные кейсы из 59 (порог 4 dp) | 53/57 | **56/57** | **56/57** |
| то же, ≤ 1 dp | 52 | 55 | 55 |
| Реальные экраны | 6/6 | 6/6 | 6/6 |
| Символьные | 4/4 | 4/4 | 4/4 |
| Варианты стилей, 947 проверок (худшее) | все, 0,32 dp, 2/255 | все, 0,32 dp, 2/255 | все, 0,32 dp, 2/255 |
| `negative-margin-tight-lines` (записано 8 dp) | 8 | 8 | **0** |
| `negative-margin-centred-text` (записано 8 dp) | 8 | **0** | **0** |

Единственный кейс вне 57 в режимах `kiln*` — #58: `z-index < 0` (KCSS0017), к flex не относится.

Тесты режим-зависимы (`CompiledLayoutParityTest`, `CompiledVariantsParityTest`, `HomePerformanceRegressionTest`); в обычном режиме ожидания не изменились. Допуски не менялись. В режимах `kiln*` записанному отличию разрешено закрыться.

## 3. Случаи, ради которых всё затеяно

Временные кейсы parity, в репозиторий не добавлены. Число — наибольшее расхождение с Chromium, dp. `flexbox` мерялся с тоже пропущенными диагностиками.

| Случай | Chromium | `flexbox` | `kiln` | `kiln-margins` | Запрет |
| --- | --- | --- | --- | --- | --- |
| #5 растущие с `max-width` | `b` x=60 w=90 | 20 (x=80 w=80) | 0 | 0 | KCSS0014 снимается |
| #13 `overflow: hidden` при сжатии | `a` w=140 | 60 (w=200) | 0 | 0 | KCSS0015 снимается |
| #24 baseline с `margin-bottom` | `a` y=20 | 0 | 0 | 0 | обход в эмиттере больше не нужен |
| #46 baseline вложенного контейнера | сосед y=34 | 28 (y=62) | 0 | 0 | KCSS0016 снимается |
| Размер по содержимому, `margin-left: -20px`, `gap: 0` | `c` x=40 w=100 | 100 (x=60, w=0) | 0 | 0 | — |
| Две строки заголовка, `margin-block: -1px` (колонка) | следующий y=42 | 4 (46) | 4 (остаётся `Column`) | 0 | только `kiln-margins` |
| Строка с `align-items: center`, у текста `margin-block: -2px` | следующий y=16 | 4 (20) | 0 | 0 | — |
| `stretch` при неизвестном размере родителя, `margin-top: -10px` | `c` y=−10 h=50 | 10 (y=0 h=40) | 0 | 0 | — |
| Растущий `flex: 1`, `margin-left: -20px` | `c` x=40 w=200 | 20 (60/180) | 20 (остаётся `Row`) | 0 | только `kiln-margins` |
| Сжимаемые 3×100 в 200, средний −20 | `c` x=53,34 w=73,33 | 13,16 (66,5/66,5) | 0,33 | 0,33 | — |
| `differsBy` tight-lines | `e` y=38 | 8 (46) | 8 (`Column`) | 0 | только `kiln-margins` |
| `differsBy` centred-text | `e` y=12 | 8 (20) | 0 | 0 | — |
| 9.7: колонка `overflow: auto`, `flex: 1` и блок 20 px | оба y=150 | 50 (y=100, h=0) | 50 (остаётся `Column`) | 50 (остаётся `Column`) | 0, только если отдать `KilnFlex` и эту колонку |
| 9.7: строка 150 в строке 100, `align-items: center` | y=−25 h=150 | 50 (y=0 h=100) | 0 | 0 | — |

`position: absolute` между отрицательными `inset` (раздел 5 расхождений) — не flex, не менялось и не мерялось.

Первый случай «по содержимому» у `flexbox` разошёлся сильнее записанного в разделе 5 (20 dp): в моём временном кейсе ребёнок `c` схлопнулся в ширину 0. Причину не разбирал.

KCSS0017 и KCSS0018 к контейнеру не относятся.

## 4. Найденные дефекты обычного режима (не чинил)

1. **Падение:** `VirtualList` прямым ребёнком flex-колонки, ставшей `FlexBox`: `IllegalStateException: Asking for intrinsic measurements of SubcomposeLayout layouts is not supported`. Воспроизведено на эмуляторе в **обоих** вариантах (`flexbox` и `kiln`) на release-сборке тестового экрана. `kiln-home` это не задевает. `KilnFlex` сам по себе это не лечит: ему тоже нужны intrinsics ребёнка, когда размер не задан.
2. **Стрелки без `FocusGroup`:** на том же стенде (`VirtualList` корнем, строки — `Button`, без `FocusGroup`) 12 нажатий «вниз» не сдвинули фокус с первой строки. Проверено на `flexbox`; причину не разбирал.
3. **Константа модуля в файле экрана:** `const SETTINGS = […]` рядом с компонентом даёт `K401 Unresolved reference 'SETTINGS'`; из отдельного модуля данных работает.

## 5. Скорость

### 5.1. Счётчики (`KilnFlexCostTest`, Robolectric)

Сумма `minIntrinsic` + `maxIntrinsic` по всем листьям, чередование строк и колонок, `align-items: stretch`. `measure` — один раз на лист у обоих во всех строках.

| Детей на контейнер, ширина | Глубина 1: `FlexBox` / `KilnFlex` | 3 | 5 |
| --- | --- | --- | --- |
| 1, помещается | 3 / 2 | 16 / 6 | 50 / 11 |
| 1, сжимается | 3 / 3 | 16 / 10 | 50 / 19 |
| 2, помещается | 6 / 4 | 128 / 80 | 1600 / 608 |
| 2, сжимается | 6 / 6 | 128 / 80 | 1600 / 608 |

Числа «4 / 96 / 1216» из задания относятся к другой форме дерева; здесь мерялась описанная выше.

С `align-items: baseline` в строках оба измеряют лист дважды (это Compose: после чтения baseline родитель переизмеряется, когда ребёнок сдвигается); intrinsics — 8 / 316 / 4136 у `FlexBox` и 4 / 100 / 608 у `KilnFlex` (2 ребёнка, глубины 1/3/5).

По ходу найдено и исправлено в `KilnFlex`: min-content колонки возвращал max-content; равенство суммы и доступного размера уходило в ветку сжатия; baseline ребёнка читался всегда, и из-за этого контейнер с двумя и более детьми измерялся дважды (на глубине 5 — 112 `measure` вместо 32).

### 5.2. Эмулятор

Эмулятор `tv34` (`emulator-5582`, Android 34 x86, образ `user`, 1920×1080, без окна, `-gpu host`, `-read-only`), release с R8, `cmd package compile -m speed -f` перед замером, `dexopt status=speed` у всех четырёх сборок. 7 пар прогонов на экран, чередование A B A B. Load average (1 мин) перед прогонами 0,6–2,0; сборок из worktree соседнего воркера скрипт в эти моменты не видел. Физический ТВ не трогался.

- **Настройки** (`bench/kiln-flex`): 30 строк в `VirtualList` (иконка, две строки текста, значение, `flex-wrap`). По умолчанию это `FlexBox` на строке и на колонке текста, в `kiln` — `KilnFlex`. Фазы: прокрутка (29 вниз, 29 вверх, пауза 150 мс) и пересборка ширины (20 нажатий OK, 960 ↔ 480 dp, значение переносится на свою строку). Снимки обоих вариантов после переноса совпали попиксельно.
- **Главная** (`bench/ui-proto/kiln-home`, 4 `FlexBox`/`KilnFlex`): 93 нажатия. Картинки (постеры от прошлого замера) раздавал уже работавший на порту 8765 сервер основной копии, задержка по умолчанию — для обоих вариантов одинаково. Снимки обоих вариантов в двух положениях совпали попиксельно (отдельный запуск после замера).

«Раскладка» — сумма секций трассы `AndroidOwner:measureAndLayout` и `compose:lazy:prefetch:measure` за фазу. Медиана (минимум–максимум), мс.

| Экран, фаза, метрика | `flexbox` | `kiln` | Вывод |
| --- | --- | --- | --- |
| Настройки, прокрутка: кадр p50 / p95 | 16 / 16 | 16 / 16 | равно |
| Настройки, прокрутка: janky, кадров | 14 (14–14) | 14 (13–14) | равно |
| Настройки, прокрутка: раскладка, всего | 59 (46–60) | 52 (48–53) | меньше разброса |
| Настройки, прокрутка: раскладка p95 | 0,27 (0,21–0,28) | 0,20 (0,19–0,21) | `kiln` быстрее |
| Настройки, ширина: кадр p50 / p95 | 16 / 16 | 16 / 16 | равно |
| Настройки, ширина: раскладка, всего за 20 | 15,9 (15,7–16,1) | 13,8 (13,4–14,0) | `kiln` быстрее на 13% |
| Настройки, ширина: раскладка p50 | 0,57 (0,53–0,57) | 0,43 (0,42–0,45) | `kiln` быстрее |
| Настройки, старт `TotalTime` | 206 (191–567) | 194 (186–206) | меньше разброса |
| Главная, кадр p50 | 18 (16–19) | 18 (18–19) | равно |
| Главная, кадр p95 | 22 (20–23) | 21 (20–22) | меньше разброса |
| Главная, janky, кадров | 6 (5–8) | 7 (6–10) | меньше разброса |
| Главная, раскладка, всего | 260 (221–273) | 258 (207–282) | меньше разброса |
| Главная, раскладка p95 | 0,94 (0,72–0,97) | 0,94 (0,70–0,97) | равно |

Старт Главной в первой серии выглядел хуже у `kiln` (медиана 404 против 299, разброс 278–510 против 203–504), поэтому перемерен отдельно: по 15 запусков без трассировки, порядок в паре чередуется.

| Старт, `am start -W`, мс | `flexbox`: медиана, квартили | `kiln`: медиана, квартили |
| --- | --- | --- |
| Главная | 359 (349–381) | 368 (353–410) |
| Настройки | 193 (184–209) | 194 (179–206) |

Разница меньше разброса; верхний квартиль Главной у `kiln` выше на 29 мс — это единственное место, где стоило бы перепроверить на ТВ.

Эмулятор один раз упал с `SIGSEGV` в `qemu` до начала замеров; после перезапуска прогоны прошли без сбоев.

## 6. Что останется невыразимым и почему

- **Отрицательный `margin` в `Row`/`Column`/`Box`.** `KilnFlex` решает это только там, где он стоит. Чтобы закрыть всё, компилятор должен отдавать ему и такие `Row`/`Column` (`kiln-margins`).
- **9.7, колонка `overflow: auto`** остаётся `Column`; закрывается той же маршрутизацией.
- **KCSS0017** (`z-index < 0`), **KCSS0018** (`transform`), `overflow-wrap: normal`, `@keyframes` с разными списками — не про контейнер.
- **Ребёнок без intrinsics** (`VirtualList`, `BoxWithConstraints`) там, где размер зависит от содержимого, — ограничение Compose (`SubcomposeLayout`), раздел 4.
- **Baseline контейнера без своих baseline-детей**, когда его выравнивает не компилятор (родитель не из Kiln), берётся по правилу Compose (минимальный среди детей), а не первого элемента.
- **Baseline стоит повторного прохода**: один лишний `measure` на раскладку при сдвиге ребёнка, как у `Row` и `FlexBox`.

## 7. Размер

| Что | Строк |
| --- | --- |
| `KilnFlex.kt` | 486 (черновик — 1196) |
| Эмиттер (`ui-compose.ts`, `compose-layout.ts`), добавлено на время сравнения | около 150 |
| `KilnFlexCostTest.kt` | 125 + `KilnFlexBaselineTest.kt` 46 |

## 8. Что удалить и снять при встраивании

- `packages/cli/src/ui-compose.ts`: вывод `FlexBox(...)` и `flexCfg`; сборку `.flex { }` в `buildParentScopeMod` (`flexOps`, `basis(kilnFloorPxDp(...))`); `needsInnerClampBox` и `clampGroup`, если проверка подтвердит, что `KilnFlex` держит `max-*` сам; ветку `flexbox` в `emitMainAutoSpacer`; `alignSelf { it.measuredHeight - … }` (#24).
- Там же: `overlapping`, `stretchedSize`, `absorbNegativeSpacing` — только если выбран вариант `kiln-margins`; иначе они остаются для `Row`/`Column`.
- `packages/cli/src/compose-layout.ts`: `ktFlexBoxConfigExpr`, `ktFlexJustify`, `ktFlexAlignItems`, `ktFlexAlignContent`, `kilnFlexContainer()`.
- `packages/frontend/src/index.ts`: проверки KCSS0014, KCSS0015, KCSS0016 и временный пропуск по `KILN_FLEX_CONTAINER`; записи в `spec/diagnostics.json` и документации.
- Переменная `KILN_FLEX_CONTAINER` в `KilnPlugin.kt`, `KilnTask.kt`, `runtime-compose/build.gradle.kts`, `generate-compiled-parity.mjs`; режим-зависимые ветки в трёх тестах; эталоны `packages/cli/test/golden/ui`.

Этот список по коду не проверялся удалением: перед удалением каждого имени нужен поиск других вызовов.

## 9. Проверки

Финальный код; `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright` там, где указано. После этих прогонов менялась только документация.

| Команда | Exit | Время, с |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | 0 | <1 |
| `pnpm typecheck` | 0 | 2 |
| `pnpm test` (126 тестов) | 0 | 10 |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | 0 | 5 |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness variants --check` | 0 | 32 |
| `./gradlew -p packages/runtime-compose test --no-daemon --rerun-tasks` (80 тестов) | 0 | 56 |
| `./gradlew -p packages/gradle-plugin test --no-daemon` | 0 | 98 |
| `./gradlew -p fixtures/android-app assembleDebug --no-daemon` | 0 | 56 |
| `./gradlew -p bench/ui-proto/kiln-home assembleRelease --no-daemon` | 0 | 45 |
| `KILN_FLEX_CONTAINER=kiln ./gradlew -p packages/runtime-compose test --no-daemon --rerun-tasks` (80 тестов) | 0 | 87 |
| `KILN_FLEX_CONTAINER=kiln ./gradlew -p bench/ui-proto/kiln-home assembleRelease --no-daemon` | 0 | 47 |
| `KILN_FLEX_CONTAINER=kiln-margins ./gradlew -p packages/runtime-compose test --no-daemon --rerun-tasks` (80 тестов) | 0 | 86 |
| сравнение сгенерированного `.kt` с `HEAD` в обычном режиме (временный скрипт) | 0 | 18 |
| `python3 tools/check-spec.py` | 0 | <1 |
| `python3 tools/check-privacy.py` (по готовому отчёту) | 0 | <1 |

Изменено: `packages/cli` (`ui-compose.ts`, `compose-layout.ts`), `packages/frontend/src/index.ts`, `packages/gradle-plugin` (2 файла), `packages/runtime-compose` (`KilnFlex.kt`, сборка, генератор parity, 5 тестов), `bench/kiln-flex` (новый стенд), этот отчёт. Инструменты: Compose BOM `2026.12.00`, Gradle 9.9.1, `tsrs`.

## 10. Мутации

Каждая применялась отдельно к финальному `KilnFlex.kt`, режим `kiln`, файл после этого восстановлен.

| Мутация | Что упало |
| --- | --- |
| Убрать автоматический минимум при сжатии | parity `automatic-min-visible` (60 dp) и `CompiledVariantsParityTest` |
| Не учитывать `clips` | parity `automatic-min-hidden` (#13) |
| Не повторять распределение после зажима | parity `grow-refreeze-at-max` (#5), `shrink-refreeze-at-min` |
| Обнулить отрицательный `marginLeft` | `CompiledVariantsParityTest` (20 dp) |
| Читать baseline ребёнка всегда | `KilnFlexCostTest` |
| Не читать baseline первого ребёнка при `reportsBaseline` | сначала ничего (в #46 первый элемент без текста); добавлен `KilnFlexBaselineTest`, он падает (10 dp вместо 15) |

Для веток эмиттера, Gradle-плагина и пропуска диагностик отдельные мутации не делались.

## 11. Не проверено

- Физический ТВ.
- Скорость `kiln-margins` на эмуляторе и его `kiln-home assembleRelease`.
- `pnpm --dir packages/logic run test:diff` (логика не менялась).
- RTL, `flex-wrap` с `align-content` и `gap` в процентах в `KilnFlex` отдельными кейсами не проверялись сверх того, что есть в наборах parity.
- Что изменение значения `KILN_FLEX_CONTAINER` перезапускает задачи Gradle: проверено только тем, что сборки двух вариантов подряд дали разный код, отдельного теста нет.

## 12. Как повторить замер

`bench/kiln-flex` — экран из 30 строк настроек и `measure.py`. Нужны: две сборки (`KILN_FLEX_CONTAINER=flexbox|kiln ./gradlew -p bench/kiln-flex assembleRelease`), `cmd package compile -m speed -f <пакет>`, для Главной — сборки `bench/ui-proto/kiln-home` с суффиксом `applicationId` по значению переменной и `<profileable>` в манифесте (временная правка, в репозиторий не внесена) и `fixture/serve.py`.

```bash
python3 bench/kiln-flex/measure.py --serial emulator-5582 --runs 7 --max-load 4 --out <каталог>
```
