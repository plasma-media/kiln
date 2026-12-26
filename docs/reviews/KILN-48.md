# KILN-48: `itemSize` у `VirtualList`; прокрутка через padding

> **Статус:** сделано
> **Связанные:** [списки](../guide/reference/lists.md), [раскладка](../guide/reference/layout.md), [отличия Compose](../dev/compose-differences.md)

## Дефекты

Оба воспроизведены тестом `CompiledKiln48Test` до правки (893 различия с Chromium; заодно `Scroll` с `position: absolute`-детьми не прокручивался вовсе).

- **A.** `itemSize` не задавал размер элемента: ящик равнялся содержимому.
- **B.** Прокручиваемый контейнер обрезал по краю содержимого, а не по краю padding.

## Правка

**A** (`81ac540`, дополнено в `23e43d7`):

- `KilnRuntimeV2.kt:1397` — существующий `Box`-обёртка элемента получает `width`/`height` = `itemSize`. Новых узлов и subcomposition нет.
- `targets/compose/emit/ui.ts:1393` (`listItemExtent`) — проценты и растяжение корня элемента считаются от `itemSize`; `ui.ts:1782` — корень с явным размером больше ящика переполняет его, а не сжимается.
- Без `itemSize` ящик не меняется. `estimatedItemSize` остаётся только оценкой.

**B** (`a908e38`):

- `ui.ts:3316` — на самом контейнере остаются рамка и обрезка по внутреннему краю рамки (`.clipToBounds()` или форма с внутренними радиусами); padding перенесён внутрь прокручиваемого содержимого.
- `KilnFocusScroll.kt:376` (`kilnScrollport`) — слой `position: absolute`-детей занимает область прокрутки и прокручивается вместе с содержимым.
- `KilnRuntimeV2.kt:1374` — у `VirtualList` обрезка приходит аргументом `scrollport`; padding списка и раньше шёл в `contentPadding`.

## Покрытие

35 случаев в `conformance/kiln48.cases.json` (экраны `fixtures/kiln48`), эталон — Chromium: прямоугольники и цвет каждые 10 px (край обрезки) в начале, середине и конце прокрутки.

- Padding: px, %, `class`, `@media`; `border`, `border-radius`, `overflow: hidden`; проценты и `min-height: 100%` детей; `position: absolute`; подвал после последней строки; непереполненный контейнер; вторая ось; горизонтальная прокрутка; `scroll-snap-align` start/center/end; `contentPadding` у `VirtualList`.
- `itemSize`: обе оси; элемент уже, равен и шире; корень 100%, 50%, фиксированный, auto, с margin и padding; компонент, в том числе без своего корня (экран `Rootless`); gap; `VirtualList` в `VirtualList`; меняющееся число элементов; прокрутка к сфокусированному.

## Мутации

Все на Compose (веб-цель не менялась); каждая поймана `CompiledKiln48Test`.

| Мутация | Различий |
| --- | --- |
| Обёртка без размера | 232 |
| Без `unbounded` wrap | 15 |
| Без базы процентов | 242 |
| Padding до прокрутки | 154 |
| Без обрезки | 11 |
| Внешние радиусы вместо внутренних | 6 |
| Слой absolute с `matchParentSize` | 6 |

## Не хуже

- Снимок `.orchestration/snapshot.mjs`, 471 запись, 0 ошибок сборки. Против `main` 219c8b4: 36 различий (18 `.kt` и 18 карт), только `.clipToBounds()` и аргумент `scrollport =`. DOM и логи сборки не изменились.
- Против `base48.json`: 78 различий (39 `.kt` и 39 карт); столько же даёт сам `main` (изменения KILN-51 и KILN-47, внесённые после базы).
- Эталон UI `cli/test/golden/ui/Screen_Controls.kt`: добавлен только `.clipToBounds()`. Что обрезка по этому краю совпадает с Chromium, проверяют пиксели `CompiledKiln48Test`.
- `conformance/variants.cases.mjs`, случай `auto-height-list-in-auto-column`: добавлен `itemSize: null`. Эталон этого набора — обычный HTML, он не знает `itemSize`, и после правки A шаг расходился с ним. Вариант с `itemSize` сверяется с настоящим DOM-списком экраном `Auto`. Эталоны variants не менялись.

## Эмулятор

`assembleDebug` копий обоих проектов из `kiln-pin/kiln-defects` — успешно. Свой эмулятор tv34, порт 5590, после прогона остановлен. Снимки смотрел сам:

- `virtual-list-item-size`: квадраты идут с шагом 156 dp.
- `scroll-padding-clips`: видны 4 строки, четвёртая — внутри нижнего padding.
- `FATAL EXCEPTION` нет.

## Не проверено

- Физические устройства.
- D-pad в `CompiledKiln48Test`: экраны `Keys*` переводят фокус через `RequestFocus`, без `FocusGroup`. Движение D-pad проверено разовой пробой.
- `:hover` как условие padding (тот же путь вариантов, что `class` и `@media`).
- `position: absolute` внутри непозиционированного `Scroll`.
- `initialFocus` и prefetch отдельными случаями: их код не менялся, prefetch уже берёт `itemSize`.

## Найдено вне задачи (не исправлялось)

- Веб-цель: спейсеры виртуального `VirtualList` не учитывают gap (8–10 px в середине прокрутки).
- D-pad на несобранный элемент `VirtualList`: Compose ставит его в начало списка, браузер подматывает минимально. Так же без `itemSize`.
- Без `FocusGroup` D-pad по кнопкам горизонтального списка фокус не двигает; на сборке с `main` так же.
- Несколько корней в элементе списка накладываются; `width: %` без `itemSize` даёт 0 (обе строки уже в отличиях).
- `overflow: hidden` с прозрачной рамкой у непрокручиваемого элемента обрезает по внешнему краю.

## Проверки

Полный `checks.sh` на последнем коде: 21/21, все exit 0 (после него менялся только этот отчёт).

| Шаг | Время, с |
| --- | --- |
| `pnpm typecheck` | 2 |
| `pnpm test` (781 из 781) | 187 |
| `rt-compose` | 201 |
| `h-ui` (с `kiln48.mjs --check`, 35 случаев) | 308 |
| `h-variants` | 93 |
| `gplugin` | 159 |
| `kilnhome`, `plasma` | 68, 45 |

Последним — `python3 tools/check-privacy.py`.
