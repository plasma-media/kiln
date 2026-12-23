# Компиляция интерфейса

> **Цель:** описать вход TSX, сгенерированные интерфейсы Compose и DOM и способ их проверки.
> **Статус:** действует
> **Обновлено:** 2026-12-24 · **Решения:** 2026-12-19, 2026-12-20, 2026-12-21, 2026-12-23
> **Связанные:** [архитектура](../architecture.md), [сборка](build.md), [линтеры](lint.md), [CSS](css.md), [логика](logic.md)

Элементы экрана — теги HTML в нижнем регистре, они не импортируются.
`VirtualList`, `FocusGroup`, управляющие компоненты и реактивные функции — из
`@plasma-media/kiln`. Приложению достаточно `tsconfig.json` из одной строки:

```json
{ "extends": "@plasma-media/kiln/tsconfig", "include": ["src"] }
```

В нём `jsxImportSource: "@plasma-media/kiln"`: типы JSX берутся из
`@plasma-media/kiln/jsx-runtime` (только типы), глобальные `JSX` от Solid или
React рядом не мешают, и редактор подчёркивает незнакомый тег или атрибут до
сборки. Тип слота — `import("@plasma-media/kiln").Element`. Без своего списка
`types` глобальные `VirtualList`, `FocusGroup`, `Loading`, `Errored` даёт
`@plasma-media/kiln/prelude`.
Пакет поставляет декларации. Компилятор заменяет импорт на соответствующие
привязки Solid 2.0, DOM и Compose. [Фикстура](../../fixtures/basic/src/screens/Controls.tsx).

| Выражение TSX | Compose | DOM |
| --- | --- | --- |
| `div`, `section`, `nav`, `header`, `main` | `KilnFlex` или `Row`/`Column`/`Box` | тот же тег |
| `span`, `p`, `h1`…`h6` | `BasicText`; у `h*` семантика заголовка | тот же тег |
| `img` | Адаптер `LocalKilnImage` принимает строковый источник и возвращает `Painter` | `img` |
| `button`, `input` | Clickable, семантика, `BasicTextField` | `button`, `input` |
| `div` с `overflow-x` или `overflow-y: auto` | Foundation Scroll | CSS overflow |
| `dialog` | Абсолютный слой с модальной изоляцией | `<dialog open aria-modal="true">` без стилей браузера |
| `FocusGroup` | Хост фокуса | группа |
| `VirtualList` | `LazyRow`/`LazyColumn` `items(key, contentType)`, настраиваемый prefetch, якорь и удержание фокуса | Виртуальное окно (`VirtualListEngine`: O(1) fixed / O(log N) measured, кеш `key + layout signature`, spacers) |
| `createSignal`, `flush` | Snapshot state, очередь updater-функций и синхронный планировщик эффектов Kiln | Solid 2 |
| `createMemo`, `untrack` | `derivedStateOf` с транзитивным сбором зависимостей, чтение без наблюдения | Solid 2 |
| `createEffect`, `onCleanup` | Планировщик Kiln поверх snapshot state, LIFO-очистка владельца и эффекта, `onCleanup` внутри `apply` игнорируется | Solid 2 |
| `setTimeout`, `setInterval`, `clearTimeout`, `clearInterval` | `rememberKilnTimers`: очистка при размонтировании, ошибка колбэка в ближайший `Errored` | `createKilnTimers` + `onCleanup(clearAll)` |
| `Show`, `Switch`/`Match`, `For` | Области композиции; ключ по значению/selector, `:leaving`-присутствие; статический и рантайм `K201` | Управляющие компоненты Solid 2 |
| `Loading`, `Errored` | Удержание прежнего содержимого (`keepPrevious`), граница ошибки с `reset` и очисткой по владельцу | Границы Solid 2 (`Loading`/`Errored`) |
| `createContext`, `useContext`, `<Ctx value={…}>` | `staticCompositionLocalOf` на контекст; `value` читается один раз, при появлении провайдера | Контекст Solid 2: сам контекст — провайдер |
| `useQueryClient` | `LocalKilnQueryClient` хоста, иначе общий клиент приложения | Общий клиент `getKilnQueryClient()` |
| `useQuery`, `useInfiniteQuery`, `useTranslation`, роутер | `rememberQuery`/`rememberInfiniteQuery`, сгенерированный `useTranslation(Key_*)`, `LocalKilnRouter` (`useNavigate`, `useBackHandler`, `useRouteContext`) | `@tanstack/solid-query` observers, `translations.mjs`, `createRouter` |

## Элементы

Атрибуты всех тегов: `id`, `class`, `aria-label`, `ref`, `children`, `onFocus`,
`onBlur`. Сверх них: у `img` — `src`, `alt`, `onLoad`, `onError`; у `button` —
`disabled`, `onClick`; у `input` — `value`, `placeholder`, `disabled`,
`onInput` (получает строку), `onSubmit`. Подпись без видимого текста —
`aria-label`, видимый текст кнопки — её содержимое. Незнакомый тег или
атрибут — `K126` с подсказкой.

| Было | Стало |
| --- | --- |
| `Box` | `div`, `section`, `nav`, `header`, `main` |
| `Text`, `Text heading={n}` | `span`, `p`; `h1`…`h6` |
| `Image`, `Button`, `Input` | `img`, `button`, `input` |
| `Scroll` | `div` с `overflow-x: auto` или `overflow-y: auto` |
| `Overlay modal`, `Overlay` | `dialog`; `div` с `position: absolute` |
| `title` как подпись | `aria-label` |

Псевдонимов нет: импорт старого имени из `@plasma-media/kiln` — `KFR0006` с
заменой. Свой компонент с таким именем объявлять можно.

### Блок

`div` (и `section`, `nav`, `header`, `main`, `dialog`) без `display` — блок, как в
браузере: дети столбиком во всю ширину. Строка — `display: flex`. Kiln строит
блок колонкой и отклоняет (`KCSS0027`) всё, где браузер расставил бы иначе:

- свойства flex-контейнера на блоке и flex-элемента на его детях;
- строчный поток: строчные дети (`span`, `img`, `input`, `inline-*`), которые
  могут оказаться соседями, одиночный `img` или `input`, `span` с размерами, отступами,
  фоном, рамкой или кеглем, текст рядом со строчным элементом. Одиночный `span`
  с одним цветом и начертанием допустим;
- схлопывание `margin`: вертикальные отступы соседей и отступ первого или
  последнего ребёнка, выходящий из родителя;
- `margin: auto` без `width` и вертикальный `margin: auto`;
- `button`, `img` или `input` без `width`, когда блок-родитель зависит от
  условия или элемент — корень компонента.

Соседство и крайние дети считаются по всем случаям: две ветки `{a ? … : …}`,
`Show` с `fallback` и `Match` одновременно не видны, `For` соседствует со
своими копиями, скрытый или `absolute` вариант пропускается. Отступ держат
только `padding`, `border`, `overflow: hidden` или `position: absolute`,
которые есть у родителя в каждом его варианте.

Содержимое слота (`{props.children}`) проверяется на месте слота — по детям
каждого вызова, через любое число компонентов; ошибка указывает на вызов. В
Compose дети слота получают свойства flex-элемента (`flex-grow` и прочие) от
элемента вокруг `{props.children}`; такой элемент всегда `KilnFlex`. Разметку
компонент принимает только через `children`.

### Текст

`p`, `h1`…`h6` и `span` на Android — одна строка текста: элемент, `Show`, `For`
или `{props.children}` внутри них — `KCSS0027`. Части рядом кладут в `div` с
`display: flex`; стили внутри строки пока не поддерживаются. Пробел между
выражениями (`{a} {b}`) — часть текста, по правилам JSX: пробельный текст с
переводом строки отбрасывается. Два соседних выражения-текста прямо в `div`
(и в `button` с элементами) браузер склеил бы в одну строку, поэтому это
`KCSS0027`: заверните их в один `span`.

Отступы и кегль браузера у `p` и `h1`…`h6` обнуляются на обеих целях: это часть
сброса стилей, размер и отступы задаёт CSS экрана.

### Кнопка

`button` — flex-контейнер по обе стороны: дети в строку, растянуты по высоте,
прижаты к началу, текст слева; центрирование задают `justify-content` и
`align-items`. Длинный текст переносится, как любой другой; одна строка —
`white-space: nowrap`. В блоке кнопка без `width` шириной по содержимому, как в
Chromium.

### Прокрутка

`overflow-x: auto` или `overflow-y: auto` на `div`-подобном элементе делает его
прокручиваемым; `scroll-snap-*`, `scroll-padding` и `scroll-behavior` действуют
на нём. Ось одна и не зависит от условия: значение одинаково во всех
достижимых вариантах, где элемент виден. Две оси, объявление только в `@media`
или в условном классе, `overflow` вместе с `overflow-x`/`-y` и прокрутка на
другом теге — `KCSS0026`.

Отличие от браузера: там `overflow-x: auto` делает `auto` и вторую ось, Kiln на
обеих целях оставляет вторую ось `hidden`.

### Диалог

`dialog` виден, пока смонтирован: видимость задаёт `Show`, `showModal()` нет.
Фокус остаётся внутри, «Назад» и возврат фокуса — как у прежнего
`Overlay modal`.

Компонент принимает один именованный параметр props. Слоты передаются через
`children`. Compose передаёт поля через функции чтения, поэтому дочерний
компонент читает актуальное значение. `omit` принимает строковые ключи,
`merge` принимает литерал значений по умолчанию. Спред поддерживается на
вызовах компонентов для статически вычисленных проекций. Для `For` selector
получает сам элемент, а слот получает функции чтения элемента и индекса.
При `keyed={false}` индекс слота является числом. Повтор статического ключа
даёт `K201`. Повтор ключа в данных даёт диагностику рантайма и выводит fallback.

Для отмены при размонтировании используйте `onClick={async (signal: AbortSignal)
=> { … }}` и передавайте `signal` функциям логики. На Android обработчик
выполняется в coroutine scope владельца. В DOM владелец отменяет активные
`AbortController` при очистке. [Сценарий](../../fixtures/basic/src/screens/Trace.tsx).

Таймеры (`setTimeout`/`setInterval`/`clearTimeout`/`clearInterval`) в компоненте
принадлежат его экземпляру: при размонтировании все таймеры компонента
отменяются, перезапуск эффекта таймер не отменяет (отменяет возвращённый
`cleanup` из `apply`). `ms` нормализуется (NaN/отрицательное → 0, дробное
усекается), колбэк никогда не синхронный даже при `0`, `clearTimeout`/
`clearInterval` взаимозаменяемы и терпимы к неизвестным, повторным и `null` id.
Исключение в колбэке уходит в ближайший `Errored` (как у асинхронного `onClick`),
остальные таймеры продолжают работать. [`KLOG0022`](logic.md) запрещает
асинхронные вызовы и `await` в `onFocus`/`onBlur`/`onLoad`/`onError` и в
`apply`/`compute` `createEffect`; для асинхронной работы используйте
асинхронный `onClick` или `setTimeout`.

Привязка фокуса принимает ID контролов из графа экрана. На Android хост
передаётся через `LocalKilnUiFocus`. В DOM оболочка создаёт `createDomFocus`
и регистрирует живые элементы, активация через контроллер доставляется
событием `kiln-activate`. [DOM-фикстура](../../fixtures/web-app/src/ui.tsx).

## Установка выполняется один раз

Как в Solid: тело компонента, слота и своего хука выполняется один раз на
экземпляр. На Android это тело запускается на каждой пересборке, поэтому
компилятор запоминает (`remember`, без подписки на прочитанное) операторы,
объявления, читающие `props`, сигнал или вызывающие функцию, изменяемые
коллекции, аргументы хуков (в том числе `queryKey` литерала `useQuery`),
результат хука, корневой тернарник и корневое значение компонента. `let` живёт
в ссылке, и присваивания из обработчиков переживают пересборку. Живыми остаются
выражения внутри разметки и функции (`const label = () => props.id`) — в них и
держат то, что должно меняться. Функции и постоянные не запоминаются.

Цикл или `switch` с `return` в установке своего хука — `KLOG0026`.

## Контекст

`createContext<T>()` и `createContext<T>(default)` объявляются на верхнем уровне
модуля, провайдер — сам контекст, `useContext(ctx)` читает ближайший. Значение —
любое переносимое: сигнал, объект или кортеж с сигналами и функциями, строка.
Как в Solid 2, смена выражения `value` у живого провайдера не видна читателям:
реактивность несут сигналы внутри значения. Провайдер действует на `dialog`,
`VirtualList`, `Show` (и уходящее содержимое), `For`; провайдер хоста вокруг
страниц маршрутов переживает переходы.

Без провайдера и без значения по умолчанию — `ContextNotFoundError`, его ловит
`Errored`. Compose не может перехватить исключение композиции, поэтому
компонент спрашивает о нужных ему и его хукам контекстах до установки и при
отсутствии провайдера передаёт ошибку границе и ничего не рисует. Отсюда
запреты `KLOG0026` для контекста без значения по умолчанию: чтение в условии и
в слоте, контекст, переданный не по имени ([хуки](logic.md#свои-хуки-и-состояние-модуля)).

## Ограничения среза

- `flush` в Compose синхронно применяет записи сигналов, memo и `createEffect`
  (`compute`/`apply` и их LIFO `onCleanup`) через планировщик Kiln поверх
  чтений snapshot state. Монтирование и очистка веток `Show`/`Switch`/`For`
  происходят в ближайшем commit композиции (решение 2026-12-22).
- Умолчание в `merge()` для пропа, тип которого допускает `null`, отклоняется
  на этапе компиляции с `KLOG0019` и подсказкой использовать `??` (решение
  2026-12-22). Для опциональных полей без `null` поведение `merge()` на обеих
  целях совпадает.
- Compose переносит в рантаймы layout, текст, полный paint (градиенты,
  `box-shadow` внешний и inset, `transform`/`transform-origin`, `filter`,
  `clip-path`), transitions, `@keyframes`, `@starting-style`, `:leaving` и
  модальную изоляцию `dialog`. Геометрия сгенерированных экранов сверена с
  Chromium по набору CSS-фикстур (±4 dp), визуальные эталоны Compose
  проверяются через Roborazzi (`1.82.0`, Apache-2.0) в Robolectric NATIVE.
- Для прокручиваемых элементов и `VirtualList` задавайте размеры viewport через CSS. Политика
  маршрута и граф целей принадлежат оболочке приложения.

## Воспроизведение

Kotlin sidecar хранит вложенные диапазоны строк и колонок и исходные позиции
UTF-16; поиск выбирает самый узкий содержащий диапазон (включая многострочные
лямбды). Если ошибка попала в известный диапазон, Gradle выводит `K401` с
координатами TSX и сгенерированного Kotlin. DOM сохраняет Source Map v3 с
относительными путями без дублирования сегментов в production-бандле Vite.

```sh
node --test cli/test/ui.test.ts targets/web/runtime/test/virtual-list.test.ts
./gradlew -p targets/compose/runtime/ui testDebugUnitTest --no-daemon --tests '*UiTraceTest' --tests '*Kiln08bParityTest' --tests '*RoborazziVisualGoldenTest'
PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir conformance ui
PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir conformance scenario
```

Журналы обеих целей сверяются с одним [эталоном](../../conformance/ui-trace.json).
Геометрическая проверка использует размер раскрытого постера из существующего
[эталона Chromium](../../conformance/chromium.golden.json).

## Открытые вопросы

Нет.
