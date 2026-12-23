# Сдача KILN-26, часть А: теги веба вместо примитивов

Часть Б (oxlint, oxfmt, Stylelint) — отдельными коммитами после этого отчёта.

## Приёмка

| Пункт | Свидетельство |
| --- | --- |
| Теги вместо старых имён, без псевдонимов | Каталог тегов и атрибутов — `core/ir/index.ts:7-31`. Незнакомый тег и атрибут — `K126` с подсказкой (`core/parse/ui.ts:270-300`), импорт старого имени — `KFR0006` с заменой (`core/parse/index.ts:790-803`). Свой компонент `Box` разрешён. Тесты `cli/test/tags.test.ts` |
| Типы JSX без глобального `JSX` | `core/api/jsx-runtime.d.ts` (только типы), `@plasma-media/kiln/jsx-runtime`, `jsxImportSource`. `tsrs` 7.1.0 это поддерживает: незнакомый тег — `TS2339`, незнакомый атрибут — `TS2322`, конфликтующий глобальный `JSX` не мешает (тест `types: …` в `tags.test.ts`) |
| Готовый `tsconfig` | `cli/tsconfig.app.json`, экспорт `@plasma-media/kiln/tsconfig`; тот же тест собирает проект из одного `extends` с CSS-модулем |
| Плагин Vite | Не менялся |
| Блок без `display` | `core/parse/elements.ts:126-240` (`KCSS0027`), колонка в Compose — `targets/compose/emit/styles/styles.ts`, ширина по содержимому у `button`/`img`/`input` — `emit/styles/variants.ts:281` |
| `p`, `h1`…`h6` | Отступы и кегль браузера обнулены (`targets/web/emit/ui.ts:236`), правило записано в `docs/dev/ui.md`, «Блок» |
| `button` | Решение: flex-контейнер, дети в строку, растянуты, прижаты к началу; в блоке ширина по содержимому. Chromium: кнопка с `display: flex` в блоке шириной 300 px имеет 16.9 px. `docs/dev/ui.md`, «Кнопка» |
| Прокрутка | `core/parse/elements.ts:72-100`, `KCSS0026`: две оси, условие, `@media`, `overflow` вместе с осью, не `div`. `scroll-snap-*`, `scroll-padding`, `scroll-behavior` на таком `div` (`cli/test/scroll-snap.test.ts`, `conformance/scroll.mjs`) |
| `dialog` | Внутри компилятора — прежний `Overlay modal`; `showModal()` нет. Chromium: `<dialog open>` и `div` с `position: absolute` дают одинаковые пиксели и прямоугольники (без фона и с фоном), стили браузера сняты |
| `onInput` | Без изменений, строка |
| Веб без обёрток | Теги печатаются как есть с `data-kiln-ui`; компонентами остались `button`, `input` и прокручиваемый элемент (`targets/web/emit/ui.ts:89-130`) |
| Экраны переписаны скриптом | `tools/migrate-tags.mjs` выполнен и удалён |

## Дефекты, найденные по пути

- **Фрагмент внутри элемента ломал веб-сборку.** Solid 2 не принимает `<div><>…</></div>`: раньше родителем был компонент. Эмиттер разворачивает фрагменты, стоящие между тегами (`targets/web/emit/ui.ts:119`); отсечение чужой платформы больше не добавляет `<>…</>` в позиции ребёнка (`core/target/platform.ts:366`).
- **Сообщения об элементах внутри прокрутки** называли внутренний вид (`<Box>`), теперь тег.

## Что изменилось в поведении и ожиданиях тестов

- Подпись кнопки из `title` стала её содержимым: в Compose пропал дубль `contentDescription`, `title =` у `kilnButton` не печатается, значение читается в `BasicText` напрямую. Проверки, читавшие `title`/`contentDescription` (`behaviour.mjs`, `CompiledVariantsStateTest`), переведены на `textContent` и `aria-label`.
- `aria-label` на кнопке без содержимого не рисует текст: видимый текст — только дети.
- Тестовые CSS и генераторы `conformance` полагались на то, что `Box` — flex-строка: им добавлен `display: flex` (в генераторах — класс `.kbox` первым в листе, тот же сброс, что в Chromium-эталоне). Прокручиваемым элементам добавлен `overflow-x`/`-y: auto`.
- `variants.golden.json` только дополнен (два новых кейса `css-overflow-x-auto`, `css-overflow-y-auto`), прежние значения не менялись.
- Каталог CSS: `overflow-x`, `overflow-y` (значение `auto`), фикстура `spec/css/fixtures/overflow-axis.*`, строки в `docs/research/css-catalog-2026-12.md` (их требует `check-spec.py`).

## Вид до и после

- Снимок вывода против `base26.json`: 447 записей, ошибок сборки 0, отличаются 179. Kotlin изменился только там, где была `title`-кнопка (прототипы `kiln-home`, `kiln-plasma`, `fixtures/basic`); остальное — карты исходников, IR, CSS IR, номера строк в предупреждениях и веб-вывод (прямые теги, новый `ui-defaults.css`).
- Chromium, 10 экранов до и после (снято после переписывания экранов, до правок отсечения платформ и фрагментов): все PNG побайтно равны. Геометрия DOM отличается в одном месте — `Controls` из `fixtures/basic`: `span` в прокрутке стали flex-элементами (высота 17 → 22 px, не видно). Прежняя прокрутка в вебе не была flex-контейнером, а в Compose была.

## Мутации

Каждая ловится (`tags`, `scroll-snap`, `compose-overflow`, `ui`):

| Мутация | Падает |
| --- | --- |
| Свойства flex на блоке не проверяются | `a block container: …` |
| Строчные дети не проверяются | `a block container: …` |
| Схлопывание `margin` не проверяется | `a block container: …` |
| Две оси принимаются | `overflow: auto along one axis …` |
| Прокрутка по условию принимается | `overflow: auto along one axis …` |
| Ось перепутана (обе цели) | `UI golden …`, `compose-overflow` |
| Compose: блок — строка | `a button without width …` |
| Compose: кнопка в блоке растянута | `a button without width …` |
| DOM: `dialog` без `open` | `the web target prints the tags …` |
| DOM: фрагмент не разворачивается | `a fragment written between the tags …`, `UI golden …` |

## Прогоны

`K=$PWD bash .orchestration/checks.sh` на финальном состоянии:

```
install exit=0 0s
typecheck exit=0 1s
plasma exit=0 40s
rt-logic exit=0 53s
nodetest exit=0 55s
h-golden exit=0 4s
h-variants exit=0 77s
rt-compose exit=0 83s
h-focus exit=0 1s
h-contracts exit=0 3s
gplugin exit=0 4s
androidapp exit=0 29s
kilnhome exit=0 9s
testdiff exit=0 30s
h-ui exit=0 130s
h-scenario exit=0 3s
webapp exit=0 1s
why-ts exit=0 0s
why-lcss exit=0 0s
spec exit=0 0s
privacy exit=0 0s
ALLDONE
```

Первый полный прогон дал два падения: `rt-compose` (`hooks-project`: у `position: absolute` не было родителя с `position: relative`) и `h-ui` (проверка читала `title` кнопки; `plasma-row` один раз показал «not monotonic» и дважды прошёл отдельно — похоже на флак под нагрузкой, причина не установлена). Первые два исправлены.

`pnpm test`: 312/312 после переезда тестов; новые тесты — `cli/test/tags.test.ts`.

Версии: Node 26.15.0, pnpm 12.5.1, `tsrs` 7.1.0, `@solidjs/compiler` 2.0.5. Изменено 135 файлов, новые — `git show --stat`.

## Не проверено

- Физические ТВ и эмулятор не трогались; Compose проверен Robolectric.
- Редактор (VS Code, JetBrains) руками не открывался: проверен тот же чекер из командной строки.
- Фокус внутри `dialog`, «Назад» и возврат фокуса отдельно не перепроверялись: код тот же, что у `Overlay modal`, покрыт прежними тестами. В вебе у `Overlay modal` и раньше не было своей ловушки фокуса.
- Ширина кнопки в блоке сверена с Chromium отдельным замером, а пары Chromium/Robolectric для блочной раскладки в `variants.cases.mjs` нет.

## Риски и вопросы

- Правило про `button`/`img`/`input` без `width` строгое: кнопка корнем компонента в блоке — ошибка, нужен `display: flex` у родителя.
- Русский текст `KCSS0026`/`KCSS0027` содержит английскую причину.
- Библиотеке вне папки приложения (`fixtures/external/lib`) при сборке прямо из репозитория не видны ни `@plasma-media/kiln`, ни `jsx-runtime`: пакет должен резолвиться из её папки, как и раньше.

# Часть Б: проверка в редакторе

## Приёмка

| Пункт | Свидетельство |
| --- | --- |
| Б1, `oxlint` | `cli/lint/oxlint.mjs`: только встроенные правила (`react/forbid-elements`, `react/forbid-dom-props`, `react/no-unknown-property`, `no-restricted-imports`, `no-restricted-globals`). Теги, атрибуты по тегам, старые имена и пакеты — из `core/ir/index.ts`; из глобальных имён хоста вычитается каталог JS-встроенных. Правила React про время выполнения выключены |
| Б1, `oxfmt` | `cli/lint/oxfmt.mjs`; репозиторий не переформатирован |
| Б2 | `cli/lint/stylelint.mjs`: свойства, слова значений, единицы, селекторы, at-правила и `@media` из каталога CSS, диалекта и `cssSupport` целей; `kilnStylelint({ targets })`. Сообщения несут `KCSS…` |
| Б3 | `conformance/targets/lint.test.ts`, 9 тестов: экраны `bench`, `fixtures`, `conformance` без ошибок обоих линтеров; каждый тег, каждый атрибут на каждом теге, старые имена, глобальные имена, каждое значение каталога CSS, запрещённые конструкции CSS. Обратные расхождения закреплены списком и описаны в `docs/dev/lint.md` |
| Б4 | Экспорты `@plasma-media/kiln/oxlint`, `/oxfmt`, `/stylelint` с типами, инструменты — необязательные `peerDependencies`; подключение, редакторы и лицензии — `docs/dev/lint.md` |

Списки двух миров (элементы HTML/SVG и глобальные имена браузера и Node) записаны в
`oxlint.mjs` руками: из них вычитаются каталоги, в самом компиляторе такого перечня нет.

Тест смотрит `.tsx` и `*.module.css` (без отрицательных фикстур и `web-app`); `.ts`
логики прогнаны разово, замечаний наших правил нет. Остаются предупреждения самого
`oxlint` о неиспользуемых и неприсвоенных переменных.

## Мутации

| Мутация | Падает в `lint.test.ts` |
| --- | --- |
| `oxlint` не запрещает атрибуты чужого тега | `attributes: …` |
| `oxlint` не запрещает теги | `tags: …` |
| `oxlint` запрещает встроенный `Date` | `globals: …` |
| Stylelint теряет свойство каталога | `CSS: every value …`, `CSS: what the settings forbid …` |
| Stylelint пропускает комбинаторы | `CSS: what the settings forbid …` |

## Прогоны

```
install exit=0 1s
typecheck exit=0 0s
plasma exit=0 40s
rt-logic exit=0 54s
nodetest exit=0 57s
h-golden exit=0 5s
rt-compose exit=0 83s
h-variants exit=0 77s
h-focus exit=0 1s
gplugin exit=0 4s
h-contracts exit=0 2s
androidapp exit=0 29s
kilnhome exit=0 9s
testdiff exit=0 30s
h-ui exit=0 131s
h-scenario exit=0 3s
webapp exit=0 0s
why-ts exit=0 0s
why-lcss exit=0 0s
spec exit=0 0s
privacy exit=0 1s
ALLDONE
```

Полный прогон выше снят до добавления теста по всем экранам; после него `pnpm test` — 321/321. Команды из `docs/dev/lint.md` выполнены в пробной папке приложения:
все три инструмента читают настройки из пакета и находят подложенные нарушения.

## Лицензии и версии

`oxlint` 1.99.0, `oxfmt` 0.84.0, `stylelint` 18.2.0 — MIT. Транзитивные зависимости
пакета `cli` на момент установки: MIT, MIT-0, ISC, BSD-3-Clause, 0BSD, PSF-2.0
(`argparse`), CC0-1.0 (`mdn-data`); все только для разработки.

## Не проверено и риски

- VS Code и JetBrains руками не открывались.
- `oxfmt` форматирует и CSS; на существующих экранах формат не выравнивался, поэтому
  `--check` по ним покажет различия.
- Подсказки у отклонённых свойств берутся из каталога и написаны по-русски внутри
  английского сообщения.

# Раунд 2: замечания приёмки

## Что сделано

| № | Было | Стало |
| --- | --- | --- |
| 1 | Правила блока не видели детей вызова | Дети подставляются на место `{props.children}` через любое число компонентов; ошибка — на вызове. `children={…}` у компонента в Compose молча терялся: теперь равен детям между тегами |
| 2 | Элемент внутри `p`, `h1`…`h6`, `span` терялся на Android | `KCSS0027`: элемент, поток управления и `{props.children}` в текстовом теге |
| 3 | `{a} {b}` → «AB» | Пробел сохраняется по правилам JSX в текстовых тегах и `button` |
| 4 | Текст кнопки в одну строку | Переносится; одна строка — при `white-space: nowrap` |
| 5 | Отступ держался, если держит хоть один вариант | Только если держат все |
| 6 | Голый текст в колонке не выравнивался | В растягивающей колонке получает ширину, когда в файле есть `text-align` |
| 7, 8 | Ложные `KCSS0027` у веток и одиночного строчного элемента | Соседство считается по всем случаям: ветки, `Show`, `Switch`, `For`, скрытые варианты |
| 9 | Вторая ось прокрутки `hidden` | Оставлено, записано в `docs/dev/ui.md` и `compose-differences.md` |

Найдено по пути и исправлено тем же изменением:

- Дети слота в Compose строились без сведений о родителе: `flex-grow` терялся (ширина 0),
  кнопка без `width` в блоке растягивалась на всю ширину. Дефект старый. Теперь дети
  получают родителя — элемент вокруг `{props.children}`, а он всегда `KilnFlex`.
- Два соседних выражения-текста в `div` с `display: flex` (и в кнопке с элементами)
  браузер склеивает в одну строку, Kiln рисовал двумя: теперь `KCSS0027`.
- Схлопывание `margin` считало соседями только записанных подряд: ветки тернарника давали
  ложную ошибку, а ребёнок после скрытого по условию не проверялся как первый.

## Изменения вывода и ожиданий

- Сгенерированный Compose существующих экранов: изменились только подписи кнопок —
  вместо `softWrap = false, maxLines = 1` теперь `kilnWholeWords()`. Подпись, которая не
  помещается, переносится, как в браузере. Вывод DOM не изменился. Сравнивались все
  `kiln.config.json` репозитория до и после.
- Эталоны `cli/test/golden/ui/Screen_{Controls,Home,Trace}.kt`: то же изменение подписей.
  `docs/dev/css-answers.md`: четыре строки ссылаются на новые пробы вместо прежних.
- Тест `diagnoses a statically known in-flow child in an isolated block`: `span` с элементом
  внутри стал ошибкой пункта 2, поэтому проверка `KCSS0002` перенесена на `button`.

## Проверки

- Chromium ↔ Compose (`conformance/variants.cases.mjs`): пробы приёмки `block-*`, `long-*`,
  новые `long-button-*`, `text-align-bare-*`, `text-spaces`, `slot-block`, `slot-flex`;
  эталон только дополнен. В генераторе — `wrap` (дети через слот) и `spaced`.
- `cli/test/tags.test.ts`: по тесту на пункт, обе цели.
- Мутации: без подстановки слота, с ветками как соседями, с `some` вместо `every`, без
  проверки текстовых тегов и соседних текстов падают тесты `tags.test.ts`; без ширины
  голого текста, без пробелов, без родителя у слота — сверка с Chromium.

## Ограничения

- Родитель детей слота берётся из первого видимого варианта элемента вокруг слота и из
  первого такого элемента: если компонент меняет там направление по условию или ставит
  слот в два разных контейнера, `flex-basis` и `align-self` детей могут разойтись.
- Две ветки по одному условию, записанные двумя выражениями (`{on ? <span/> : null}{on ?
  null : <span/>}`), считаются соседними.

## Прогон

`checks.sh` на финальном коде: 21 шаг из 21 с `exit=0`, `pnpm test` — 327/327. После
прогона менялся только этот отчёт; `check-spec.py` и `check-privacy.py` выполнены заново.
На физическом ТВ не проверялось.
