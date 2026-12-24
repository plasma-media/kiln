# KILN-20 — `scroll-snap-type`, `scroll-snap-align`, `scroll-padding`

> **Цель:** отчёт исполнителя по задаче KILN-20.
> **Статус:** сдан на приёмку
> **Обновлено:** 2026-12-23
> **Связанные:** [решения](../decisions.md), [отличия Compose](../dev/compose-differences.md), [таблица случаев](../../conformance/scroll.cases.json)

## 1. Что сделано

| Пункт | Статус | Где | Чем подтверждено |
| --- | --- | --- | --- |
| Правило 1: минимальная прокрутка, длинный элемент по началу, 30 % нет | сделано | `targets/compose/runtime/ui/src/main/kotlin/app/kiln/runtime/KilnFocusScroll.kt:64`, `targets/web/runtime/src/scroll-snap.ts:10` | общая таблица на обеих целях |
| Правило 2: `start`, `center`, `end` с учётом `scroll-padding`, у краёв по содержимому | сделано | там же | общая таблица на обеих целях |
| Правило 3: `none` и чужая ось как правило 1 | сделано | там же | таблица, колонка `none`; `ColumnWithoutProperties`, вложенные случаи |
| Правило 4: касание и инерция в `VirtualList` | сделано, для `Scroll` в Compose нет | `KilnFocusScroll.kt:233`, `KilnRuntimeV2.kt:952` | `touchSettlesAnItemAtItsPlace` (Compose); в вебе CSS snap браузера, тестом не проверено |
| 1. Каталог и диагностика | сделано | `spec/css/catalog.json`, `spec/diagnostics.json`, `core/style/index.ts:176`, `core/parse/index.ts:837` | фикстуры `spec/css/fixtures/{scroll-snap,bad-scroll-snap}`, `cli/test/scroll-snap.test.ts` |
| 2. Compose: свой `BringIntoViewSpec` на контейнер | сделано | `KilnFocusScroll.kt:201`, `:223`, `KilnRuntimeV2.kt:952` | `CompiledScrollTest` на TSX, собранном компилятором |
| 2. Статический поиск `align`, `KCSS0019` | сделано | `targets/compose/emit/snap-check.ts`, `targets/compose/check.ts:18` | `cli/test/scroll-snap.test.ts:46` |
| 2. Карточка меняет ширину при фокусе | сделано | `KilnFocusScroll.kt:164`, `targets/compose/emit/ui.ts:2233` | `cardKeepsItsPlaceWhileTheNeighbourShrinks` |
| 3. Веб | сделано по решению координатора | `targets/web/runtime/src/scroll-snap.ts`, `targets/web/emit/ui.ts` | `conformance/scroll.mjs`, 422 положения |
| 4. Прототип: только CSS | сделано | `bench/ui-proto/kiln-plasma/web/src/screens/Home.module.css` | сборка Compose; TSX не менялся |
| 5. Тесты, негативные случаи, мутации | сделано | разделы 2 и 3 | — |

### Веб: почему не `scrollIntoView`

Задание сначала требовало `scrollIntoView` с `nearest`. Замер в headless Chromium (ряд 500 px, 8 карточек по 120 px, `mandatory`) показал расхождение с правилами:

| Случай | Chromium `scrollIntoView` | По правилам |
| --- | --- | --- |
| `start`, padding 0, фокус на 4-й карточке (счёт от 0) | 0 | 360 |
| `start`, фокус на 5-й | 120 | 460 |
| `center`, фокус на 4-й (счёт от 0) | 0 | 170 |
| без snap, карточка 700 px, назад от 1040 | 560 | 360 |

Координатор решил: рантайм сам считает позицию и ставит `scrollLeft`/`scrollTop` только контейнерам Kiln, `scrollIntoView` не вызывает, CSS snap выводится как есть. Прокрутка в вебе мгновенная, `scroll-behavior` не добавлен. Значения берутся из `getComputedStyle`, поэтому `@media` и классы действуют.

### Изменён чужой тест

`KilnFocusPivotTest.kt`: проверки pivot теперь передают `align = Start`. Прежнее ожидание с ограничением точки привязки заменено на выравнивание по началу, как в CSS (−27.6): CSS привязку не ограничивает. Тест переименован в `shiftAboveHalfPixelIsPreserved`.

### Диагностика запрещённых значений

`spec/css/fixtures/bad-scroll-snap.{css,json}`:

| Строка:столбец | Значение | Код |
| --- | --- | --- |
| 1:24 | `scroll-snap-type: x proximity` | `KCSS0021` |
| 2:24 | `block mandatory` | `KCSS0021` |
| 3:24 | `inline mandatory` | `KCSS0021` |
| 4:24 | `both mandatory` | `KCSS0021` |
| 5:24 | `x` | `KCSS0021` |
| 6:25 | `scroll-snap-align: start center` | `KCSS0021` |
| 7:25 | `scroll-snap-align: block` | `KCSS0021` |
| 8:22 | `scroll-padding: 10%` | `KCSS0003` |
| 9:27 | `scroll-padding-left: -1px` | `KCSS0002` |
| 10:22 | пять значений `scroll-padding` | `KCSS0002` |

`KCSS0020` — предупреждение: свойство контейнера не на `VirtualList` и не на `Scroll`. `KCSS0019` — ошибка: `align` нельзя узнать при сборке или он разный у элементов.

## Доработка после проверки на tv36x64

Координатор сравнил прототип с эталоном: горизонтальный ряд совпадает, по вертикали столбец сдвигался минимально и оставлял сверху низ прошлого ряда. Причина — в задании столбцу не были заданы свойства. Добавлено в `Home.module.css`: `.rowsList { scroll-snap-type: y mandatory; }`, `.rowBlock { scroll-snap-align: start; }`. TSX не менялся.

Случая «`x mandatory` внутри `y mandatory`» в тестах не было (`Nested` — `center` во внешнем столбце). Добавлен экран `NestedSnap` и общие шаги `rowsInColumn` в `conformance/scroll.cases.json`: вниз, вверх, вправо после движения вниз, последние ряды, где прокручивать некуда, и обратно. Проверяют `snappingRowsInsideASnappingColumn` (Compose) и `conformance/scroll.mjs` (веб).

Прогоны после доработки (полный `checks.sh` по указанию координатора не повторялся):

- `pnpm --dir conformance scroll` — `exit=0`, `scroll: OK (473 positions)`.
- `./gradlew -p targets/compose/runtime/ui test --no-daemon --rerun-tasks` — `exit=0`, 1 мин 50 с, 102 теста, 0 падений.
- `pnpm test` — `exit=0`, 186 из 186.
- `node cli/bin/kiln.mjs build --config bench/ui-proto/kiln-plasma/kiln.config.json --target compose` — `exit=0`.
- `./gradlew -p bench/ui-proto/kiln-plasma assembleRelease --no-daemon` — `exit=0`, 84 с.

Мутация «у столбца в `NestedSnap` нет `scroll-snap-type`» роняет обе цели: веб 15 из 473 (ожидалось 0, было 120), Compose — новый тест. Новый вид прототипа на tv36x64 не проверен.

## 2. Прогоны

`K=<worktree> bash .orchestration/checks.sh` — дошёл до `ALLDONE`, все строки `exit=0`:

| Проверка | Секунды | Проверка | Секунды |
| --- | --- | --- | --- |
| `install` | 0 | `webapp` | 1 |
| `typecheck` | 0 | `rt-logic` | 26 |
| `nodetest` | 45 | `rt-compose` | 111 |
| `h-golden` | 19 | `gplugin` | 82 |
| `h-variants` | 62 | `androidapp` | 31 |
| `h-focus` | 2 | `kilnhome` | 60 |
| `h-contracts` | 5 | `testdiff` | 24 |
| `h-ui` | 32 | `plasma-flexbox` | 114 |
| `h-scenario` | 3 | `spec` | 1 |
| `why-ts`, `why-lcss` | 0 | `privacy` | 1 |

Отдельно после этого:

- `pnpm test` — `exit=0`, 18 с, 186 из 186.
- `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir conformance scroll` — `exit=0`, 30 с, `scroll: OK (422 positions)`.
- `python3 tools/check-privacy.py` по готовому отчёту — `exit=0`.

Каталог `/tmp/k16c` после моего прогона перезаписал следующий, чужой запуск `checks.sh`; числа выше взяты из вывода моего.

## 3. Мутации

Каждая мутация вносилась в код, после прогона файл восстановлен.

| Мутация | Цель | Что упало |
| --- | --- | --- |
| Убрана подмена `LocalBringIntoViewSpec` (системное поведение) | Compose | таблицы list, column, scroll; вложенные; `columnWithoutProperties`; рост карточки |
| `scroll-padding` игнорируется | Compose | таблицы list, column, scroll; вложенные; столбец |
| Вложенный список берёт правила внешнего | Compose | `rowInsideAColumnKeepsItsOwnValues`, `columnWithoutProperties` |
| Убран `kilnRevealResized` | Compose | рост без snap, новый элемент: ожидалось 200, было 360 |
| `scrollIntoView` с `nearest` вместо своего расчёта | веб | 99 расхождений (например, ожидалось 0, было 200) |
| `scroll-padding` игнорируется | веб | 62 расхождения |
| Выравнивание вложенного уходит во внешний контейнер | веб | вложенные: ожидалось 220, было 100 (2 расхождения) |
| Нет повторного расчёта по `transitionend` и `ResizeObserver` | веб | 7 расхождений (рост карточки, материализация длинных) |
| Фокус от указателя прокручивает | веб | ожидалось 480, было 20 |

Если убрать только слушатели `transitionend`, тесты проходят: тот же случай покрывает `ResizeObserver`.

## 4. Визуальная проверка

Не проводилась: вид элементов не менялся, положения прокрутки проверены числами в Chromium и Robolectric с допуском 1 px.

## 5. Что не проверено

- ТВ и эмулятор: по заданию не запускались; `tv36x64` проверяет оркестратор.
- Прототип `kiln-plasma` на устройстве и глазами: только сборка.
- Касание и инерция в вебе: это поведение CSS snap браузера.
- Письмо справа налево.
- Браузеры Tizen и webOS.

## 6. Риски и вопросы

- Плавность Compose против мгновенной прокрутки веба и отсутствие прилипания `Scroll` в Compose записаны в [отличиях](../dev/compose-differences.md).
- `scroll-snap-type: inherit` в Compose считается `none`.
- Материализация в вебе: положение после `scrollToKey` исправляет первый вызов `ResizeObserver`.
- Таблица в `conformance/scroll.mjs` подключена к скрипту `ui`, чтобы её запускал общий `checks.sh`.
- Вне задания: веб-`Scroll` по умолчанию не flex-контейнер, а Compose раскладывает его как flex; в тестовых экранах `display: flex` задан явно.

## 7. Версии и файлы

Node 26.15.0, pnpm 12.5.1, Kotlin 2.4.21, Compose 1.13.1, Playwright 1.58.2 (Chromium 1208).

Изменённые файлы: `git diff --stat 59e5a20..HEAD`. Главные: `KilnFocusScroll.kt`, `KilnRuntimeV2.kt`, `targets/compose/emit/{ui,snap-check}.ts`, `targets/web/{emit/ui.ts,runtime/src/scroll-snap.ts}`, `core/{parse,style}/index.ts`, `spec/`, `conformance/{scroll.cases.json,scroll.mjs,scripts/}`.

### Снимок сгенерированного кода

`node .orchestration/snapshot.mjs` против `/tmp/k16/base19.json`: 446 записей, ошибок сборки 0. После доработки изменились 34 записи:

| Файлы | Цели | Причина |
| --- | --- | --- |
| `dom/ui-primitives.tsx` (все конфиги с DOM) | веб | `Scroll` и `VirtualList` помечены `data-kiln-scroll` и подключают расчёт положения |
| `Screen_Controls.kt` и карта (`basic`, `ui`; три контейнера) | Compose | `Scroll` обёрнут в `KilnScrollViewport` |
| `Screen_Home.kt`, карта, `css-ir.json` (`kiln-plasma`; три контейнера) | Compose | новые свойства из CSS пункта 4 |
| `dom/ui-primitives.tsx`, `styles.css` и карта, `css-ir.json` (`kiln-plasma`) | веб | то же |
| `:log` (`kiln-plasma`, все четыре сборки) | обе | предупреждение `KCSS0011` переехало со строки 188 на 190: в CSS добавлены две строки |

Kotlin снимка компилируется сборками `androidapp`, `kilnhome`, `plasma-flexbox` из раздела 2.
