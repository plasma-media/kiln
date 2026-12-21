# Практика компиляции декларативного интерфейса

> **Цель:** сравнить реализации и собрать проверяемые варианты для архитектуры Kiln.
> **Статус:** черновик
> **Обновлено:** 2026-12-21 · **Решения:** 2026-12-19, 2026-12-20
> **Связанные:** [решения](../decisions.md), [вопросы исходного исследования](tsx-ui-compiler-2026-12.md#открытые-вопросы), [итоги PoC](../evidence/tsx-spike/README.md), [замеры ТВ](../evidence/ui-proto/TV-RUN.md), [дизайн-система §6](../design/plasma-design-system.md#6-движение-и-фокус)

## Контекст проверки

Сравнение опирается на исходники по закреплённым ревизиям и на локальную пробу npm-пакетов.
В матрице «не проверено» означает, что свойство не подтверждено в рамках этого исследования.
Варианты в конце предназначены для этапа B.

В PoC разбор JSX шёл через Oxc, диагностика типов и координаты — через tsrs.
Распознавание части конструкций зависело от имён в AST и временных деклараций.
Например, для экспортируемой функции нужная граница в Oxc включала внешнюю обёртку
`ExportNamedDeclaration`, а в tsrs модификатор входил в узел функции.
Это конкретный пример, почему склейка двух деревьев по диапазону требует контракта.
[Frontend](../../poc/tsx-ui-compiler/src/frontend.ts)

Карты PoC собирались после форматирования по маркерам для Kotlin и в формате
source map v3 для DOM. Android-вывод на двух кадрах эмулятора совпал с ручным Compose,
а последовательность фокуса совпала на проверенном маршруте. Сам фокус обслуживал ручной хост.
DOM совпал с веб-референсом структурно. В сравнении с Compose видны различия шрифтов,
ресемплинга и вертикального шага. При сборке отдельно исправлялись nullable API AGP
для generated sources и видимость регистра фокуса между source sets.
[Карты PoC](../../poc/tsx-ui-compiler/src/format-map.ts), [результаты и остатки](../evidence/tsx-spike/README.md)

## Solid и dom-expressions

**Ревизии и лицензии.** `solidjs/solid` — релиз npm `2.0.6`, тег `solid-js@2.0.6`
(MIT), для старого subpath — `v1.9.13` (MIT).
Исторический pipeline `ryansolid/dom-expressions` проверен на ревизии библиотеки ниже (MIT).
[Solid 2 LICENSE](https://github.com/solidjs/solid/blob/f61fcd272b46533530c76d9db920ddfad2047a42/LICENSE), [Solid 1 LICENSE](https://github.com/solidjs/solid/blob/3be495cec52bf78d7cc61f054af00320ecf4058c/LICENSE), [dom-expressions LICENSE](https://github.com/ryansolid/dom-expressions/blob/c80c6289b7945505e98b62bcae0a90414bb0770e/LICENSE)

- В историческом pipeline Babel различает intrinsic-элемент и компонент.
  Для DOM статический HTML собирается в шаблон, отдельные динамические атрибуты и дети
  получают обновления, события могут делегироваться. Вызов компонента получает пропсы
  с ленивыми реактивными чтениями. Отдельные генераторы DOM, SSR и universal
  разделяют разбор JSX, сохраняя разные примитивы вывода.
  [DOM element](https://github.com/ryansolid/dom-expressions/blob/c80c6289b7945505e98b62bcae0a90414bb0770e/packages/babel-plugin-jsx-dom-expressions/src/dom/element.js),
  [DOM template](https://github.com/ryansolid/dom-expressions/blob/c80c6289b7945505e98b62bcae0a90414bb0770e/packages/babel-plugin-jsx-dom-expressions/src/dom/template.js),
  [component](https://github.com/ryansolid/dom-expressions/blob/c80c6289b7945505e98b62bcae0a90414bb0770e/packages/babel-plugin-jsx-dom-expressions/src/shared/component.js)
- В Solid 2 публичный веб-пакет — `@solidjs/web`. Есть нативный JSX-компилятор
  `@solidjs/compiler` на Oxc и Babel-вариант `@solidjs/babel-plugin`.
  Нативный компилятор принимает TSX, выполняет целевой проход над AST и выдаёт JS с картой
  при `sourceMap: true`. Для TSRX есть отдельная проекция в TSX и композиция карт.
  Для Kiln полезно проследить обычный TSX-путь, включая каркас с синтезированными узлами.
  [README компилятора](https://github.com/solidjs/solid/blob/f61fcd272b46533530c76d9db920ddfad2047a42/packages/compiler/README.md), [точка входа](https://github.com/solidjs/solid/blob/f61fcd272b46533530c76d9db920ddfad2047a42/packages/compiler/src/lib.rs)
- Реактивная зависимость возникает при чтении accessor в отслеживаемом вычислении.
  `createMemo` кэширует производное значение, `untrack` выключает сбор зависимостей
  для чтения. Solid 2 пакетирует записи по микрозадаче. Синхронное чтение сразу после
  setter может увидеть старое значение до `flush()`. Этот случай надо либо включить
  в контракт переносимого кода, либо диагностировать. В 2.x `batch` из 1.x
  уступил место автоматическому пакетированию, `flush` принудительно завершает пачку.
  [Реализация сигналов](https://github.com/solidjs/solid/blob/f61fcd272b46533530c76d9db920ddfad2047a42/packages/signals/src/signals.ts), [правила миграции](https://github.com/solidjs/solid/blob/f61fcd272b46533530c76d9db920ddfad2047a42/documentation/solid-2.0/MIGRATION.md)
- В 1.x `createEffect(fn, initialValue?)` отслеживает чтения в `fn`.
  В 2.x `createEffect(compute, apply)` отслеживает чтения в `compute`.
  `apply(value, prev)` выполняется без отслеживания после фиксации обновления.
  `compute` получает прежнее значение, в первый раз — `undefined`.
  `apply` может вернуть очистку. Async-вычисления, например `createMemo`
  с Promise, взаимодействуют с `<Loading>` для начальной готовности и
  `isPending` для обновлений. Переход к этим API меняет договор об ошибках,
  отмене и видимости промежуточных данных.
  [Экспорты Solid 2](https://github.com/solidjs/solid/blob/f61fcd272b46533530c76d9db920ddfad2047a42/packages/solid/src/index.ts), [миграция эффектов и async](https://github.com/solidjs/solid/blob/f61fcd272b46533530c76d9db920ddfad2047a42/documentation/solid-2.0/MIGRATION.md)
- `For` вызывает сопоставление элементов массива и управляет временем жизни их
  поддеревьев. В 2.x умолчание опирается на идентичность элемента,
  `keyed={false}` — на позицию, а `keyed={(item) => item.id}` — на ключ.
  В последнем случае callback получает accessor элемента, поэтому новая запись с тем же ID
  может обновить содержимое смонтированной строки. Окно по viewport — задача отдельного слоя.
  [For](https://github.com/solidjs/solid/blob/f61fcd272b46533530c76d9db920ddfad2047a42/packages/solid/src/client/flow.ts), [mapArray](https://github.com/solidjs/solid/blob/f61fcd272b46533530c76d9db920ddfad2047a42/packages/signals/src/map.ts)
- `solid-js/universal` в 1.x стал `@solidjs/universal` в 2.x.
  `createRenderer` принимает операции создания элемента и текста, записи свойства,
  вставки, удаления, обхода дерева и обновления текста. Сгенерированный код зовёт
  операции renderer, а реактивный граф остаётся в JS. Layout, фокус и виртуализация
  определяются хостом. Это хороший образец размера платформенного стыка.
  [Solid 1 exports](https://github.com/solidjs/solid/blob/3be495cec52bf78d7cc61f054af00320ecf4058c/packages/solid/package.json), [Solid 2 universal](https://github.com/solidjs/solid/blob/f61fcd272b46533530c76d9db920ddfad2047a42/packages/universal/src/universal.ts),
  [контракт renderer](https://github.com/solidjs/solid/blob/f61fcd272b46533530c76d9db920ddfad2047a42/packages/universal/README.md)
- Тесты фиксируют статический и динамический код DOM/SSR/universal.
  Для Kiln полезны небольшие фикстуры с одним изменяемым свойством и контрольные
  точки карт. Универсальный JS renderer и полная async-семантика Solid потянут
  самостоятельный рантайм-контракт на Android.
  [DOM goldens](https://github.com/ryansolid/dom-expressions/blob/c80c6289b7945505e98b62bcae0a90414bb0770e/packages/babel-plugin-jsx-dom-expressions/test/dynamic-dom.spec.js),
  [Solid 2 universal goldens](https://github.com/solidjs/solid/blob/f61fcd272b46533530c76d9db920ddfad2047a42/packages/compiler/__tests__/universal-fixtures.test.js)

## Jetpack Compose и Compose for TV

**Ревизия и лицензия.** `androidx/androidx` (Apache-2.0), ссылки ведут на один
снимок исходников. Выбор версии BOM и доступность API в нём оставлены этапу B.
[LICENSE](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/LICENSE.txt)

### Раскладка

`Layout` задаёт `MeasurePolicy`, который получает дочерние `Measurable` и
ограничения min/max в пикселях, выбирает размер контейнера и расставляет
`Placeable`. Compose обычно измеряет каждого ребёнка один раз за проход,
поэтому наивное «сначала измерить всех, потом перемерить с flex-shrink» неверно
как общий алгоритм. Intrinsic queries имеют отдельный контракт измерения и цену.
Следует заранее определить, откуда берётся basis, какие варианты auto поддерживаются
и когда нужно отдельное адаптерное измерение текста.
[Layout](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/ui/ui/src/commonMain/kotlin/androidx/compose/ui/layout/Layout.kt),
[MeasurePolicy](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/ui/ui/src/commonMain/kotlin/androidx/compose/ui/layout/MeasurePolicy.kt)

У `Row` вес делит остаток после измерения детей без веса, а в бесконечной
прокручиваемой оси вес игнорируется. Это полезный быстрый путь для ограниченной
геометрии. CSS basis, shrink, min/max, gap и порядок округления требуют явных правил.
Позиционированные дети и clipping стоит проверять отдельно от потока flex.
[Row](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/foundation/foundation-layout/src/commonMain/kotlin/androidx/compose/foundation/layout/Row.kt)

### Фокус, прокрутка и взаимодействия

- `FocusRequester` привязан к живому узлу, порядок модификаторов важен.
  `focusProperties` задаёт допустимость фокуса и переходы, включая вход и выход группы.
  По умолчанию двумерный поиск опирается на геометрию.
  `focusRestorer` восстанавливает последнего ребёнка группы с fallback при отказе.
  Для возврата в размонтированное окно понадобится внешний стабильный ID и ожидание
  появления цели. Смена маршрута должна отменять прежнюю попытку восстановления.
  [FocusRequester](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/ui/ui/src/commonMain/kotlin/androidx/compose/ui/focus/FocusRequester.kt),
  [FocusProperties](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/ui/ui/src/commonMain/kotlin/androidx/compose/ui/focus/FocusProperties.kt),
  [2D-поиск](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/ui/ui/src/commonMain/kotlin/androidx/compose/ui/focus/TwoDimensionalFocusSearch.kt),
  [FocusRestorer](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/ui/ui/src/commonMain/kotlin/androidx/compose/ui/focus/FocusRestorer.kt)
- `onPreviewKeyEvent` идёт к сфокусированному потомку, `onKeyEvent` возвращается от него.
  `true` останавливает распространение. Повтор, Back, захват стрелок в IME/seek
  и двойной OK требуют сценариев для маршрутизации. Касания, колесо мыши и инерцию
  обслуживает платформенный слой прокрутки. `BringIntoViewSpec` задаёт расчёт
  дистанции прокрутки, например pivot для фокусируемого ребёнка во вложенном ряду.
  [Клавиши](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/ui/ui/src/commonMain/kotlin/androidx/compose/ui/input/key/KeyInputModifier.kt),
  [BringIntoViewSpec](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/foundation/foundation/src/commonMain/kotlin/androidx/compose/foundation/gestures/BringIntoViewSpec.kt)
- `InteractionSource` публикует парные события Focus/Unfocus, Hover Enter/Exit,
  Press/Release/Cancel. `IndicationNodeFactory` позволяет рисовать отклик через
  modifier node, в том числе внутренний кант. Для K2/C1/A3 имеет смысл проверить
  одну точку чтения этих состояний и композицию цветов при одновременных hover/focus/press.
  Рисование K2 должно укладываться в зарезервированный слот. C1 и A3 меняют поверхность,
  кант и текст без перерасчёта соседней геометрии.
  [InteractionSource](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/foundation/foundation/src/commonMain/kotlin/androidx/compose/foundation/interaction/InteractionSource.kt),
  [Indication](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/foundation/foundation/src/commonMain/kotlin/androidx/compose/foundation/Indication.kt),
  [токены фокуса](../design/plasma-design-system.md#62-токены-фокуса-v2)
- TV Foundation заменяет прежние `TvLazyRow`/`TvLazyColumn` обычными
  `LazyRow`/`LazyColumn` из Compose Foundation. Вместо `pivotOffsets` применяется
  `LocalBringIntoViewSpec`. Из `androidx.tv:tv-material` полезно изучить семантику
  TV-компонентов и их обработку фокуса. Готовая Surface поддерживает scale, glow и border,
  которые следует оценивать относительно токенов v2.
  [Миграция lazy](https://developer.android.com/training/tv/playback/compose/lists),
  [релизы TV](https://developer.android.com/jetpack/androidx/releases/tv),
  [TV Surface](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/tv/tv-material/src/main/java/androidx/tv/material3/Surface.kt)

### Состояние и списки

`mutableStateOf` уведомляет области, прочитавшие значение, согласно политике
эквивалентности. `derivedStateOf` кэширует вычисление и отслеживает snapshot-чтения.
`snapshotFlow` переносит наблюдаемое чтение в Flow, выдаёт изменившиеся значения
и может пропускать промежуточные состояния. `LaunchedEffect` отменяет корутину
при смене ключей или выходе из композиции. Для переноса следует отдельно определить
момент первой доставки эффекта, равенство результата, порядок очистки и ключ владения.
[SnapshotState](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/runtime/runtime/src/commonMain/kotlin/androidx/compose/runtime/SnapshotState.kt),
[DerivedState](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/runtime/runtime/src/commonMain/kotlin/androidx/compose/runtime/DerivedState.kt),
[SnapshotFlow](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/runtime/runtime/src/commonMain/kotlin/androidx/compose/runtime/SnapshotFlow.kt),
[Effects](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/runtime/runtime/src/commonMain/kotlin/androidx/compose/runtime/Effects.kt)

В lazy DSL уникальный стабильный `key` связывает позицию прокрутки и состояние
с элементом, `contentType` группирует совместимые для переиспользования композиции.
Prefetch предварительно подготавливает контент и измерение; есть собственные настройки
для вложенных списков и cache window. Prefetch и наличие цели в активном дереве фокуса
следует измерять отдельно. Для проверки кандидатов нужны assertions на текущий ключ,
видимый диапазон и восстановление состояния после перестановки.
[Lazy DSL](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/foundation/foundation/src/commonMain/kotlin/androidx/compose/foundation/lazy/LazyDsl.kt),
[LazyListState](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/foundation/foundation/src/commonMain/kotlin/androidx/compose/foundation/lazy/LazyListState.kt),
[prefetch](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/foundation/foundation/src/commonMain/kotlin/androidx/compose/foundation/lazy/LazyListPrefetchStrategy.kt)

В upstream есть сценарии восстановления во вложенном lazy-списке и fallback
после неудачного восстановления. Тесты nested prefetch проверяют, например,
отмену вложенных запросов. Для Kiln такие сценарии дополняют скриншот,
поскольку итоговый кадр скрывает потерю фокуса на промежуточном шаге.
[Тесты focus restore](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/ui/ui/src/androidDeviceTest/kotlin/androidx/compose/ui/focus/FocusRestorerTest.kt),
[тесты nested prefetch](https://github.com/androidx/androidx/blob/ece71d1e4524074487f8b38d30e1b2812b6c3221/compose/foundation/foundation/integration-tests/lazy-tests/src/androidTest/kotlin/androidx/compose/foundation/lazy/list/LazyListNestedPrefetchingTest.kt)

## Mitosis

**Ревизия и лицензия.** `BuilderIO/mitosis` (MIT).
[LICENSE](https://github.com/BuilderIO/mitosis/blob/e320f861f34426268c3812d343e4692ed1397ab4/LICENSE)

- JSX frontend строит JSON с `MitosisComponent` и `MitosisNode`.
  Узлы содержат свойства, bindings, slots, scope и детей. В IR часть hook,
  state и binding остаётся фрагментами кода в строках. Solid-генератор
  переводит узлы в JSX, обрабатывает реактивные ссылки и размещение CSS,
  форматирует результат через Prettier. Для перевода в Kotlin важнее
  типизировать выражения до эмиссии, иначе каждому эмиттеру понадобится свой
  разбор строк и своя интерпретация допустимой семантики.
  [Парсер](https://github.com/BuilderIO/mitosis/blob/e320f861f34426268c3812d343e4692ed1397ab4/packages/core/src/parsers/jsx/index.ts),
  [Component](https://github.com/BuilderIO/mitosis/blob/e320f861f34426268c3812d343e4692ed1397ab4/packages/core/src/types/mitosis-component.ts),
  [Node](https://github.com/BuilderIO/mitosis/blob/e320f861f34426268c3812d343e4692ed1397ab4/packages/core/src/types/mitosis-node.ts),
  [Solid generator](https://github.com/BuilderIO/mitosis/blob/e320f861f34426268c3812d343e4692ed1397ab4/packages/core/src/generators/solid/index.ts)
- Ограничения выражены и lint-правилами, например запреты условного кода
  в теле компонента, destructuring state и async-методов на state.
  Для неподдерживаемой формы есть target-specific ветки, плагины
  pre/post JSON и pre/post code, а также compile-away компонентов.
  Целевой адаптер полезен для закрытых платформенных возможностей. Произвольный
  вывод через plugin или raw code уменьшает гарантии паритета и диагностики.
  [Ограничение условного кода](https://github.com/BuilderIO/mitosis/blob/e320f861f34426268c3812d343e4692ed1397ab4/packages/eslint-plugin/docs/rules/no-conditional-logic-in-component-render.md),
  [async-ограничение](https://github.com/BuilderIO/mitosis/blob/e320f861f34426268c3812d343e4692ed1397ab4/packages/eslint-plugin/docs/rules/no-async-methods-on-state.md),
  [целевой код](https://github.com/BuilderIO/mitosis/blob/e320f861f34426268c3812d343e4692ed1397ab4/packages/core/src/helpers/plugins/process-target-blocks.ts),
  [compile-away](https://github.com/BuilderIO/mitosis/blob/e320f861f34426268c3812d343e4692ed1397ab4/packages/core/src/plugins/compile-away-components.ts)
- CSS проходит через правила цели. У Solid-генератора есть извлечение CSS в
  style tag и другие режимы, у платформенных целей свои преобразования.
  Это образец разделения статических свойств и динамических bindings.
  Переносимые D-pad, восстановление фокуса и окно списка не проверены.
  [Стили Solid](https://github.com/BuilderIO/mitosis/blob/e320f861f34426268c3812d343e4692ed1397ab4/packages/core/src/generators/solid/helpers/styles.ts),
  [преобразователь стилей](https://github.com/BuilderIO/mitosis/blob/e320f861f34426268c3812d343e4692ed1397ab4/packages/core/src/plugins/map-styles.ts). React Native-генератор,
  например, пропускает media queries с предупреждением и переводит строковые px
  в числа. Такой пропуск для обязательного свойства Kiln лучше заменить
  явной ошибкой либо документированным fallback.
  [React Native generator](https://github.com/BuilderIO/mitosis/blob/e320f861f34426268c3812d343e4692ed1397ab4/packages/core/src/generators/react-native/index.ts)
- Goldens фиксируют форму IR и текст сгенерированных компонентов, e2e
  проверяет поведение полученных приложений. Форматирование генерируемого кода
  полезно для ревью и для стабильных goldens. В просмотренном Solid-генераторе
  наружу возвращается строка, поэтому сквозная карта до JSX по этому пути
  не подтверждена.
  [Снимки IR](https://github.com/BuilderIO/mitosis/blob/e320f861f34426268c3812d343e4692ed1397ab4/packages/core/src/__tests__/__snapshots__/parse-jsx.test.ts.snap),
  [снимки Solid](https://github.com/BuilderIO/mitosis/blob/e320f861f34426268c3812d343e4692ed1397ab4/packages/core/src/__tests__/__snapshots__/solid.test.ts.snap),
  [e2e](https://github.com/BuilderIO/mitosis/blob/e320f861f34426268c3812d343e4692ed1397ab4/e2e/e2e-app/tests/main.spec.ts)

## Redwood и Treehouse

**Ревизия и лицензия.** `cashapp/redwood` (Apache-2.0).
README снимка сообщает, что активная разработка прекращена.
[LICENSE](https://github.com/cashapp/redwood/blob/5c49a0bcc224b7fef10316bfdeb227639bcc42ec/LICENSE.txt), [README](https://github.com/cashapp/redwood/blob/5c49a0bcc224b7fef10316bfdeb227639bcc42ec/README.md)

- Схема — Kotlin-декларации аннотированных виджетов, свойств, событий, слотов и
  модификаторов с числовыми тегами. Генератор создаёт `@Composable` API,
  widget interfaces/factories и протокольные адаптеры. Layout-модификаторы имеют
  типизированные значения и область применения. Прикладной код остаётся Kotlin:
  Compose Runtime уже управляет состоянием и рекомпозицией, KMP даёт общие типы
  и платформенные реализации, Kotlin/JS подходит гостю Treehouse.
  Это объясняет устройство стека по коду. Исторические мотивы выбора языка не проверены.
  [Схема layout](https://github.com/cashapp/redwood/blob/5c49a0bcc224b7fef10316bfdeb227639bcc42ec/redwood-layout-schema/src/main/kotlin/app/cash/redwood/layout/schema.kt),
  [схема test app](https://github.com/cashapp/redwood/blob/5c49a0bcc224b7fef10316bfdeb227639bcc42ec/test-app/schema/src/main/kotlin/com/example/redwood/testapp/schema.kt),
  [генератор](https://github.com/cashapp/redwood/blob/5c49a0bcc224b7fef10316bfdeb227639bcc42ec/redwood-tooling-codegen/src/main/kotlin/app/cash/redwood/tooling/codegen/GenerateCommand.kt)
- В Treehouse гость передаёт изменения дерева, свойств и цепочек модификаторов
  с ID и тегами. Хост возвращает события с ID/тегом и сериализуемыми аргументами.
  Мост Zipline нужен для доставки и исполнения гостя. Compose UI на хосте
  реализует физические узлы, а layout-адаптер использует Yoga и размещение
  через Compose Layout. Это пример границы между декларацией и измерением,
  включая отдельный путь прокрутки.
  [Протокол](https://github.com/cashapp/redwood/blob/5c49a0bcc224b7fef10316bfdeb227639bcc42ec/redwood-protocol/src/commonMain/kotlin/app/cash/redwood/protocol/protocol.kt),
  [гость](https://github.com/cashapp/redwood/blob/5c49a0bcc224b7fef10316bfdeb227639bcc42ec/redwood-treehouse/src/commonMain/kotlin/app/cash/redwood/treehouse/ZiplineTreehouseUi.kt),
  [Compose flex](https://github.com/cashapp/redwood/blob/5c49a0bcc224b7fef10316bfdeb227639bcc42ec/redwood-layout-composeui/src/commonMain/kotlin/app/cash/redwood/layout/composeui/ComposeUiFlexContainer.kt)
- Lazy layout имеет выделенную схему и Compose-реализацию. Передача
  интервала загруженных элементов и число элементов до/после окна
  отделены от платформенного виджета. Для Kiln это пример явного контракта
  окна и тестирования на двух уровнях. TV-фокус и сквозные карты исходников
  для генерируемого Kotlin в изученных местах не проверены.
  [Lazy schema](https://github.com/cashapp/redwood/blob/5c49a0bcc224b7fef10316bfdeb227639bcc42ec/redwood-lazylayout-schema/src/main/kotlin/app/cash/redwood/lazylayout/widgets.kt),
  [Compose lazy](https://github.com/cashapp/redwood/blob/5c49a0bcc224b7fef10316bfdeb227639bcc42ec/redwood-lazylayout-composeui/src/commonMain/kotlin/app/cash/redwood/lazylayout/composeui/ComposeUiLazyList.kt)
- Для Kiln полезны типизированные фабрики, декларация событий и проверки
  совместимости контрактов. Протокол удалённого дерева добавил бы отдельную
  модель жизненного цикла в Android. Тестовая схема, expected Kotlin,
  протокольные тесты и снимки размеров проверяют разные классы регрессий.
  [Тест генерации Compose](https://github.com/cashapp/redwood/blob/5c49a0bcc224b7fef10316bfdeb227639bcc42ec/redwood-tooling-codegen/src/test/kotlin/app/cash/redwood/tooling/codegen/ComposeGenerationTest.kt),
  [протокольный тест](https://github.com/cashapp/redwood/blob/5c49a0bcc224b7fef10316bfdeb227639bcc42ec/redwood-protocol/src/commonTest/kotlin/app/cash/redwood/protocol/ProtocolTest.kt),
  [снимки layout](https://github.com/cashapp/redwood/blob/5c49a0bcc224b7fef10316bfdeb227639bcc42ec/redwood-layout-composeui/src/androidUnitTest/kotlin/app/cash/redwood/layout/composeui/ComposeUiFlexContainerTest.kt)

## Native Shell (nsh) и NTV

### nsh 0.10.0

**Ревизия и лицензия.** `longbridge/nsh` `v0.10.0` (`138a434`), Apache-2.0.
[LICENSE](https://github.com/longbridge/nsh/blob/138a434c038b0d7604eb8eaf82719aeb882629b2/LICENSE-APACHE), [релиз](https://github.com/longbridge/nsh/releases/tag/v0.10.0)

- TSX проходит сборку, а JS на Android исполняется в QuickJS. Общий Rust core
  хранит дерево, разбирает свойства и utility-классы, передаёт flex/grid значения
  в Taffy и выпускает операции монтирования. Поля Taffy различают абсолютные
  длины, проценты и auto. Метрики Android-хоста и координаты UI движка
  сходятся на стыке монтирования. Android-хост на Java применяет
  операции к View, связывает кадры и визуальные свойства с нативными объектами.
  Таким образом часть CSS относится к расчёту размеров в core и часть — к отрисовке
  хостом. Нативный backend сам по себе ничего не говорит о наличии JS VM.
  [Сборка](https://github.com/longbridge/nsh/blob/138a434c038b0d7604eb8eaf82719aeb882629b2/crates/nsh-cli/src/build.rs),
  [QuickJS](https://github.com/longbridge/nsh/blob/138a434c038b0d7604eb8eaf82719aeb882629b2/Cargo.toml), [Taffy](https://github.com/longbridge/nsh/blob/138a434c038b0d7604eb8eaf82719aeb882629b2/crates/nsh-core/src/geometry/taffy.rs),
  [классы](https://github.com/longbridge/nsh/blob/138a434c038b0d7604eb8eaf82719aeb882629b2/crates/nsh-core/src/core/classes.rs),
  [операции](https://github.com/longbridge/nsh/blob/138a434c038b0d7604eb8eaf82719aeb882629b2/crates/nsh-core/src/ops.rs),
  [Android mounter](https://github.com/longbridge/nsh/blob/138a434c038b0d7604eb8eaf82719aeb882629b2/crates/nsh-platform-android/java/com/longbridge/nsh/Mounter.java)
- `focusVisibleStyle` выражает видимый фокус, в частности после перехода
  клавиатурой или пультом. У движка есть отдельные стили hover и active, а
  события и фокус привязаны к View. Android `KeyDispatch` использует
  `focusSearch(direction)` и обрабатывает границы встроенного хоста.
  Это пример разделения способа ввода, фактического фокуса и состояния отрисовки.
  Сквозное восстановление прикладной позиции по ID остаётся предметом проверки.
  [Элементы и состояния](https://nsh.dev/elements/),
  [объявления TSX](https://github.com/longbridge/nsh/blob/138a434c038b0d7604eb8eaf82719aeb882629b2/crates/nsh-js/src/declarations.rs),
  [KeyDispatch](https://github.com/longbridge/nsh/blob/138a434c038b0d7604eb8eaf82719aeb882629b2/crates/nsh-platform-android/java/com/longbridge/nsh/KeyDispatch.java)
- У `List` собственный layout и окно виртуализации. Сборщик хранит
  source maps, а в исходниках есть тесты Android для фокуса встроенного хоста,
  тесты стилей и инструменты для тестов TSX. Их прохождение в этой задаче не проверено.
  [List](https://github.com/longbridge/nsh/blob/138a434c038b0d7604eb8eaf82719aeb882629b2/crates/nsh-core/src/core/list.rs),
  [карты сборки](https://github.com/longbridge/nsh/blob/138a434c038b0d7604eb8eaf82719aeb882629b2/crates/nsh-cli/src/build.rs),
  [EmbeddedFocusRegression](https://github.com/longbridge/nsh/blob/138a434c038b0d7604eb8eaf82719aeb882629b2/crates/nsh-platform-android/tests/java/com/longbridge/nsh/EmbeddedFocusRegression.java),
  [тестовый хост](https://github.com/longbridge/nsh/blob/138a434c038b0d7604eb8eaf82719aeb882629b2/crates/nsh-cli/src/test_host.rs)

В существующем замере на Google TV, 4K HDR с общей фикстурой и 10 холодными
и 10 тёплыми запусками картина была следующей. Время рамки прокрутки в отчёте
означает интервалы предъявления SurfaceFlinger.

| Метрика | nsh 0.10.0 | Ручной Compose |
| --- | ---: | ---: |
| Холодный READY p50/p95, мс | 1712/2012 | 1452/1526 |
| Холодный TotalTime p50, мс | 328 | 528 |
| PSS покой/после скролла, КиБ | 123309/324927 | 86864/112841 |
| Интервал прокрутки p50/p95, мс | 16,7/100,1 | 33,3/33,4 |
| Отклик фокуса p50/p95, мс | 315/365 | 126/226 |

Измерены сборки приложений целиком. Более быстрый `TotalTime` вместе с более
поздним `READY` указывает на работу после запуска Activity. JS-инициализация,
построение дерева, перенос операций в Android-хост и загрузка изображений —
кандидаты на вклад в задержку и память. Доля каждого слоя, причина хвоста прокрутки
и вклад сборщика мусора не проверены. Для них нужны фазовые метки, трейс и контрольные
сборки с одинаковыми изображениями и окном списка. Данных по плееру и циклу
утечек nsh нет. [Протокол и таблица замера](../evidence/ui-proto/TV-RUN.md#nsh--2026-12-20)

### NTV

**Ревизия и лицензия.** `Ackites/NTV` `39cf212e38d694334ecda345b4e0a0d9a2396cc7`,
Apache-2.0. Сторонние части оговорены отдельно. NTV изучен как приложение на nsh.
[LICENSE](https://github.com/Ackites/NTV/blob/39cf212e38d694334ecda345b4e0a0d9a2396cc7/LICENSE), [сторонние компоненты](https://github.com/Ackites/NTV/blob/39cf212e38d694334ecda345b4e0a0d9a2396cc7/THIRD_PARTY_NOTICES.md)

- `ui/layout.ts` выделяет phone/tablet/desktop/tv, учитывает аппаратный idiom
  и локальное переопределение TV. `TvShell` задаёт rail и Back для
  вложенной навигации. У плеера свои стрелки при скрытых контролах, с видимыми
  контролами перемещение снова ведёт native D-pad focus. Полезная граница для общего
  слоя — экран объявляет область и намерение, платформенный хост держит живой фокус.
  [Layout](https://github.com/Ackites/NTV/blob/39cf212e38d694334ecda345b4e0a0d9a2396cc7/ui/layout.ts), [TV preference](https://github.com/Ackites/NTV/blob/39cf212e38d694334ecda345b4e0a0d9a2396cc7/store/tv-mode.ts),
  [TvShell](https://github.com/Ackites/NTV/blob/39cf212e38d694334ecda345b4e0a0d9a2396cc7/pages/main/TvShell.tsx), [Player](https://github.com/Ackites/NTV/blob/39cf212e38d694334ecda345b4e0a0d9a2396cc7/pages/Player.tsx)
- `Pressable` на `BaseButton` сочетает utility-классы hover/active/focus-visible
  с `activeStyle` и `focusVisibleStyle`. TV даёт 3pt ring и scale 1,04
  на карточках, 1,03 на контролах. При reduced motion scale отключается,
  на touch выделен hit slop. У Kiln переносим общий механизм, а оформление задаёт
  K2/C1/A3. Увеличение кнопки и внешний ring NTV конфликтуют с требованиями C1/A3.
  [Обёртка взаимодействия](https://github.com/Ackites/NTV/blob/39cf212e38d694334ecda345b4e0a0d9a2396cc7/ui/interaction.tsx), [кнопки](https://github.com/Ackites/NTV/blob/39cf212e38d694334ecda345b4e0a0d9a2396cc7/ui/button.tsx),
  [фокус v2](../design/plasma-design-system.md#62-токены-фокуса-v2)
- Постерная сетка задаёт `estimatedItemSize` по ширине и aspect ratio,
  а при изменении числа колонок или пропорции перестраивает виртуальный список.
  Это пример зависимости окна от конфигурации layout. Сохранение целевого ID через
  такое перестроение надо проверять отдельно. Тесты NTV покрывают в том числе
  логику плеера. Сквозная трассировка TSX после упаковки и набор сценариев
  восстановления фокуса не проверены.
  [PosterGrid](https://github.com/Ackites/NTV/blob/39cf212e38d694334ecda345b4e0a0d9a2396cc7/components/PosterGrid.tsx), [тест действий плеера](https://github.com/Ackites/NTV/blob/39cf212e38d694334ecda345b4e0a0d9a2396cc7/components/player/media-actions.test.tsx)
- В таблице замеров выше сравниваются прототипы nsh и Compose.
  Сопоставимый замер приложения NTV в локальном протоколе не найден.
  [Таблица замера](../evidence/ui-proto/TV-RUN.md#nsh--2026-12-20)

## tsrs и Oxc

**Ревизии и лицензии.** `oxc-project/tsrs` тег `v7.1.0` (`a65767f`),
Apache-2.0. `oxc-project/oxc` — снимок исходников с workspace 0.163.0,
MIT. Отдельно проверены бинарные npm-пакеты той же версии Oxc.
[tsrs LICENSE](https://github.com/oxc-project/tsrs/blob/a65767fabed748f84e7293abfa4c853a02f560be/LICENSE), [Oxc LICENSE](https://github.com/oxc-project/oxc/blob/ee0c372b78c6bf1829afd88cd2e5b1dbaa810f14/LICENSE), [Oxc workspace](https://github.com/oxc-project/oxc/blob/ee0c372b78c6bf1829afd88cd2e5b1dbaa810f14/Cargo.toml)

- `tsrs/sync` предоставляет объект API и снимок проекта из tsconfig.
  Через `program` доступны diagnostics и структурированный AST с `forEachChild`,
  через `checker` — типы, символы, разрешение alias. `tsrs/ast` экспортирует
  предикаты узлов и enum, пригодные для обхода. У контейнеров API отдельный
  жизненный цикл. Снимок освобождается по завершении, API закрывает сервер.
  Синхронный вызов размечает подходящий путь для CLI, а для редактора есть async API.
  [Экспорты SDK](https://github.com/oxc-project/tsrs/blob/a65767fabed748f84e7293abfa4c853a02f560be/npm/tsrs/package.json), [Node API и покрытие](https://github.com/oxc-project/tsrs/blob/a65767fabed748f84e7293abfa4c853a02f560be/docs/NODE_API.md)
- Раздел покрытия upstream помечает часть checker-операций как partial.
  Маленькая проверка подтверждает конкретные обращения, всей семантики
  типов и resolution она не покрывает. Поддержка `sourceMap` в CLI
  относится к штатному TS emit. Эмиттер Kotlin и передача карты через
  последующие проходы DOM остаются ответственностью Kiln.
  [Различия по умолчанию](https://github.com/oxc-project/tsrs/blob/a65767fabed748f84e7293abfa4c853a02f560be/docs/DEFAULTS.md), [статус API](https://github.com/oxc-project/tsrs/blob/a65767fabed748f84e7293abfa4c853a02f560be/docs/NODE_API.md)
- `oxc-parser` возвращает ESTree-подобный AST, синтаксические ошибки и метаданные
  модуля. `oxc-transform` делает понижение синтаксиса и генерацию JS или сохраняет
  JSX при `jsx: "preserve"`; умеет source map. Rust codegen использует позиции
  AST и исходный текст для карты. На границе Rust → Node следует отдельно
  фиксировать единицы координат. Синтаксический и семантический анализ Oxc полезен
  для emit, TypeScript-типы в исследуемой цепочке запрашиваются через tsrs.
  [NAPI parser](https://github.com/oxc-project/oxc/blob/ee0c372b78c6bf1829afd88cd2e5b1dbaa810f14/napi/parser/src/lib.rs), [NAPI transform](https://github.com/oxc-project/oxc/blob/ee0c372b78c6bf1829afd88cd2e5b1dbaa810f14/napi/transform/src/lib.rs),
  [Rust codegen](https://github.com/oxc-project/oxc/blob/ee0c372b78c6bf1829afd88cd2e5b1dbaa810f14/crates/oxc_codegen/src/lib.rs),
  [тесты трансформации](https://github.com/oxc-project/oxc/blob/ee0c372b78c6bf1829afd88cd2e5b1dbaa810f14/napi/transform/test/transform.test.ts)

## Проверка tsrs/oxc

Стенд `/tmp/kiln-tsrs-probe`, Linux, Node `v24.15.0`, npm `11.12.1`.
Установка через `latest` разрешилась в tsrs `7.1.0`, oxc-parser и oxc-transform
`0.163.0`. `tsrs --version` вернул `Version 7.1.2 (tsrs 7.1.0, microsoft/TypeScript@715a8bf8d11b)`.
`npm ls typescript --all` показал пустое дерево.

```sh
cd /tmp/kiln-tsrs-probe
npm init -y
time npm install --save-exact tsrs@latest oxc-parser@latest oxc-transform@latest
time node probe.mjs
time ./node_modules/.bin/tsrs --noEmit
time ./node_modules/.bin/tsrs --noEmit false --noEmitOnError false --sourceMap --inlineSources --outDir out
```

В `model.ts` объявлен экспортируемый `Item` с полями `id` и `label` типа
`string`. `ui.d.ts` задаёт узкие сигнатуры `createSignal`, `Show`, `For`
и описывает JSX-теги `section`/`button`. Это декларации для проверки
компилятора, без исполнения библиотеки Solid. Конфигурация `strict`,
`jsx: "preserve"`, `module: "NodeNext"`, `target: "ES2022"`, `noEmit: true`.

```tsx
import type { Item as Row } from "./model.js";
import { createSignal, For, Show } from "./ui.js";
export function Screen(props: { readonly rows: readonly Row[] }) {
  const [count, setCount] = createSignal(0);
  const bad: string = count();
  return <section title="Ё😀" id="main">
    <Show when={count() >= 0}>
      <For each={props.rows}>{item =>
        <button data-id={item.id} onClick={() => setCount(count() + 1)}>{item.label}</button>
      }</For>
    </Show>
  </section>;
}
```

`probe.mjs` открывает `API.createSnapshot({ openProjects: [config] })`, берёт
`getConfiguredProject(config)` и `program.getSourceFile(file)`, затем рекурсивно
вызывает `node.forEachChild`. Предикаты `isJsxElement`, `isJsxAttribute`,
`isImportSpecifier` и `isCallExpression` импортированы из `tsrs/ast`.
`checker.typeToString(checker.getTypeAtLocation(call))` и
`checker.getAliasedSymbol(checker.getSymbolAtLocation(importName))`
проверяются assertions. Диагностики получены через
`getSyntacticDiagnostics` и `getSemanticDiagnostics` по `screen.tsx`.
Координаты берутся из `getStart(sf)` и `sf.getLineAndCharacterOfPosition`;
строка и колонка для человека увеличены на 1.

| Проверка | Фактический вывод | Exit | Wall |
| --- | --- | ---: | ---: |
| Установка | 7 пакетов, версии выше | 0 | 3,702 с |
| AST и checker | Теги `section Show For button`, атрибуты `title id when each data-id onClick`, `count()` → `number`, `Row` → `Item` | 0 | 0,095 с на всю Node-пробу |
| Диагностика внутри API | 0 синтаксических, TS2322 на 5:9 | 0 | тот же запуск |
| Координаты и карта Oxc | `id` со смещения 271, 6:31 в обеих API, 0 ошибок `parseSync`, `map.sources = ["screen.tsx"]`, 328 символов `mappings` | 0 | тот же запуск |
| CLI `--noEmit` с ошибкой в fixture | `screen.tsx(5,9): error TS2322: Type 'number' is not assignable to type 'string'.` | 2 | 0,066 с |
| CLI с `sourceMap` и разрешённым emit при ошибке | TS2322, `out/screen.jsx.map` создан, `sources = ["../screen.tsx"]`, 606 символов `mappings`, `sourcesContent` содержит `Ё😀` | 2 | 0,078 с |

Oxc вызван через `parseSync("screen.tsx", source, { lang: "tsx" })` и
`transformSync("screen.tsx", source, { jsx: "preserve", sourcemap: true })`.
Проверены точное совпадение `sourcesContent` с исходником и непустая карта.
Проверка позиции `id` стоит после BMP-символа и суррогатной пары, поэтому
смещение 271 соответствует индексу JS-строки, а не счётчику UTF-8 байтов.
Декодирование отдельных сегментов VLQ и точность при склейке карт не проверены.
На подготовительном запуске CLI также нашёл TS1038 из-за лишнего `declare`
внутри `declare global`. После правки декларации финальный CLI оставил только
намеренно внесённый TS2322.

## Матрица практик

| Источник | A · Диалект и frontend | B · Элементы и CSS | C · Фокус и ввод | D · Реактивность | E · Списки | F · Карты и диагностика | G · Тестирование |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Solid / dom-expressions | JSX, целевые проходы по AST | DOM-шаблон, CSS браузера | DOM события, spatial и restore в хосте | Signals, tracked compute, отдельный apply в 2.x | `For`, ключ и окно отдельны | Карта compiler, композиция с проекцией | Fixtures DOM/SSR/universal и реактивность |
| Jetpack Compose | Kotlin и Compose plugin | `Layout`, `MeasurePolicy`, dp/sp, вес | Native focus, focusProperties/restorer, preview keys, interactions | Snapshots, derived state, coroutine effects | Lazy foundation, key/contentType, prefetch | Привязка к сгенерированному Kotlin через карту Kiln | Измерения, semantics и сценарии поведения как уровни проверки |
| Mitosis | JSX → JSON IR, lint, target/plugin | Статические props и bindings, CSS целевого backend | Единый spatial/restore не проверен | Hooks/state в целевые API, часть IR строковая | `For`, общая виртуализация не проверена | Сквозная карта Solid-пути не проверена | Goldens IR и кода, e2e |
| Redwood / Treehouse | Kotlin-схема → API и виджеты | Типизированные модификаторы, Yoga + Compose | События и хост, TV-политика не проверена | Compose Runtime; Treehouse передаёт изменения дерева | Window/paging через специализированную схему | Сквозная карта Kotlin не проверена | Codegen, протокол, layout snapshots |
| nsh | TSX bundle и runtime | Utility-классы, Taffy, Android View | Native focusSearch, focus-visible, hover/active | QuickJS с сигналами, операции монтирования | Core List и окно | Source maps в сборке | Core tests, Android focus regression, test host |
| NTV | Приложение TSX поверх nsh | Примитивы nsh, размеры из form factor | TV shell, Back, плеер и D-pad, touch hit slop | Signals и computed в приложении | Постерная сетка с оценкой размеров | Карта упакованного NTV не проверена | Unit-тесты логики, сопоставимый замер не проверен |
| tsrs / Oxc | TSX, AST и checker tsrs, Oxc для parse/emit | Уровень языка | Уровень языка | Уровень языка | Уровень языка | Позиции узлов, диагностика, штатные TS/JS maps | API probe, тесты парсера и трансформера |

## Выводы для архитектуры Kiln

**A. Frontend и диалект.** Кандидат с одним AST — `tsrs/sync` для разбора,
диагностики, связывания импортов и типов, Oxc для последующей обработки веб-вывода.
Он сокращает преобразования координат и идентичности узлов. Альтернатива —
ESTree Oxc для синтаксического разбора и tsrs для семантики, как в PoC.
У неё нужна явная таблица соответствия по диапазону и виду узла, включая alias,
экспорт-обёртки, trivia и ошибки восстановления. В обоих вариантах типизированный IR
может хранить разрешённые выражения и исходные spans. Проверка диалекта дополнит
проверку типов: JS может быть корректен по TypeScript и не иметь переноса в Kotlin.
Граница платформенных вызовов может быть задана закрытым импортируемым контрактом.
Альтернатива с целевыми вставками по образцу Mitosis стоит проверки только для
конкретных неподдерживаемых операций. Открытый произвольный код усложнит проверку.

**B. Элементы и CSS.** Вариант одного `Layout` для всего поддерживаемого flex
даёт единый порядок разрешения basis/grow/shrink, gap, выравнивания и округления.
Вариант с доказуемым снижением в `Row`/`Column`/`Box` для простых случаев
уменьшает работу адаптера. Сложные случаи остаются в flex-`Layout`. Стоит сравнить
с небольшим штатным flex-движком только если нужен более широкий набор правил:
Redwood показывает цену связки отдельного движка с измерением детей у хоста.
Для обоих вариантов нужен каталог свойств с допустимыми единицами и fallback-правилами.
Примеры для проверки — процент от конечной и бесконечной оси, absolute/inset и порядок
отрисовки, RTL, baseline, CSS px против dp и sp, перенос текста, min/max, округление.
Размер окна и ручной TV-режим могут быть входами общего layout, как в NTV,
с независимым состоянием клавиатуры, указателя и касания.

**C. Фокус и ввод.** Один вариант — общий граф зон и стабильных ID лишь для границ,
а внутри группы использовать native 2D поиск Compose и геометрический fallback DOM.
Он дешевле и сохраняет платформенные affordances. Другой вариант — общий чистый
резолвер направления по прямоугольникам и явным переходам на каждой клавише.
Он повышает воспроизводимость последовательности, но должен учитывать виртуально
отсутствующие элементы, скролл и размеры viewport. В обоих случаях реальный фокус
подтверждается платформой, а restore после Back или перестройки ждёт появления
цели по ID и имеет fallback. `:focus` описывает факт фокуса. Политика
`:focus-visible` может выбирать способ показа по модальности. `:hover` и
`:active` должны учитывать отмену press, уход указателя и смену способа ввода.
Кандидаты для порядка конфликтов состояний — таблица приоритетов в общем слое
или скомпилированные правила CSS с явно заданной специфичностью Compose-эквивалента.
Исходные сценарии для сравнения — rail ↔ ряд, возврат в соседнюю строку,
догрузка, модальное окно, удержание стрелки, OK, IME и переключение D-pad ↔ pointer.
Токены K2/C1/A3 ограничивают вид отрисовки в обоих вариантах.

**D. Реактивность.** Версию Solid в исходном контракте следует определить вместе
с семантикой чтения после записи. При профиле 1.x один tracked callback
проще писать, но сложнее статически отделить I/O и зависимости. При профиле
2.x пары compute/apply дают явную границу для `snapshotFlow`/`LaunchedEffect`.
Стоимость — зависимость от версии веб-рантайма, различия пакетирования, очистки,
первого запуска и порядка наблюдения. В обоих профилях полезно начать с чистых
memo и событий в ядро. Async внутри вычислений можно ограничить на frontend
или описать небольшой набор операций с проверяемой отменой. Для паритета нужны
фикстуры «две записи одной пачкой», равное значение, условная зависимость,
очистка перед повтором и уход из композиции во время действия.

**E. Списки.** Для малых наборов хватает `For` и стабильной идентичности,
для длинных рядов нужен явный виртуальный контейнер. Вариант с фиксированным шагом DOM
прост и предсказуем, если геометрия карточки известна до загрузки. При переменном размере
нужны измеренные offsets или ограниченный набор заранее известных размеров с коррекцией
после измерения. Compose-сторона остаётся на lazy DSL. Сравнивать по размеру
активного окна и памяти, холодному открытию, хвостам прокрутки, удержанию фокуса
при вставке выше и изменении геометрии. Ключ идентичности, тип переиспользования
и индекс нужны для разных операций. Отложенный restore должен активировать цель даже
при отсутствии смонтированной карточки в момент команды.

**F. Карты и диагностика.** Для DOM стоит сравнить прямую карту TSX → выданный TSX/JS
с поэтапной композицией через Solid и bundler. Для Kotlin — диапазоны генерируемого
кода рядом с файлом плюс преобразование диагностик Gradle, с отдельным экспериментом
для отладки. В обоих случаях исходный span остаётся в IR, синтезированные части
получают осмысленное происхождение только при однозначной связи, пути относительны.
Нужны кейсы Cyrillic/emoji, CRLF, алиасы из другого файла, карта после форматирования
и запуск из второго каталога. Сообщение об ограничении диалекта возвращает
диапазон исходного TSX. Качество диагностики проверяется по span, коду и смыслу,
с сохранением оригинального источника сообщения.

**G. Проверки.** Сравнить компактные goldens IR, Kotlin, web и maps руками
с исполняемыми сценариями, где assertions относятся к наблюдаемому поведению.
Goldens ловят изменение выдачи, сценарии — лишний запуск эффекта, потерю ключа,
расхождение фокуса и отмены. Визуальные проверки с ручным Compose по согласованному
допуску и профили времени/памяти дополняют их. Отдельно проверяются все состояния
для телефона, планшета/раскладушки и ТВ. Результаты эмулятора и реальные ТВ-замеры
имеют разные носители. В бюджетах стоит держать отдельные cold READY, PSS,
focus p50/p95 и scroll frame p95, с одинаковым fixture и способом измерения.

## Не проверено

- Сборка нового frontend на полном графе экранов. Checker-запросы с project references,
  virtual FS, сложными generic/union, изменением проекта между снимками, пакетным
  исполнением и устойчивым временем холодного/повторного запуска.
- Полный браузерный pipeline Solid 2, семантика очередей относительно сгенерированного
  Compose, работа на минимальных версиях Tizen/webOS, поддержка CSS и клавиш пультов.
- Реализация и измерение flex с текстом, составными ограничениями и нестандартным
  позиционированием, восстановление при изменении размеров окна и исчезновении ключа.
- Сквозное изменение пути в Gradle/Vite, проверка отдельных сегментов карт после
  форматирования, объединение карт и отладчик Kotlin.
- Фазовые причины задержки и PSS у nsh. Запуск внешних suites, собственные
  прогоны эмулятора или физического ТВ для этой работы не выполнялись.

## Открытые вопросы

См. [Q1–Q6 исходного исследования](tsx-ui-compiler-2026-12.md#открытые-вопросы).
