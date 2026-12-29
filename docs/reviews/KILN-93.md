# KILN-93. Переход размера читается при измерении, а не в теле (Compose)

> Измерено 2026-12-30 на ПК: Compose в Robolectric, веб в Chromium. Эмулятор и ТВ не использовались, аппаратной проверки нет. Основа: [KILN-91](KILN-91.md) и [KILN-85](KILN-85.md), шаг 2б.

Идущие `width`, `height` и `flex-basis` читаются в измерении, идущие `color` и `border-color` — в рисовании. Тело элемента и его потомков на кадрах перехода не выполняется. Старт перехода по-прежнему выполняет тело один раз.

## Что сделано

1. Рантайм: [KilnRunning.kt](../../targets/compose/runtime/ui/src/main/kotlin/app/kiln/runtime/KilnRunning.kt). `KilnRunningLength` — состояние перехода и константы (`box-sizing`, края, `min-`/`max-`); `kilnRunningWidth`/`kilnRunningHeight` повторяют `Modifier.width`/`height`, включая intrinsic-размеры; `KilnFlexItem` получил `runningBasis`, `runningWidth`, `runningHeight`; `KilnRunningInk` — унаследованный идущий цвет текста; `kilnLateStockBorder` принимает состояние цвета.
2. Эмиттер: в `__kilnParent` для идущих `width`, `height`, `flex-basis` корня компонента передаётся `State<Float>`, а не число.
3. Ни одной новой лямбды: передаётся само состояние.

## По свойствам

| Свойство | Где читается | Причина, если в теле |
| --- | --- | --- |
| `width`, `height` | мера | — |
| `flex-basis` | мера `KilnFlex` | — |
| `opacity`, `transform` | слой (как раньше) | — |
| `background-color` | рисование (как раньше) | — |
| `color` | рисование: свой и унаследованный | см. ниже |
| `border-color` | рисование: одна сплошная рамка, прямоугольная или скруглённая | см. ниже |
| `box-shadow` | перехода нет | компилятор отклоняет как discrete (KCSS0008) |
| `min-width`, `max-width`, `min-height`, `max-height` | тело | граница входит в выражения размера, базиса, `widthIn` и `KilnFlexItem`; нужен отдельный держатель на каждую |
| `padding`, `border-width` | тело | входят в `absolutePadding`, в края всех размеров элемента и в проценты потомков |
| `margin` | тело | входит в модификаторы родителя и в `KilnFlexItem`, у корня компонента — через `__kilnParent` |
| `gap` | тело | входит в `KilnFlexStyle` и `Arrangement`, они строятся в композиции |
| размеры из `@keyframes` | тело | кадрам нужны остановки; без новой лямбды или массива на элемент не передать |

## Где ещё читается в теле

- Свойства из таблицы выше, а также `top`/`right`/`bottom`/`left`, `border-radius`, `font-size`, `line-height`, `letter-spacing`, `flex-grow`, `flex-shrink`.
- `width`/`height` с процентом или `calc()` в переходе; с `aspect-ratio`, когда вторая сторона выводится из идущей; когда края или `min-`/`max-` элемента не константы.
- Элемент, от идущего размера которого считаются проценты потомков или размеры его слоя.
- Корень компонента с `position: absolute`: вызывающий по-прежнему читает значение, чтобы посчитать смещение.
- `border-color`: разные цвета сторон, пунктир, одновременно идущая ширина рамки, `@keyframes`, скругление без `RoundedCornerShape`.
- `color`: у `Input`; из `@keyframes`; унаследованный — в проекте без тем и без `color` под состоянием.

## Старт перехода

Цель перехода (`targetValue`) вычисляется в композиции, поэтому смена цели от `:focus-visible`, `:hover`, `:active`, `:focus-within` выполняет тело один раз (кейс `size-focus`). Чтобы не выполнять, цель пришлось бы отдавать лямбдой и следить за ней отдельным сборщиком вместо `LaunchedEffect(targetValue)`. Это плюс одна лямбда (`invokedynamic`) на каждый переход при создании элемента: по условию задачи оставлено как есть. Вариант не собирался и не измерялся, рост следует из устройства.

## Счётчики

Сценарии `size-*` и `motion-*` в [granularity.json](../../conformance/granularity.json). Кадры 3–6 — это кадры перехода после старта. Веб и до, и после на кадрах 0.

| Случай | До (на каждом кадре перехода) | После |
| --- | --- | --- |
| Корень компонента (`motion-inner`, `motion-root`) | 1 тело и выражения потомка | 0 |
| Потомок (`size-child`) | выражение элемента | 0 |
| Корень компонента с `__kilnParent` (`size-parent`) | 1 тело | 0 |
| Элементы `VirtualList` (`size-list`) | 2 тела | 0 |
| `height`, `flex-basis`, `width` с `min`/`max` и `content-box` (`size-sides`) | выражения компонента | 0 |
| `color` и `border-color` (`size-ink`) | тело дочернего `InkText` | 0 |
| Старт от `:focus-visible` (`size-focus`) | выражение потомка на старте и на кадрах | только на старте |

`bench/ui-proto/kiln-plasma`, временный тест Robolectric, клавиши D-pad, входы в тело `Ui_PosterCard`:

| Действие | До | После |
| --- | ---: | ---: |
| Первая клавиша | 1 | 1 |
| Вправо ещё дважды, по каждой | 1 | 1 |
| Влево | 0 | 0 |
| Ожидание раскрытия | 28 | 2 |
| Вправо с раскрытой (сворачивание и раскрытие) | 28 | 2 |
| Влево с раскрытой | 28 | 2 |

## Цена создания

Способ KILN-91.

- `javap -c -p`, тело `Ui_PriceCard`: до и после 29 `rememberedValue`, 30 `invokedynamic`, 1 restart-группа, 2 replace-группы, 19 `rememberUpdatedState`.
- Тело `Ui_PosterCard`: до и после 17 `rememberedValue`, 19 `invokedynamic`, 1 restart-группа, 6 `rememberUpdatedState`.
- Трасса на 12 карточек: 84 `KilnScope`, 36 фабрик переходов, 408 входов `rememberUpdatedState`, 15 модификаторов корня — одинаково.
- Время трассы шумит сильнее разницы; ускорение создания не заявляется.

## Проверки

- Прежнее поведение: [CompiledRunningSizeTest.kt](../../targets/compose/runtime/ui/src/test/kotlin/app/kiln/runtime/CompiledRunningSizeTest.kt) сверяет положение и размер элементов на 17 кадрах с [эталоном](../../targets/compose/runtime/ui/src/test/resources/kiln93-boxes.txt), записанным на коде до изменения: переход, разворот, `prefers-reduced-motion`, задержка, `@starting-style`, соседи с `flex-grow`/`flex-shrink`, `aspect-ratio`, проценты потомка, базовая линия, `VirtualList`. Пиксели всех кадров на коде до и после совпали (сравнение разовое, в тест не входит). `:leaving`, `kilnRevealResized` и поправка якоря списка покрыты прежними тестами.
- Новые кейсы гранулярности на коде до изменения падают.
- Мутации, все пойманы: чтение возвращено в тело (гранулярность); мера не подписывается на состояние (гранулярность и эталон кадров); разворот начинается с начального значения (эталон кадров).
- Эталоны Chromium не менялись. В прежних ожиданиях `motion-inner` и `motion-root` убраны кадры 4–6; сами прежние тесты не ослаблялись. Golden `cli/test/golden/ui/Screen_Home.kt` обновлён: тип `__kilnParent` и `kilnRunningWidth`.
- Снимок против базового: 478 записей, ошибок сборки 0, 30 отличий, все в Compose, веб без отличий.
- `checks.sh` — 21 из 21 с кодом 0 (Node 26). `check-privacy.py` — последним шагом.

### Семейства отличий снимка

Все — экраны с переходом ширины (Plasma, Home, `fixtures/basic`, Catalog) и их карты исходников.

| До | После |
| --- | --- |
| `.let { __m -> (((an.value.toDouble()).kilnOuter(…)).kilnClamp(…))?.let { __m.width(it.dp) } ?: __m }` | `.kilnRunningWidth(KilnRunningLength(an, …))` |
| `KilnFlexItem(basis = …, width = …)` | `KilnFlexItem(runningBasis = …, runningWidth = …)` |
| `__kilnParent: ((Int, Double) -> Modifier)`, вызов с `an.value.toDouble()` | `((Int, State<Float>) -> Modifier)`, вызов с `an` |

## Что может заметить приложение

- На кадрах перехода тело не выполняется. Выражение разметки, которое читает не сигнал (время, обычную переменную), больше не пересчитывается по разу на кадр.
- Вид, первый кадр, разворот, задержка и прокрутка к растущей карточке прежние. Публичный диалект не менялся.
- Сгенерированный код использует новые функции рантайма и другой тип `__kilnParent`: компилятор и рантайм обновлять вместе.

## Не проверено

Эмулятор, физические устройства, время кадра и холодный старт.
