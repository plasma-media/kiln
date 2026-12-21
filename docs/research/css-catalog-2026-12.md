# Инвентарь CSS макетов Plasma

> **Цель:** зафиксировать измерения для выбора каталога CSS Kiln.
> **Статус:** на согласовании владельца; исследование не завершено
> **Обновлено:** 2026-12-21 · **Решения:** 2026-12-21
> **Связанные:** [решения](../decisions.md), [архитектура](../architecture.md), [практика](kiln-practice-2026-12.md), [дизайн-система](../design/plasma-design-system.md)

## Границы и метод

Это предварительный инвентарь, не утверждённый каталог: разделение реального UI и обвязки, ранжирование и сопоставление каждого свойства ещё не выполнены. Заявлять покрытие 100% UI по нему нельзя. В `screens/*.html` непосредственно найдено 133 файла, а не 134; вложенные каталоги и внешние стили не входят в выборку. Прочитаны `<style>` и атрибуты `style` парсерами BeautifulSoup и tinycss2; декларации внутри вложенных правил также подсчитаны. Повторяющиеся строки, включая стили рамок устройств и индекса, учитываются каждый раз, поэтому частота деклараций не равна числу экранов или независимых применений. Динамические стили из JavaScript и подключённые стили не извлекались; комментарии исключены. Значения классифицированы по текстовым признакам, категории пересекаются, имена цветов и функции могут считаться ключевыми словами. Селекторы и единицы посчитаны приближённо регулярными выражениями; нужен повторный аудит.

Всего 75 050 деклараций, 97 разных имён, включая 21 custom property. Псевдоклассы по вхождениям в селекторы: `:hover` 127, `:focus-visible` 27, `:root` 5, `:is` 5; другие в этой выборке не выявлены. At-правила: `@font-face` 527, `@media` и `@keyframes` не выявлены. Единицы по вхождениям: `px` 34 229, `deg` 596, `em` 98; проценты указаны отдельно в таблице. Отсутствие в статических макетах не означает отсутствие в живом UI.

## Декларации в макетах

Типы значений: `function` включает любые функции, в том числе `var` и `calc`; пустая ячейка означает, что перечисленные признаки не найдены. Декларации в блоках `@font-face` этим методом не учитываются.

| Свойство | Деклараций | Файлов | Обнаруженные типы значений |
| --- | ---: | ---: | --- |
| `color` | 6440 | 133 | keyword,var,function |
| `display` | 5727 | 132 | keyword |
| `height` | 5685 | 132 | px,%,keyword |
| `background` | 5361 | 133 | px,function,keyword,%,var |
| `position` | 5251 | 132 | keyword |
| `flex` | 4810 | 129 | keyword |
| `width` | 4675 | 132 | px,%,keyword |
| `font` | 3814 | 131 | px,keyword,var,function |
| `align-items` | 3796 | 131 | keyword |
| `gap` | 3772 | 132 | px |
| `border-radius` | 3466 | 130 | px,% |
| `padding` | 2067 | 127 | px |
| `left` | 1983 | 132 | px,%,calc,function,keyword |
| `top` | 1978 | 132 | px,% |
| `overflow` | 1673 | 132 | keyword |
| `flex-direction` | 1531 | 132 | keyword |
| `border` | 1512 | 117 | keyword,px,var,function |
| `justify-content` | 1258 | 121 | keyword |
| `text-align` | 827 | 82 | keyword |
| `box-sizing` | 739 | 122 | keyword |
| `white-space` | 703 | 73 | keyword |
| `right` | 614 | 129 | px |
| `inset` | 602 | 106 | px |
| `font-size` | 562 | 85 | px |
| `line-height` | 562 | 85 | px |
| `font-weight` | 522 | 87 |  |
| `margin` | 452 | 133 | px |
| `-webkit-box-orient` | 411 | 54 | keyword |
| `-webkit-line-clamp` | 374 | 42 |  |
| `min-width` | 325 | 52 | px |
| `z-index` | 313 | 99 |  |
| `padding-left` | 310 | 89 | px |
| `padding-right` | 266 | 79 | px |
| `bottom` | 254 | 107 | px |
| `min-height` | 252 | 43 | px |
| `margin-top` | 215 | 66 | px |
| `overflow-wrap` | 204 | 25 | keyword |
| `font-family` | 196 | 127 | keyword |
| `box-shadow` | 154 | 107 | px,function,keyword,var |
| `text-overflow` | 147 | 48 | keyword |
| `margin-block` | 131 | 12 | px |
| `hyphens` | 110 | 12 | keyword |
| `clip-path` | 109 | 32 | %,function,keyword |
| `word-break` | 101 | 10 | keyword |
| `letter-spacing` | 98 | 40 |  |
| `font-variant-numeric` | 84 | 11 | keyword |
| `transform` | 83 | 60 | px,function,keyword,% |
| `flex-wrap` | 50 | 25 | keyword |
| `margin-left` | 41 | 32 | keyword,px |
| `pointer-events` | 34 | 34 | keyword |
| `padding-top` | 34 | 23 | px |
| `opacity` | 28 | 21 |  |
| `grid-template-columns` | 27 | 23 | function,keyword,px |
| `border-bottom` | 24 | 3 | px,keyword |
| `border-top` | 23 | 23 | px,keyword |
| `filter` | 21 | 6 | function,keyword |
| `padding-bottom` | 20 | 13 | px |
| `margin-right` | 17 | 12 | px |
| `max-width` | 16 | 16 | px,% |
| `row-gap` | 12 | 12 | px |
| `margin-bottom` | 12 | 12 | px |
| `align-self` | 10 | 7 | keyword |
| `column-gap` | 9 | 9 | px |
| `aspect-ratio` | 9 | 2 |  |
| `--bg` | 5 | 5 |  |
| `--surface1` | 5 | 5 |  |
| `--surface2` | 5 | 5 |  |
| `--surface3` | 5 | 5 |  |
| `--surface4` | 5 | 5 |  |
| `--stroke` | 5 | 5 |  |
| `--text` | 5 | 5 |  |
| `--secondary` | 5 | 5 |  |
| `--tertiary` | 5 | 5 |  |
| `--focus` | 5 | 5 |  |
| `--focus-rim` | 5 | 5 |  |
| `--on-focus` | 5 | 5 | keyword |
| `--on-focus-secondary` | 5 | 5 |  |
| `--plasma` | 5 | 5 |  |
| `--plasma-text` | 5 | 5 |  |
| `--plasma-container` | 5 | 5 |  |
| `--success` | 5 | 5 |  |
| `--title` | 5 | 5 | px,keyword |
| `--row` | 5 | 5 | px,keyword |
| `--body` | 5 | 5 | px,keyword |
| `--label` | 5 | 5 | px,keyword |
| `--caption` | 5 | 5 | px,keyword |
| `text-decoration` | 5 | 5 | keyword |
| `outline` | 5 | 5 |  |
| `border-top-color` | 4 | 4 |  |
| `border-left` | 4 | 4 | px,var,function,keyword |
| `list-style` | 4 | 4 | keyword |
| `justify-self` | 4 | 4 | keyword |
| `text-transform` | 3 | 3 | keyword |
| `grid-column` | 2 | 2 |  |
| `transform-origin` | 1 | 1 | % |
| `place-items` | 1 | 1 | keyword |
| `align-content` | 1 | 1 | keyword |

## Проверенные ориентиры

[CSS Web Almanac 2022, рисунок 1.44](https://almanac.httparchive.org/en/2022/css#fig-44): `transition` найден на 85% мобильных страниц; ширина указана среди анимируемых свойств на 10% страниц. Это доли страниц для переходов, а не общий рейтинг свойств. Данные собраны в 2022 году; наличие более новой главы CSS не проверено. [React Native layout props](https://reactnative.dev/docs/layout-props) перечисляет доступные свойства и отмечает ограничения единиц; [описание Flexbox](https://reactnative.dev/docs/flexbox) указывает отличия значений по умолчанию от веба. [Tailwind width](https://tailwindcss.com/docs/width) демонстрирует дробные размеры и вычисляемые значения, но наличие утилиты не является оценкой частоты. [Compose animation guide](https://developer.android.com/develop/ui/compose/animation/quick-guide) описывает `animateContentSize`; эквивалентность переходам CSS и поведению постера не проверена. Источники просмотрены 2026-12-21.

## Предварительные последствия для каталога

Решение владельца требует включить динамическую геометрию, в том числе изменение ширины и высоты постера: отсутствие `transition` в этой выборке не основание её исключить. Нужно отдельно описать измерение и перерасчёт соседей при анимации, сроки и easing, а также сопоставить Compose и DOM в тесте. Не доказано, что `animateContentSize` в одиночку воспроизводит CSS-переходы.

Нужно определить допустимые значения для flex, абсолютного позиционирования, текста, обрезки, границ, фона, теней и transform; определить раскрытие shorthand, каскад и наследование, `box-sizing`, единицы и медиазапросы, состояния фокуса и hover. Черновик архитектуры §4 сам по себе не содержит обоснования полной выборкой и не подтверждает покрытие существующего UI.

## Открытые вопросы

1. Какие декларации относятся к обвязке и какие — к реальному UI, включая динамические состояния?
2. Каков полный каталог Tier 1/Tier 2 и отказов с семантикой значений, ранжированием и проверенным маппингом Compose/DOM?
3. Как обеспечить точное совпадение анимации размеров, каскада, ограничений layout и типографики на двух целях?
