# Раскладка CSS в Compose

> **Цель:** описать вход Kotlin-рантайма раскладки и проверку его геометрии.
> **Статус:** действует
> **Обновлено:** 2026-12-23 (KILN-27) · **Решения:** 2026-12-19, 2026-12-21, 2026-12-22
> **Связанные:** [CSS IR](css.md), [каталог](../../spec/css/catalog.json), [диалект](../../spec/css/dialect.json), [фикстуры](../../conformance/fixtures.json)

## Сейчас: `KilnFlex`

Единственный flex-контейнер сгенерированного кода — `KilnFlex(modifier, KilnFlexStyle) { … }`, свойства
ребёнка передаёт `Modifier.kilnFlexItem(KilnFlexItem)` ([код](../../targets/compose/runtime/ui/src/main/kotlin/app/kiln/runtime/KilnFlex.kt)).
`Row`/`Column`/`Box` компилятор берёт там, где результат доказуемо равен CSS
([эмиттер](compose-emitter-v2.md)). Размер, отступы, краска и `absolute`-дети — модификаторы и
оборачивающий `Box`. Геометрию проверяют `CompiledLayoutParityTest` и `CompiledVariantsParityTest`,
цену вложенности — `KilnFlexCostTest`. Разделы «Kotlin API» и «Стенд» ниже описывают прежний рантайм
`KilnLayout`/`LayoutNode`, удалённый в KILN-10.

## Kotlin API

Пакет `app.kiln.runtime` предоставляет `KilnLayout(root, modifier)` и
`LayoutNode(key, style, children, intrinsic, modifier, content)`. Эмиттер
передаёт дерево с устойчивыми уникальными ключами и результатом каскада CSS.
`modifier` узла применяется к border-box, `content` размещается в content-box.
Внешний `modifier` применяется ко всему дереву. Стиль меняется передачей
обновлённого дерева при рекомпозиции.

| Поля `LayoutStyle` | Вход |
| --- | --- |
| `display` | `Flex`, `InlineFlex`, `Block`, `InlineBlock`, `None`. `None` исключает всё поддерево из композиции и размещения. |
| `direction`, `wrap`, `grow`, `shrink`, `basis` | Направление row/column, перенос и три longhand после раскрытия `flex`. `basis = null` использует основной размер или intrinsic. Процент на неопределённой оси использует intrinsic. |
| `justifyContent`, `alignItems`, `alignSelf`, `alignContent` | Ключевые слова выравнивания из каталога. `alignSelf = Auto` берёт групповое значение при раскладке flex. |
| `rowGap`, `columnGap` | Интервалы в dp между элементами и линиями. |
| `width`, `height`, `minWidth`, `minHeight`, `maxWidth`, `maxHeight` | `LayoutLength(dp, percent)`. Для `calc()` передаются оба коэффициента, процент 50 означает 50%. При `percent = null` длина определена без базы. `0%` требует базу. `null` для размера означает `auto`, для максимума означает отсутствие ограничения. |
| `margin`, `padding`, `border`, `boxSizing`, `aspectRatio` | Физические стороны `LayoutEdges(top, right, bottom, left)`. У поля `margin` сторона `null` означает `auto`. `border` содержит уже вычисленную ширину рамки в dp с учётом `border-*-style`. Отношение задаётся как ширина, делённая на высоту. |
| `position`, `inset`, `zIndex`, `overflow` | Статическая, относительная или абсолютная позиция, физические inset, порядок рисования и `Hidden` для обрезки потомков по padding-box. `zIndex = null` означает `auto`. |
| `layoutDirection` | Горизонтальный LTR/RTL, при `null` наследуется от родителя или хоста Compose. `margin-block` понижается в верхнее и нижнее поля в CSS-компиляторе. |

`LayoutIntrinsic(minWidth, maxWidth, height, baseline)` описывает метрики
листа в dp. Колбэки получают ширину области содержимого и могут вызываться
в процессе определения размеров. Они должны возвращать результат без
побочных эффектов. Прямоугольник фиксированного размера можно задать через
`LayoutIntrinsic(width, height)`. Для текстового листа и отрисовки CSS используются
[входы KILN-04b2](paint.md), фокус подключается в KILN-04c.

Рантайм вычисляет размеры линий и позиции по CSS Flexbox Level 1. Ширина
и высота окна берутся из ограничений хоста Compose. Расчёт ведётся в dp.
На границе с Compose каждая координата края переводится в физические px
и округляется до ближайшего целого, при половине в сторону большего числа.
Размер в px равен разности двух округлённых краёв, поэтому общая граница
соседних коробок получает одну координату.

Композиция плоская и упорядочена по CSS-порядку рисования. Геометрия,
наследование направления, содержащий блок и обрезка берутся из дерева
`LayoutNode`. Модификаторы узла должны сохранять измеренный CSS-размер и
позицию. Поддерево кода, переданное в `content`, использует обычную
раскладку Compose внутри выделенного content-box.

## Границы диалекта

- Grid, обратные направления flex, вертикальный режим письма, проценты
  в gap и значения overflow вне `visible` и `hidden` отклоняются CSS-компилятором
  как неподдерживаемое свойство или значение (`KCSS0001`, `KCSS0002`, `KCSS0003`).
- `block` и `inline-block` представляют изолированные примитивы. Их коробки
  участвуют в flex-раскладке родителя. Общий блочный и строчный потоки,
  в том числе схлопывание полей, находятся за пределами диалекта.
  Если по статическим классам и прямым дочерним примитивам однозначно
  виден блочный поток, парсер выдаёт `KCSS0002` на `display`.
  Рантайм проверяет это ограничение после вычисления динамических стилей.

## Стенд

`fixtures.json` содержит деревья, нормализованные CSS-longhand и размеры
окон в dp. Playwright строит HTML, измеряет `getBoundingClientRect()`
и при наличии контрольных точек считывает верхний элемент. Для собственного
содержимого листа используется синтетический блок с заданными метриками.
Robolectric монтирует `KilnLayout` в ComposeView, измеряет фактические
координаты и размеры через `onGloballyPositioned` и рисует заливки разных
цветов для контрольных точек перекрытия и обрезки.

```sh
./gradlew -p targets/compose/runtime/ui test
./gradlew -p targets/compose/runtime/ui test -PlayoutTolerance=1
```

Сравниваются `x`, `y`, ширина и высота. Допуск по умолчанию равен 1 dp
для каждой величины. JVM читает закоммиченный
[эталон](../../conformance/chromium.golden.json), где указана
версия Chromium. Для повторной генерации и побайтной сверки:

```sh
pnpm install --frozen-lockfile
export PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright
pnpm --dir conformance exec playwright install chromium --only-shell
pnpm --dir conformance golden
pnpm --dir conformance golden --check
```

Если выбран другой кэш Chromium, задайте его один раз для трёх команд.
Генератор включает текстовые метрики, пиксельные пробы и контрольные
кадры движения. [Допуски](paint.md).

## Открытые вопросы

Нет.
