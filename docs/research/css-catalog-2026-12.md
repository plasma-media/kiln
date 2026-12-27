# Инвентарь CSS макетов Plasma

> **Цель:** зафиксировать измерения для выбора каталога CSS Kiln.
> **Статус:** на согласовании владельца
> **Обновлено:** 2026-12-21 · **Решения:** 2026-12-21
> **Связанные:** [решения](../decisions.md), [архитектура](../architecture.md), [практика](kiln-practice-2026-12.md), [дизайн-система](../design/plasma-design-system.md)

## Границы и метод

Это проект каталога, не утверждённая спецификация и не доказанная реализация. Числа UI — консервативная выборка с ограничениями, указанными ниже; визуальное совпадение ещё не проверено. В `screens/*.html` непосредственно найдено 133 файла, а не 134; вложенные каталоги и внешние стили не входят в выборку. Прочитаны `<style>` и атрибуты `style` парсерами BeautifulSoup и tinycss2; декларации внутри вложенных правил также подсчитаны. Повторяющиеся строки, включая стили рамок устройств и индекса, учитываются каждый раз, поэтому частота деклараций не равна числу экранов или независимых применений. Динамические стили из JavaScript и подключённые стили не извлекались; комментарии исключены. Значения классифицированы по текстовым признакам, категории пересекаются, имена цветов и функции могут считаться ключевыми словами. Селекторы и единицы посчитаны приближённо регулярными выражениями; нужен повторный аудит.

Всего 75 050 деклараций, 97 разных имён, включая 22 custom property. Псевдоклассы по вхождениям в селекторы: `:hover` 127, `:focus-visible` 27, `:root` 5, `:is` 5; другие в этой выборке не выявлены. At-правила: `@font-face` 527, `@media` и `@keyframes` не выявлены. Единицы по вхождениям: `px` 34 229, `deg` 596, `em` 98; проценты указаны отдельно в таблице. Отсутствие в статических макетах не означает отсутствие в живом UI.

## Декларации в макетах

Типы значений: `function` включает любые функции, в том числе `var` и `calc`; пустая ячейка означает, что перечисленные признаки не найдены. Декларации в блоках `@font-face` этим методом не учитываются.

| Свойство | Все декларации | Файлов | UI-кандидат | Обнаруженные типы значений |
| --- | ---: | ---: | ---: | --- |
| `color` | 6440 | 133 | 6407 | keyword,var,function |
| `display` | 5727 | 132 | 5702 | keyword |
| `height` | 5685 | 132 | 5664 | px,%,keyword |
| `background` | 5361 | 133 | 5345 | px,function,keyword,%,var |
| `position` | 5251 | 132 | 5245 | keyword |
| `flex` | 4810 | 129 | 4810 | keyword |
| `width` | 4675 | 132 | 4666 | px,%,keyword |
| `font` | 3814 | 131 | 3784 | px,keyword,var,function |
| `align-items` | 3796 | 131 | 3787 | keyword |
| `gap` | 3772 | 132 | 3761 | px |
| `border-radius` | 3466 | 130 | 3454 | px,% |
| `padding` | 2067 | 127 | 2047 | px |
| `left` | 1983 | 132 | 1978 | px,%,calc,function,keyword |
| `top` | 1978 | 132 | 1973 | px,% |
| `overflow` | 1673 | 132 | 1670 | keyword |
| `flex-direction` | 1531 | 132 | 1516 | keyword |
| `border` | 1512 | 117 | 1504 | keyword,px,var,function |
| `justify-content` | 1258 | 121 | 1248 | keyword |
| `text-align` | 827 | 82 | 827 | keyword |
| `box-sizing` | 739 | 122 | 731 | keyword |
| `white-space` | 703 | 73 | 703 | keyword |
| `right` | 614 | 129 | 613 | px |
| `inset` | 602 | 106 | 602 | px |
| `font-size` | 562 | 85 | 562 | px |
| `line-height` | 562 | 85 | 562 | px |
| `font-weight` | 522 | 87 | 514 |  |
| `margin` | 452 | 133 | 449 | px |
| `-webkit-box-orient` | 411 | 54 | 411 | keyword |
| `-webkit-line-clamp` | 374 | 42 | 374 |  |
| `min-width` | 325 | 52 | 325 | px |
| `z-index` | 313 | 99 | 313 |  |
| `padding-left` | 310 | 89 | 310 | px |
| `padding-right` | 266 | 79 | 266 | px |
| `bottom` | 254 | 107 | 254 | px |
| `min-height` | 252 | 43 | 252 | px |
| `margin-top` | 215 | 66 | 215 | px |
| `overflow-wrap` | 204 | 25 | 204 | keyword |
| `font-family` | 196 | 127 | 193 | keyword |
| `box-shadow` | 154 | 107 | 154 | px,function,keyword,var |
| `text-overflow` | 147 | 48 | 147 | keyword |
| `margin-block` | 131 | 12 | 131 | px |
| `hyphens` | 110 | 12 | 110 | keyword |
| `clip-path` | 109 | 32 | 109 | %,function,keyword |
| `word-break` | 101 | 10 | 101 | keyword |
| `letter-spacing` | 98 | 40 | 95 |  |
| `font-variant-numeric` | 84 | 11 | 84 | keyword |
| `transform` | 83 | 60 | 83 | px,function,keyword,% |
| `flex-wrap` | 50 | 25 | 50 | keyword |
| `margin-left` | 41 | 32 | 40 | keyword,px |
| `pointer-events` | 34 | 34 | 34 | keyword |
| `padding-top` | 34 | 23 | 34 | px |
| `opacity` | 28 | 21 | 28 |  |
| `grid-template-columns` | 27 | 23 | 26 | function,keyword,px |
| `border-bottom` | 24 | 3 | 24 | px,keyword |
| `border-top` | 23 | 23 | 23 | px,keyword |
| `filter` | 21 | 6 | 21 | function,keyword |
| `padding-bottom` | 20 | 13 | 20 | px |
| `margin-right` | 17 | 12 | 17 | px |
| `max-width` | 16 | 16 | 16 | px,% |
| `row-gap` | 12 | 12 | 12 | px |
| `margin-bottom` | 12 | 12 | 12 | px |
| `align-self` | 10 | 7 | 10 | keyword |
| `column-gap` | 9 | 9 | 9 | px |
| `aspect-ratio` | 9 | 2 | 9 |  |
| `--bg` | 5 | 5 | 5 |  |
| `--surface1` | 5 | 5 | 5 |  |
| `--surface2` | 5 | 5 | 5 |  |
| `--surface3` | 5 | 5 | 5 |  |
| `--surface4` | 5 | 5 | 5 |  |
| `--stroke` | 5 | 5 | 5 |  |
| `--text` | 5 | 5 | 5 |  |
| `--secondary` | 5 | 5 | 5 |  |
| `--tertiary` | 5 | 5 | 5 |  |
| `--focus` | 5 | 5 | 5 |  |
| `--focus-rim` | 5 | 5 | 5 |  |
| `--on-focus` | 5 | 5 | 5 | keyword |
| `--on-focus-secondary` | 5 | 5 | 5 |  |
| `--plasma` | 5 | 5 | 5 |  |
| `--plasma-text` | 5 | 5 | 5 |  |
| `--plasma-container` | 5 | 5 | 5 |  |
| `--success` | 5 | 5 | 5 |  |
| `--title` | 5 | 5 | 5 | px,keyword |
| `--row` | 5 | 5 | 5 | px,keyword |
| `--body` | 5 | 5 | 5 | px,keyword |
| `--label` | 5 | 5 | 5 | px,keyword |
| `--caption` | 5 | 5 | 5 | px,keyword |
| `text-decoration` | 5 | 5 | 5 | keyword |
| `outline` | 5 | 5 | 5 |  |
| `border-top-color` | 4 | 4 | 4 |  |
| `border-left` | 4 | 4 | 4 | px,var,function,keyword |
| `list-style` | 4 | 4 | 4 | keyword |
| `justify-self` | 4 | 4 | 4 | keyword |
| `text-transform` | 3 | 3 | 3 | keyword |
| `grid-column` | 2 | 2 | 2 |  |
| `transform-origin` | 1 | 1 | 1 | % |
| `place-items` | 1 | 1 | 1 | keyword |
| `align-content` | 1 | 1 | 1 | keyword |

## Разделение интерфейса и обвязки

Повторный подсчёт UI-кандидата: 131 файл после исключения `index.html` и `brand.html`, 74 784 декларации, 97 имён; исключены восемь отдельных подписей на уровне body между вариантами в `settings-engine.html`, `settings-player.html`, `settings-torrserver.html`. Индекс содержит навигацию по макетам, а `brand.html` — презентацию логотипов и масок с пояснениями; ни то ни другое не экран приложения. Корневые прямоугольники экранов 1920×1080 — границы холста, а не обязательные размеры приложения; их фон и наследуемая типографика могут быть UI. Атрибуты внутри холста оставлены, как и правила пяти файлов `.screen`, включая reset и состояния фокуса. Это **верхняя оценка UI**, а не точный подсчёт: возможные рамки, пояснения, нарисованные заглушки обложек и фоновых кадров не размечены одинаково; автоматически удалять `aria-hidden` нельзя, он встречается и у настоящих декоративных слоёв. До утверждения 100% фактического переноса нужен ручной разбор этих случаев и сравнение с исходным приложением (Q1). Файлов 133 вместо описанных 134: glob не включает вложенные каталоги и не доказывает отсутствие дополнительного макета вне него.

Примеры форм сокращений из UI-кандидата: `font: 600 28px/36px Inter, sans-serif` и `font: var(--row)`; `background: transparent`, hex с альфой и много слоёв `linear-gradient(...)`, `radial-gradient(...)`; `border: none` и `2px solid ...`, `border-top: 3px dashed ...`; `flex: none` (3775) и `flex: 1` (1035); `inset: 0` и `3px 14px 3px 3px`; `margin: 0 0 28px`, `24px -24px 0`, `margin-block: -2.25px`; `padding: 0 28px` и четыре значения. Префиксные `-webkit-line-clamp` (374), `-webkit-box-orient` (411) и `display: -webkit-box` (411) — одна возможность ограничения строк, а не три свойства каталога; `maxLines` и ellipsis — целевой интерфейс с проверкой веб-эквивалента.

## Сопоставление с индустрией

Источники просмотрены 2026-12-21. Последняя найденная отдельная глава CSS — [Web Almanac 2022](https://almanac.httparchive.org/en/2022/css); в оглавлениях [2024](https://almanac.httparchive.org/en/2024/) и [2025](https://almanac.httparchive.org/en/2025/) главы CSS нет. Проверка более позднего выпуска — не проверено.

| Источник | Данные и ограничения |
| --- | --- |
| [Web Almanac 2022, рисунок 1.59](https://almanac.httparchive.org/en/2022/css#fig-59) | В media queries `display` и `width` по 83%, `height` и `padding` по 78%, `margin-left` 77%, `font-size` 76%, `margin` и `position` по 75% страниц. Это ранги только внутри media queries, не общий топ CSS. |
| [Web Almanac, рисунок 1.44](https://almanac.httparchive.org/en/2022/css#fig-44) | `transition` на 85% мобильных страниц; `opacity` встречается как цель перехода на 50%, `transform` 38%, `height` 22%, `width` 10%. Метрики не равны частоте деклараций Plasma. |
| [Chrome CSS popularity](https://chromestatus.com/metrics/css/popularity), [методика Chromium](https://chromium.googlesource.com/chromium/src/+/main/docs/use_counter_wiki.md) | Счётчики — доля посещений с использованием свойства за день. Таблица в доступном просмотре не отобразилась: ранги Chrome **не проверены** и не подменяются данными Almanac. |
| [React Native: layout](https://reactnative.dev/docs/layout-props), [Flexbox](https://reactnative.dev/docs/flexbox), [Yoga](https://www.yogalayout.dev/docs/styling/) | Flex, размеры, отступы и позиционирование; RN документирует отличия defaults (`column`, `flexShrink: 0`) и ограниченные единицы. Само наличие свойства не гарантирует CSS-семантику. |
| [Lynx 3.5: каталог](https://lynxjs.org/3.5/api/css/properties.html), [flex](https://lynxjs.org/3.5/guide/ui/layout/flexible-box-layout) | Документирует flex, grid, фон, clip, transition и animation; у отдельных свойств проверять платформы и значения. |
| [nsh: styling](https://nsh.dev/docs/styling/) | Заявляет нативные стили, grid, градиенты, тени, фильтры и переходы. Точная полнота по платформам и версиям не проверена; не доказательство идентичности CSS. |
| [Tailwind: width](https://tailwindcss.com/docs/width), [transition](https://tailwindcss.com/docs/transition-property) | Набор утилит показывает распространённые формы и единицы, но не предоставляет рейтинг использования; это не нативный рантайм. |

## Каталог-кандидат

Строка = **одно имя свойства**, включая shorthand и longhand, независимо от числа значений; всего считаются только строки Tier 1 и Tier 2 в таблице. Custom properties — механизм токенов, а не 22 CSS-свойства; vendor-префиксы — lowering ограничения строк. Цифра UI — число деклараций после исключений выше, не число экранов. 0 означает не обнаружено в выборке; это не означает не нужно для динамического UI. `†` в графе ранга означает порядок в media-query срезе Almanac (ничьи объединены), не общий топ и не Chrome. `—` — общий ранг не проверен. Оценка S/M/L — предварительная сложность собственной реализации для обеих платформ, не измерение трудозатрат. DOM во всех строках — соответствующее CSS-свойство с явным reset; несовместимые со старыми браузерами формы требуют lowering и теста на целевых движках. Сопоставление Compose — проект, **не проверено**.

| Свойство | Допустимые значения в проекте | UI-кандидат | Индустрия | Compose / сложность | DOM | Риск | Решение |
| --- | --- | ---: | --- | --- | --- | --- | --- |
| `display` | flex, inline-flex, grid, block, inline-block, none | 5702 | 1† | Layout / L | CSS | инлайн-метрики и скрытие | Tier 1 |
| `width` | auto, неотрицательные length, %, ограниченный calc() | 4666 | 1† | measure/constraints / L | CSS | проценты, intrinsic и неоднозначные ограничения | Tier 1 |
| `height` | auto, неотрицательные length, %, ограниченный calc() | 5664 | 2† | measure/constraints / L | CSS | проценты, intrinsic и неоднозначные ограничения | Tier 1 |
| `min-width` | auto, неотрицательные length, %, ограниченный calc() | 325 | — | measure/constraints / L | CSS | проценты, intrinsic и неоднозначные ограничения | Tier 1 |
| `min-height` | auto, неотрицательные length, %, ограниченный calc() | 252 | — | measure/constraints / L | CSS | проценты, intrinsic и неоднозначные ограничения | Tier 1 |
| `max-width` | auto, неотрицательные length, %, ограниченный calc() | 16 | 6† | measure/constraints / L | CSS | проценты, intrinsic и неоднозначные ограничения | Tier 1 |
| `max-height` | auto, неотрицательные length, %, ограниченный calc() | 0 | — | measure/constraints / L | CSS | проценты, intrinsic и неоднозначные ограничения | Tier 1 |
| `position` | relative, absolute; static в нормализованном контейнере | 5245 | 5† | свой Layout / L | CSS | containing block и измерения | Tier 1 |
| `top` | auto, length, %, calc(); inset: 1–4 значения | 1973 | 6† | placement / L | CSS | две стороны и размер auto | Tier 1 |
| `right` | auto, length, %, calc(); inset: 1–4 значения | 613 | 7† | placement / L | CSS | две стороны и размер auto | Tier 1 |
| `bottom` | auto, length, %, calc(); inset: 1–4 значения | 254 | — | placement / L | CSS | две стороны и размер auto | Tier 1 |
| `left` | auto, length, %, calc(); inset: 1–4 значения | 1978 | 6† | placement / L | CSS | две стороны и размер auto | Tier 1 |
| `inset` | auto, length, %, calc(); inset: 1–4 значения | 602 | — | placement / L | CSS | две стороны и размер auto | Tier 1 |
| `flex-direction` | row, column | 1516 | — | Flex Layout / L | CSS | направление и RTL | Tier 1 |
| `flex-wrap` | nowrap, wrap | 50 | — | Flex Layout / L | CSS | перенос, intrinsic | Tier 1 |
| `flex` | none, auto, числа ≥0, basis auto/length/% | 4810 | — | Flex Layout / L | CSS | сжатие, min-size и 0% basis | Tier 1 |
| `flex-grow` | none, auto, числа ≥0, basis auto/length/% | 0 | — | Flex Layout / L | CSS | сжатие, min-size и 0% basis | Tier 1 |
| `flex-shrink` | none, auto, числа ≥0, basis auto/length/% | 0 | — | Flex Layout / L | CSS | сжатие, min-size и 0% basis | Tier 1 |
| `flex-basis` | none, auto, числа ≥0, basis auto/length/% | 0 | — | Flex Layout / L | CSS | сжатие, min-size и 0% basis | Tier 1 |
| `align-items` | start, end, center, stretch, baseline, space-between; self auto | 3787 | — | Flex/Grid Layout / L | CSS | свободное место и wrap | Tier 1 |
| `align-self` | start, end, center, stretch, baseline, space-between; self auto | 10 | — | Flex/Grid Layout / L | CSS | свободное место и wrap | Tier 1 |
| `align-content` | start, end, center, stretch, baseline, space-between; self auto | 1 | — | Flex/Grid Layout / L | CSS | свободное место и wrap | Tier 1 |
| `justify-content` | start, end, center, stretch, baseline, space-between; self auto | 1248 | — | Flex/Grid Layout / L | CSS | свободное место и wrap | Tier 1 |
| `gap` | length ≥0; gap: 1–2 значения | 3761 | — | Flex/Grid Layout / M | CSS | ось и перенос строк | Tier 1 |
| `row-gap` | length ≥0; gap: 1–2 значения | 12 | — | Flex/Grid Layout / M | CSS | ось и перенос строк | Tier 1 |
| `column-gap` | length ≥0; gap: 1–2 значения | 9 | — | Flex/Grid Layout / M | CSS | ось и перенос строк | Tier 1 |
| `grid-template-columns` | фиксированные длины, 1fr, minmax(0,1fr), repeat(N,…) | 26 | — | Grid Layout / L | CSS | расчёт tracks и растяжение | Tier 1 |
| `grid-column` | целые линии, 1 / -1, span N | 2 | — | Grid Layout / L | CSS | отрицательные линии и placement | Tier 1 |
| `justify-self` | start, center, end, stretch; place-items: 1–2 значения | 4 | — | Grid Layout / M | CSS | выравнивание ячейки | Tier 1 |
| `place-items` | start, center, end, stretch; place-items: 1–2 значения | 1 | — | Grid Layout / M | CSS | выравнивание ячейки | Tier 1 |
| `margin` | length, отрицательные length и auto; shorthand 1–4, block 1–2 | 449 | 5† | внешний Layout / L | CSS | auto и коллапс; без block flow | Tier 1 |
| `margin-top` | length, отрицательные length и auto; shorthand 1–4, block 1–2 | 215 | 6† | внешний Layout / L | CSS | auto и коллапс; без block flow | Tier 1 |
| `margin-right` | length, отрицательные length и auto; shorthand 1–4, block 1–2 | 17 | 6† | внешний Layout / L | CSS | auto и коллапс; без block flow | Tier 1 |
| `margin-bottom` | length, отрицательные length и auto; shorthand 1–4, block 1–2 | 12 | 7† | внешний Layout / L | CSS | auto и коллапс; без block flow | Tier 1 |
| `margin-left` | length, отрицательные length и auto; shorthand 1–4, block 1–2 | 40 | 3† | внешний Layout / L | CSS | auto и коллапс; без block flow | Tier 1 |
| `margin-block` | length, отрицательные length и auto; shorthand 1–4, block 1–2 | 131 | — | внешний Layout / L | CSS | auto и коллапс; без block flow | Tier 1 |
| `padding` | length ≥0, %; shorthand 1–4 | 2047 | 2† | padding/measure / M | CSS | процент и порядок modifiers | Tier 1 |
| `padding-top` | length ≥0, %; shorthand 1–4 | 34 | — | padding/measure / M | CSS | процент и порядок modifiers | Tier 1 |
| `padding-right` | length ≥0, %; shorthand 1–4 | 266 | 10† | padding/measure / M | CSS | процент и порядок modifiers | Tier 1 |
| `padding-bottom` | length ≥0, %; shorthand 1–4 | 20 | — | padding/measure / M | CSS | процент и порядок modifiers | Tier 1 |
| `padding-left` | length ≥0, %; shorthand 1–4 | 310 | 8† | padding/measure / M | CSS | процент и порядок modifiers | Tier 1 |
| `box-sizing` | border-box, content-box | 731 | — | measure / L | CSS | CSS размеры учитывают padding и border | Tier 1 |
| `aspect-ratio` | auto, положительное число или отношение | 9 | — | aspectRatio/measure / M | CSS | округление и ограничения | Tier 1 |
| `z-index` | целое и auto | 313 | — | zIndex / M | CSS | контекст наложения | Tier 1 |
| `overflow` | hidden, visible; прокрутка — overflow-x/-y | 1670 | — | clip / M | CSS | clip и hit-test | Tier 1 |
| `overflow-x` | auto | 0 | — | прокрутка / M | CSS | одна ось; добавлено KILN-26 | Tier 1 |
| `overflow-y` | auto | 0 | — | прокрутка / M | CSS | одна ось; добавлено KILN-26 | Tier 1 |
| `background` | цвет, transparent, linear/radial-gradient, слои | 5345 | 11† | draw/Brush / L | CSS | позиция эллипса, alpha, порядок слоёв | Tier 1 |
| `background-color` | цвет, transparent, linear/radial-gradient, слои | 0 | — | draw/Brush / L | CSS | позиция эллипса, alpha, порядок слоёв | Tier 1 |
| `background-image` | цвет, transparent, linear/radial-gradient, слои | 0 | — | draw/Brush / L | CSS | позиция эллипса, alpha, порядок слоёв | Tier 1 |
| `border` | none, 0, solid/dashed, length и цвет | 1504 | — | draw / L | CSS | углы и пунктир | Tier 1 |
| `border-top` | none, 0, solid/dashed, length и цвет | 23 | — | draw / L | CSS | углы и пунктир | Tier 1 |
| `border-bottom` | none, 0, solid/dashed, length и цвет | 24 | — | draw / L | CSS | углы и пунктир | Tier 1 |
| `border-left` | none, 0, solid/dashed, length и цвет | 4 | — | draw / L | CSS | углы и пунктир | Tier 1 |
| `border-top-color` | none, 0, solid/dashed, length и цвет | 4 | — | draw / L | CSS | углы и пунктир | Tier 1 |
| `border-color` | none, 0, solid/dashed, length и цвет | 0 | — | draw / L | CSS | углы и пунктир | Tier 1 |
| `border-width` | none, 0, solid/dashed, length и цвет | 0 | — | draw / L | CSS | углы и пунктир | Tier 1 |
| `border-style` | none, 0, solid/dashed, length и цвет | 0 | — | draw / L | CSS | углы и пунктир | Tier 1 |
| `border-radius` | 1–4 length/% | 3454 | — | shape/clip / M | CSS | эллиптические радиусы и масштабирование | Tier 1 |
| `box-shadow` | inset без размытия, несколько слоёв; размытие — Tier 2 значение | 154 | — | drawBehind / M | CSS | обводка внутри, порядок слоёв | Tier 1 |
| `caret-color` | auto, цвет, currentColor | 0 | — | cursorBrush / S | CSS | только `<input>`, наследуется; добавлено KILN-39 | Tier 1 |
| `stop-color` | цвет, currentColor, var() | 0 | — | Brush / M | CSS | только `<stop>` градиента `<svg>`; добавлено KILN-62 | Tier 1 |
| `stop-opacity` | 0…1 | 0 | — | Brush / S | CSS | только `<stop>`; добавлено KILN-62 | Tier 1 |
| `color` | цвет, currentColor, inherit | 6407 | — | TextStyle / S | CSS | наследование и alpha | Tier 1 |
| `font` | font: weight size/line-height family, var(), inherit; length, em, normal | 3784 | — | TextStyle / L | CSS | метрики шрифта, fallback, масштаб текста | Tier 1 |
| `font-size` | font: weight size/line-height family, var(), inherit; length, em, normal | 562 | 4† | TextStyle / L | CSS | метрики шрифта, fallback, масштаб текста | Tier 1 |
| `font-weight` | font: weight size/line-height family, var(), inherit; length, em, normal | 514 | — | TextStyle / L | CSS | метрики шрифта, fallback, масштаб текста | Tier 1 |
| `font-family` | font: weight size/line-height family, var(), inherit; length, em, normal | 193 | — | TextStyle / L | CSS | метрики шрифта, fallback, масштаб текста | Tier 1 |
| `font-style` | font: weight size/line-height family, var(), inherit; length, em, normal | 0 | — | TextStyle / L | CSS | метрики шрифта, fallback, масштаб текста | Tier 1 |
| `line-height` | font: weight size/line-height family, var(), inherit; length, em, normal | 562 | — | TextStyle / L | CSS | метрики шрифта, fallback, масштаб текста | Tier 1 |
| `letter-spacing` | font: weight size/line-height family, var(), inherit; length, em, normal | 95 | — | TextStyle / L | CSS | метрики шрифта, fallback, масштаб текста | Tier 1 |
| `text-align` | left, right, center, start, end | 827 | 9† | TextAlign / S | CSS | RTL | Tier 1 |
| `white-space` | normal, nowrap, pre-line | 703 | — | Text / M | CSS | пробелы, переводы строк | Tier 1 |
| `text-overflow` | clip, ellipsis | 147 | — | TextOverflow / M | CSS | обрезка при нескольких строках | Tier 1 |
| `overflow-wrap` | normal, anywhere, auto для hyphens | 204 | — | Text/LineBreak / L | CSS | язык и версия Android, hyphenation | Tier 1 |
| `word-break` | normal, anywhere, auto для hyphens | 101 | — | Text/LineBreak / L | CSS | язык и версия Android, hyphenation | Tier 1 |
| `hyphens` | normal, anywhere, auto для hyphens | 110 | — | Text/LineBreak / L | CSS | язык и версия Android, hyphenation | Tier 1 |
| `font-variant-numeric` | normal, tabular-nums | 84 | — | fontFeatureSettings / M | CSS | наличие в конкретном шрифте | Tier 1 |
| `text-decoration` | none, underline | 5 | — | TextDecoration / S | CSS | геометрия линии | Tier 1 |
| `text-transform` | none, uppercase | 3 | — | локализованное преобразование текста / M | CSS | язык и Unicode | Tier 1 |
| `transform` | translate, scale, rotate; origin length/% | 83 | — | graphicsLayer / M | CSS | origin, порядок, hitbox и размер не меняется | Tier 1 |
| `transform-origin` | translate, scale, rotate; origin length/% | 1 | — | graphicsLayer / M | CSS | origin, порядок, hitbox и размер не меняется | Tier 1 |
| `opacity` | число 0–1 | 28 | — | graphicsLayer alpha / S | CSS | композиция слоёв | Tier 1 |
| `pointer-events` | auto, none | 34 | — | адаптер pointer / M | CSS | мышь и вложенные цели; фокус отдельно | Tier 1 |
| `transition` | список свойств, ms/s, linear/ease/cubic-bezier; none | 0 | — | animation + measure / L | CSS | прерывание, задержка, relayout | Tier 1 |
| `transition-property` | список свойств, ms/s, linear/ease/cubic-bezier; none | 0 | — | animation + measure / L | CSS | прерывание, задержка, relayout | Tier 1 |
| `transition-duration` | список свойств, ms/s, linear/ease/cubic-bezier; none | 0 | — | animation + measure / L | CSS | прерывание, задержка, relayout | Tier 1 |
| `transition-delay` | список свойств, ms/s, linear/ease/cubic-bezier; none | 0 | — | animation + measure / L | CSS | прерывание, задержка, relayout | Tier 1 |
| `transition-timing-function` | список свойств, ms/s, linear/ease/cubic-bezier; none | 0 | — | animation + measure / L | CSS | прерывание, задержка, relayout | Tier 1 |
| `clip-path` | polygon с фиксированными точками, % | 109 | — | draw clipPath / L | CSS | точки и антиалиасинг | Tier 1 |
| `filter` | brightness(), saturate() | 21 | — | ColorFilter/слой / L | CSS | порядок операций и устройства | Tier 1 |
| `outline` | 0, none | 5 | — | не рисовать; фокусный inset border / S | CSS | исключать только при видимом фокусе | Tier 1 |
| `list-style` | none | 4 | — | семантика списка без маркера / S | CSS | сохранить accessibility | Tier 1 |
| `animation` | именованные keyframes, задержка, время, finite/infinite, easing | 0 | — | анимационный граф / L | CSS | пауза, fill, переключение, reduced motion | Tier 2 |
| `animation-name` | именованные keyframes, задержка, время, finite/infinite, easing | 0 | — | анимационный граф / L | CSS | пауза, fill, переключение, reduced motion | Tier 2 |
| `animation-duration` | именованные keyframes, задержка, время, finite/infinite, easing | 0 | — | анимационный граф / L | CSS | пауза, fill, переключение, reduced motion | Tier 2 |
| `animation-delay` | именованные keyframes, задержка, время, finite/infinite, easing | 0 | — | анимационный граф / L | CSS | пауза, fill, переключение, reduced motion | Tier 2 |
| `animation-timing-function` | именованные keyframes, задержка, время, finite/infinite, easing | 0 | — | анимационный граф / L | CSS | пауза, fill, переключение, reduced motion | Tier 2 |
| `animation-iteration-count` | именованные keyframes, задержка, время, finite/infinite, easing | 0 | — | анимационный граф / L | CSS | пауза, fill, переключение, reduced motion | Tier 2 |
| `animation-direction` | именованные keyframes, задержка, время, finite/infinite, easing | 0 | — | анимационный граф / L | CSS | пауза, fill, переключение, reduced motion | Tier 2 |
| `animation-fill-mode` | именованные keyframes, задержка, время, finite/infinite, easing | 0 | — | анимационный граф / L | CSS | пауза, fill, переключение, reduced motion | Tier 2 |
| `animation-play-state` | именованные keyframes, задержка, время, finite/infinite, easing | 0 | — | анимационный граф / L | CSS | пауза, fill, переключение, reduced motion | Tier 2 |
| `background-position` | позиция, cover/contain, no-repeat/repeat | 0 | — | Brush/Image / L | CSS | внутренняя геометрия источника | Tier 2 |
| `background-size` | позиция, cover/contain, no-repeat/repeat | 0 | — | Brush/Image / L | CSS | внутренняя геометрия источника | Tier 2 |
| `background-repeat` | позиция, cover/contain, no-repeat/repeat | 0 | — | Brush/Image / L | CSS | внутренняя геометрия источника | Tier 2 |
| `object-fit` | contain, cover | 0 | — | ContentScale / M | CSS | crop и размеры intrinsic | Tier 2 |
| `mask-image` | none, linear-gradient(направление, стопы с прозрачностью) | 0 | — | graphicsLayer(Offscreen) + DstIn / M | CSS (+ -webkit-mask-image) | стоимость offscreen-слоя на ТВ (решение 2026-12-22) | Tier 2 |
| `grid-template-rows` | length, fr, repeat | 0 | — | Grid Layout / L | CSS | intrinsic и tracks | Tier 2 |
| `visibility` | visible, hidden | 0 | — | placement+semantics / M | CSS | скрытый элемент сохраняет размер | Tier 2 |
| `float` | left, right | 0 | 12† | — / L | CSS | текстовый flow | Отказ: не нужен для экранов и не воспроизведён |
| `scroll-snap-type` | none, x mandatory, y mandatory | 0 | — | BringIntoViewSpec / M | CSS | только VirtualList и Scroll | Tier 1 |
| `scroll-snap-align` | none, start, center, end; одно значение | 0 | — | BringIntoViewSpec / M | CSS | положение считает контейнер | Tier 1 |
| `scroll-behavior` | auto, smooth | 0 | — | прокрутка к фокусу / M | CSS | только VirtualList и прокручиваемый элемент; добавлено KILN-24 | Tier 1 |
| `scroll-padding` | auto, length ≥0; shorthand 1–4 | 0 | — | BringIntoViewSpec / M | CSS | только VirtualList и Scroll | Tier 1 |
| `scroll-padding-top` | auto, length ≥0 | 0 | — | BringIntoViewSpec / M | CSS | только VirtualList и Scroll | Tier 1 |
| `scroll-padding-right` | auto, length ≥0 | 0 | — | BringIntoViewSpec / M | CSS | только VirtualList и Scroll | Tier 1 |
| `scroll-padding-bottom` | auto, length ≥0 | 0 | — | BringIntoViewSpec / M | CSS | только VirtualList и Scroll | Tier 1 |
| `scroll-padding-left` | auto, length ≥0 | 0 | — | BringIntoViewSpec / M | CSS | только VirtualList и Scroll | Tier 1 |

## Правила диалекта

**Селекторы и состояния.** Предлагаются классы, тип примитива и сочетание класса с `:focus`, `:focus-visible`, `:hover`, `:active`, `:disabled`; подмножество потомков и `:is` из пяти файлов нормализуется к конечным правилам только при статически разрешимом дереве. `:root` задаёт токены. Псевдоэлементы `::before`/`::after` — отказ в первом срезе: вместо них явный декоративный элемент с семантикой. Любое неподдержанное выражение даёт диагностику, не игнорируется. `:focus-visible` в Compose соотносится с режимом ввода и реальным focus target; hover не должен влиять на доступность D-pad. Порядок, специфичность, `!important`, правила равенства и состояния должны быть явно согласованы и проверены совместными конфликтными fixtures; полная CSS-каскадная модель не предполагается. Фокус v2 остаётся внутри размеров элемента и не совпадает с акцентом.

**Адаптивность.** Вход — фактическое доступное окно, а не тип устройства. Поддержать `@media` по min/max-width и height и `prefers-reduced-motion`; переводить в те же пороги CSS px / dp и обновлять при resize и складывании. Классы окна — производные от порогов, которые владелец ещё не утвердил; `orientation` и произвольные media features пока диагностировать. Экранные размеры макетного холста не фиксируют размер телефона или ТВ.

**Единицы.** CSS px и Compose dp предлагаются равными по логическим координатам при стандартном масштабе, а не по физическим пикселям; коэффициенты density и пользовательский font scale необходимо согласовать и проверить. Текст — через sp с согласованным преобразованием; `em` относительно вычисленного размера шрифта, `rem` — корневого, `%` относительно CSS-определённой базы конкретного свойства. `vw/vh` — viewport без системных inset, если владелец утвердит; ограниченный `calc` с типизированными `+ - * /`, `var` — разрешение токенов с циклом и fallback, ошибки диагностируются. Измерение процентов при неопределённом размере, RTL и округление — не проверены.

**Переходы и анимация.** Tier 1: transition для width/height, min/max размеров, inset и flex-basis запускает повторный layout каждого кадра; отдельные анимации цвета, opacity и transform используют draw/layer. Интерполируются только совместимые типы; `auto`, разные единицы и `all` требуют явной диагностики или согласованной нормализации, не подменяются scale. У раскрытия постера должны одновременно изменяться измеренные размеры, поток соседей, область hit-test и прокрутка; сравнить rect каждого кадра, отмену/реверс и конечный фокус в Compose и DOM. Учитываются длительность, задержка, cubic-bezier, переключение цели и reduced motion. `@keyframes` и полная группа animation — Tier 2: имена, offsets, итерации, направление, fill и pause; обеспечить тот же набор интерполируемых свойств, иначе ошибка. Статические макеты не показывают реальную динамику приложения.

**Shorthand и наследование.** Frontend разворачивает shorthand в IR до разрешения конкурирующих объявлений, включая сброс неупомянутых longhand, исходный порядок и специфичность. `flex: none → 0 0 auto`, `flex: 1 → 1 1 0%`; `inset`, margin/padding используют обычные правила 1–4 сторон, `margin-block` — 1–2 логические стороны. `font` сбрасывает остальные составляющие шрифта; `background` сбрасывает неуказанные под-свойства слоёв; `border` назначает width/style/color всем сторонам, поэтому конфликт с `border-top-color` разрешается по порядку. Участки shorthand с неподдержанными значениями диагностируются целиком. `color` и font-свойства наследуются до вычисления `em` и `currentColor`; явные inherit/initial/unset и начальные значения должны быть одинаково заданы для каждой цели. Для исключения автоматических browser styles применить явный reset.

**box-sizing.** Поддержать `border-box` и `content-box`: первый включает border и padding в заданный размер, второй прибавляет их к содержимому; учитывать min/max и проценты до размещения. Порядок `Modifier` сам по себе не гарантирует CSS-поведение: нужен собственный measure и набор конфликтных тестов. CSS margin не сливается в разрешённых flex/grid-контейнерах; произвольный блочный flow и margin collapse за границей диалекта. `block` и `inline-block` допускаются только как изолированные примитивы, без общего inline/block flow; для остальных случаев нужна диагностика.

## Покрытие и ограничения

По принятому способу подсчёта: **Tier 1 — 88 свойств, Tier 2 — 15**, не включая custom properties и vendor-синтаксис. Каждое обычное имя из UI-кандидата представлено в Tier 1; 22 custom property разрешаются как токен, два vendor-имени и `-webkit-box` как ограничение строк. Индекс, подписи и особенности холста — обвязка; искусственный фон или обложка могут заменяться изображением лишь после подтверждения. Это покрытие **имён и перечисленных форм**, не доказательство 100% поведения реального приложения: семантическая разметка границ, значения за пределами указанного подмножества, состояние живого UI и кросс-платформенное совпадение требуют проверки. Для всех неизвестных значений — ошибка компиляции, без молчаливого пропуска.

По сравнению с [архитектурой §4](../architecture.md#4-базовые-элементы-и-css) проект добавляет wrap, grid и tracks, многослойные градиенты, inset-тени, вариации текста и переносов, процентные/calc значения и анимацию реальной геометрии; текущая архитектура предусматривает расширение по экрану, что не соответствует решению о предварительном каталоге. Это предложение на согласование, архитектура не изменена. Отказ: float и sticky, генерируемый контент; размытые тени — за пределами Tier 1, а не отдельное CSS-свойство.

Обязательные проверки до реализации каталога: эталонные fixtures DOM computed style и Compose geometry с картами источников, визуальные сравнения ±4 dp, а также холодный старт, PSS, фокус и прокрутка. Сравнение на оборудовании не проводилось.

## Открытые вопросы

1. Ручная ревизия каждого холста: какие заглушки, подписи и рамки не относятся к UI и где находятся остальные макеты? Можно ли подтвердить все значения и состояния по работающему приложению?
2. Утвердить границы каталога, значения и приоритеты, разрешённые селекторы и политику каскада; где зафиксировать браузерный baseline и версии Android?
3. Согласовать точную конверсию CSS px/sp при font scale, пороги классов окна и поведение `auto`/процентов в анимации; подтвердить pixel parity и доступность.
