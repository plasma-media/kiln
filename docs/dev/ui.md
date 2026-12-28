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

Теги, атрибуты и таблица старых имён: [справочник элементов](../guide/reference/elements.md) (строится из каталога компилятора).

### Блок

Правила блока и `KCSS0027`: [раскладка](../guide/reference/layout.md).

### Текст

Что можно внутри `p`, `h*`, `span`: [элементы](../guide/reference/elements.md#differences-from-html).

### Кнопка

[Элементы](../guide/reference/elements.md#differences-from-html).

### Прокрутка

Правила и `KCSS0026`: [раскладка](../guide/reference/layout.md#scrolling).

### Диалог

[Элементы](../guide/reference/elements.md#differences-from-html). Внутри компилятора `dialog` — прежний `Overlay modal`.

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
передаётся через `LocalKilnUiFocus`. В DOM сгенерированный экран ведёт
фокус сам ([фокус](focus.md#сгенерированный-экран)); оболочка со своим
`createDomFocus` получает активацию событием `kiln-activate`. [DOM-фикстура](../../fixtures/web-app/src/ui.tsx).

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

По той же причине разметка, читающая memo с ошибкой, держит последнее удачное
значение, а пока его не было, не составляется: генератор (`memo-checks.ts`)
ставит `kilnUiMemosReady` на компонент или ветку, всегда читающие memo этого
компонента, а где memo читается по условию — пробно вычисляет выражение
(`kilnUiProbe`) на элементе, пока у memo не было значения
([расхождения](compose-differences.md#memo-с-ошибкой-в-разметке-kiln-70-2026-12-28)).

## Ограничения среза

- `flush` в Compose синхронно применяет записи сигналов, memo и `createEffect`
  (`compute`/`apply` и их LIFO `onCleanup`) через планировщик Kiln поверх
  чтений snapshot state. Порядок эффектов одной смены — как в Solid 2 (KILN-69):
  все `compute`, затем `onCleanup` прежних, затем очистка и `apply` по очереди;
  [что остаётся](compose-differences.md#порядок-эффектов-что-остаётся-kiln-69-2026-12-28). Монтирование и очистка веток `Show`/`Switch`/`For`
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
