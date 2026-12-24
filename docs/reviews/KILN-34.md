# KILN-34: собралось — работает на Android, три дыры

> **Цель:** отчёт исполнителя по KILN-34.
> **Статус:** действует
> **Обновлено:** 2026-12-24
> **Связанные:** [расхождения CSS и Compose](../dev/compose-differences.md), [списки](../guide/reference/lists.md), [логика](../guide/reference/logic.md)

База `d19d4e6`. `spec/` не менялся. ТВ и эмулятор не использовались.

## Итог по пунктам

| Пункт | Состояние |
| --- | --- |
| 1. Список внутри контейнера | Сделано, остаточные отличия — в журнале расхождений |
| 2. Записи с объявленным типом | Сделано |
| 3. Необязательные параметры | Сделано; `...rest` у значения-функции — ошибка сборки |
| 4. Коды «Назад» | Сверено, расхождений нет, код не менялся |
| 8 экранов по `llms.txt` | Сделано: `fixtures/kiln34` |

## 1. Список внутри контейнера

Причина: `LazyRow`/`LazyColumn` — `SubcomposeLayout`, на intrinsic-запрос бросает `IllegalStateException`. До исправления падало 12 и более из первых 16 кейсов.

**Что взято из Compose.** Готового средства нет: ленивый список не поддерживает `IntrinsicSize`, обычная практика — задать размер явно. Взят штатный приём — свой `LayoutModifier`, переопределяющий четыре intrinsic-функции (`KilnListSizes.kt:36`).

**Что отвечает список и почему.** DOM-список — прокручиваемый элемент: автоминимум 0, размер по содержимому вдоль прокрутки — распорки на всю длину, поперёк — по смонтированным элементам.

- Вдоль прокрутки: при `itemSize` — точная сумма с `gap` и `padding` (как `scrollHeight` распорок).
- Без `itemSize` и поперёк прокрутки — «неизвестно» (`KILN_UNKNOWN_SIZE`). `KilnFlex` такой элемент не спрашивает, а измеряет в оставшемся месте (`KilnFlex.kt:318`, `:360`). Лишней подкомпозиции нет.
- Без ограничения по оси прокрутки список растёт по содержимому, как в вебе. Ошибки сборки не нужно.
- `overflow: hidden/auto` элементы внутри прокручиваемого контейнера с `min-height` сжимаются как в CSS (`KilnFlex.kt:304`). Это изменение поведения в сторону веба, касается не только списков.
- `max-width`/`max-height` списка: штатный `widthIn`/`heightIn` обрезал и ответ «неизвестно», список занимал максимум вместо содержимого (140 и 40 dp лишних). Теперь `kilnListWidthIn`/`kilnListHeightIn` (`KilnListSizes.kt:81`, подстановка `targets/compose/emit/ui.ts:2600`).

**Покрытие** (кейсы `list-*` в `conformance/variants.cases.mjs`, эталон Chromium): ряд и колонка, `flex: 1` и без, заданный и незаданный размер, `gap`, `align-items`, вложенность, `Show`, компонент, слот, вертикальный с горизонтальными, оба направления, `div` с `overflow: auto` (компонента `Scroll` больше нет), `max-*`, соседний блок с процентами. `For`, `dialog`, `FocusGroup` — в `fixtures/kiln34`.

**Цена.** `KilnFlexCostTest` проходит без изменения чисел. На пути прокрутки `kiln-plasma` у списка добавлен один проходной модификатор; новых intrinsic-запросов он не создаёт.

## 2. Записи с объявленным типом

`core/logic/destinations.ts` до понижения проходит проект и по месту, куда уходит значение, определяет объявленный тип литерала: `map`/`flatMap`/`filter`/`reduce`, `?:`, `??`, `return`, `async`, spread, вложенные записи и массивы, `Map`/`Set`, мемо и сигналы, запросы, аргументы и колбэки (параметры функций — тоже), `Row | null`, размеченные объединения, тип из другого файла, обобщённые функции.

Копирования не добавлено: копия теряла бы тождество. Где один объект должен быть двумя классами (значение типа `A` уходит как `B`, литерал уходит в два типа, лишние поля) — `KLOG0014` с подсказкой «собрать по полям» (`analyzer.ts:402`).

Тесты: `conformance/logic/fixtures-positive-34.ts` (Node против Kotlin/JVM), негативные `34_named_*`, `34_literal_two_types`, `34_extra_fields`.

## 3. Необязательные параметры

- Параметр с `?` или значением по умолчанию в типе функции — nullable; вызов без него дополняется `null` (`targets/compose/emit/logic.ts:860`), `x?.()` даёт `?.invoke` / `?.(` на вебе.
- `(n = 1) => …` читает значение по умолчанию внутри лямбды (`logic.ts:867`).
- Заодно исправлено `map.get(k)?.()`.
- Передачу функции с обязательным параметром туда, где ждут необязательный, отклоняет сам TypeScript (TS2345).
- `...rest` остаётся у объявленной функции верхнего уровня. У стрелки, вложенной функции и в типе функции — `KLOG0014`. Работавшего не запрещено: такие вызовы в Kotlin не компилировались. Для колбэка встроенной функции остаётся одна прежняя `KLOG0023`.

## 4. Коды «Назад»

Проверено 2026-12-24.

| Платформа | Документация | В `back.ts` |
| --- | --- | --- |
| Tizen | `Back` = 10009 ([Remote Control](https://developer.samsung.com/smarttv/develop/guides/user-interaction/remote-control.html)) | 10009 |
| webOS | 461 (`0x1CD`) ([Back Button](https://webostv.developer.lge.com/develop/guides/back-button)) | 461 |

- Регистрация на Tizen не нужна: `Back` — обязательная клавиша, зарегистрировать её нельзя ([TVInputDevice API](https://developer.samsung.com/smarttv/develop/api-references/tizen-web-device-api-references/tvinputdevice-api.html)).
- webOS без обработки: платформа сама обрабатывает `Back` через историю DOM; на стартовой странице 6.0+ показывает окно выхода, 5.0 и ниже открывает Home. Для полностью своей обработки — `disableBackHistoryAPI: true` в `appinfo.json`.
- Tizen без обработки: на прочитанных страницах не описано.

## Проверка полезности

8 экранов `fixtures/kiln34/src` (`Rows`, `Details`, `Form`, `Queries`, `Nested`, `Fill`, `Page`, `Tabs`): Chromium (`pnpm --dir conformance kiln34`, эталон `kiln34.golden.json`), Robolectric (`CompiledKiln34Test`, тексты в пределах 6 dp; позиции текстов в `dialog` не сравниваются), сборка `fixtures/android-app`.

### Вне трёх пунктов, было до KILN-34

1. Модальный `dialog` на Android обрезается высотой экрана по содержимому.
   Пример: корень без `height` с 80 px содержимого и `<dialog class={styles.d}>`, `.d { height: 240px }` → на Android 80 dp. В `Form` корню задана высота.
2. `flex: 1` колонка на штатном `Column` не растёт по `min-height: auto`.
   Пример: `.body { flex: 1; display: flex; flex-direction: column }` с длинным списком: веб переполняет, Android ограничивает. В `Fill` — `min-height: 0`.
3. Процент ширины в блоке, размер которого определяется содержимым, в ряду расходится с Chromium: блок `.w` с ребёнком `width: 50%` и списком внутри `flex-direction: row` — `half` 160 px в вебе, 100 dp на Android. Замечено временным кейсом, причину не разбирал, в наборе кейса нет.

## Проверки

Мутации (сломал → тест упал → `git checkout`), все 10 пойманы: без `KilnListSizes`; без сжатия в прокручиваемом контейнере; без `kilnListHeightIn`; без `flows.of` в `resolveType`; без потока параметров; без дополнения `null`; без `?.invoke`; без `?.(` на вебе; без подавления второй ошибки `rest`; без проверки `rest`.

Снимок (`node .orchestration/snapshot.mjs . /tmp/k34-snap.json`): 477 записей, ошибок сборки 0, отличий от `base34.json` 20, все в `logic-ir.json` — у параметров с `?` стало `"optional": true`. Сгенерированный Kotlin и JS этих проектов совпадает с базой.

Полный прогон `K=<worktree> bash .orchestration/checks.sh` (`PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright`), код `1c989d7`:

| Шаг | exit | с |
| --- | --- | --- |
| install / typecheck / nodetest (425/425) | 0 / 0 / 0 | 0 / 1 / 120 |
| h-golden / h-variants / h-focus / h-contracts / h-ui / h-scenario | 0 | 6 / 91 / 1 / 2 / 178 / 5 |
| **rt-logic** | **1** | 89 |
| rt-compose / gplugin / androidapp / kilnhome / testdiff | 0 | 130 / 101 / 28 / 57 / 31 |
| webapp / plasma / why-ts / why-lcss / spec / privacy | 0 | 1 / 93 / 0 / 0 / 1 / 8 |

`rt-logic`: 26 из 27, упала фикстура `rev_race` (гонка таймеров, появилась не в KILN-34) при load average 15–18. Три отдельных повтора `./gradlew -p targets/compose/runtime/logic test --no-daemon --rerun-tasks` на том же коде — exit 0 (load 9–16).

## Не проверено и риски

- ТВ, эмулятор, холодный старт, PSS, прокрутка не проверялись.
- Несколько элементов неизвестного размера в переполненном контейнере получают остаток по очереди, а не пропорционально `flex-shrink`.
- Списки длиннее 48 000 px обрезаются в ответах на запрос размера.
- `BoxWithConstraints` тоже не отвечает на intrinsics. В пробе с процентным ребёнком компилятор его не выбрал; все пути не перебраны.

## Изменённые файлы

`core/logic/{analyzer,destinations,ir}.ts`, `targets/compose/emit/{logic,ui}.ts`, `targets/web/emit/logic.ts`, `targets/compose/runtime/ui` (`KilnFlex.kt`, `KilnListSizes.kt`, `KilnRuntimeV2.kt`, `build.gradle.kts`, `CompiledKiln34Test.kt`), `conformance` (кейсы, эталоны, `kiln34.mjs`, скрипты, фикстуры логики), `fixtures/{kiln34,android-app}`, `docs/guide/reference/{lists,logic}.md`, `docs/dev/compose-differences.md`.

## Круг 2 (2026-12-24)

Пробы координатора (`good/`, `neg/`) и новые экраны — в `fixtures/kiln34` (17 экранов).

| Пункт | Состояние | Что сделано |
| --- | --- | --- |
| 1. Литерал в сеттер | Сделано | Ожидаемый тип «значение или функция, которая его возвращает» сводится к значению (`destinations.ts`, `valueExpected`). Экран `Edit`: обычный сигнал и с `null`, массив, функция от прежнего значения, размеченное объединение, поле-функция, сеттер из своего хука и через пропсы |
| 2. Обобщённая запись | Сделано | Запись регистрируется один раз из объявления, ссылки несут аргументы; подстановка общая (`core/logic/ir.ts`, `recordFields`), в том числе в JSON-декодерах обеих целей. Фикстура `34_generic_record`: вложенный `Page<Page<T>>`, поле записи, псевдоним, рекурсивный `Tree<T>`, `jsonDecode`/`structuredClone`; `useInfiniteQuery<Page<Product>, number>` — экран `Feed` |
| 3. Ограничение дженерика | Ошибка Kiln `KLOG0014` с подсказкой | Фикстуры `34_bound_fields`, `34_bound_array` |
| 4. Все места сразу | Сделано | Ключ обхода включает место; тест в `core/test/logic/analyzer.test.ts` |
| 5. `dialog` | Сделано, `spec/` не менялся | Заданный размер не ограничен содержащим блоком (штатный `wrapContent…(unbounded = true)`); без позиционированного предка в компоненте блок — экран (`KilnScreenLayer`). Кейсы parity `dialog-taller`, `-fills`, `-nested`, `-positioned`, 0 dp |
| 6. Процент в блоке | Записано | [compose-differences](../dev/compose-differences.md) |

**Почему в пункте 3 ошибка, а не интерфейс.** Нужно выводить интерфейс из полей ограничения и добавлять его каждому классу, который где-либо в проекте становится аргументом, включая классы других модулей и варианты объединений, плюс различать ограничение как тип значения и как интерфейс. Это переделка эмиттера записей и проход по всему проекту до вывода; оценка — отдельная задача, не правка.

### Найдено на 5 новых экранах (`Todo`, `Profile`, `Filter`, `Feed`, `Cart`)

Все проверены нажатиями в Chromium и Robolectric.

- Исправлено: `{ ...counts, [id]: n }` для `Record` давало `KLOG0014`. Первая версия Kotlin молча теряла ключ на быстром пути «spread + поля»; поймано сравнением после нажатий. Фикстура `52_computed_prop_key` раньше запрещала и выведенный словарь `{ [k]: 1 }`; теперь он разрешён, фикстура проверяет запрет для записи с полями.
- Исправлено: безымянный вложенный тип (`address: { street; zip }`) в `type` из другого файла давал два класса `Rec_1` — Kiln принимала, Kotlin нет. Внутри экспортируемого объявления он называется по месту (`Profile_address`).
- По правилам, не менялось: `if (found)` с объектом — `KLOG0005`; строки `"+"`/`"-"` в разметке — `KI18N0008`.
- `toSorted` требует `lib` ES2023 в `tsconfig.json` пользователя — добавлено в гайд.

### Остаётся

- Безымянные типы вне экспортируемого объявления (в сигнатуре функции другого модуля: `export function f(): { a: string }`) по-прежнему могут получить два класса. Отдельно не проверялось.
- `dialog` внутри компонента, чей позиционированный предок объявлен в другом компоненте, размещается по экрану.

### Проверки круга 2

Мутации, все 8 пойманы: сведение сеттера, обобщённая запись, проверка ограничения, ключ «по месту», `KilnScreenLayer`, `wrapContentHeight`, вычисляемый ключ, имя вложенного типа.

Снимок против `base34.json`: 477 записей, ошибок сборки 0, отличий 26 — `logic-ir.json` (`optional`, круг 1) и `Screen_Catalog.kt` с картой: его модальный `dialog` обёрнут в `KilnScreenLayer`.

Полный прогон `K=<worktree> bash .orchestration/checks.sh` (`PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright`), код `ac12c3b`: 19 из 21 шага exit 0 (nodetest 426/426, `rt-logic`, `rt-compose`, `testdiff`, `h-variants` и остальные). Два провала под нагрузкой, оба при повторе на том же коде — exit 0:

| Шаг | Что было | Повтор |
| --- | --- | --- |
| `plasma` (55 с) | `lintVitalAnalyzeRelease`: `zip END header not found` — jar читался во время параллельной сборки | `./gradlew -p bench/ui-proto/kiln-plasma assembleRelease --no-daemon`: exit 0 |
| `h-ui` (125 с) | `plasma-row.mjs`: замер анимации «right: not monotonic» | `node plasma-row.mjs` три раза и `pnpm --dir conformance ui`: exit 0 |
