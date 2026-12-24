# Отчёт о выполнении KILN-06b

> **Задача:** KILN-06b — стандартная библиотека и синтаксис профиля под реальный код Plasma
> **Дата:** 2026-12-21
> **Связанные:** [документация компилятора логики](../dev/logic.md), [отчёт KILN-06](KILN-06.md), [решения](../decisions.md), [граница слоя данных](../research/data-layer-2026-12.md#1-слои-plasma-и-предлагаемая-граница)

## 1. Инвентарь логики Главной Plasma и её данных

Проверены исходники Plasma (`plasma-tv`, только чтение) по границе [`data-layer-2026-12.md` §1](../research/data-layer-2026-12.md#1-слои-plasma-и-предлагаемая-граница):
- `ui/home/`: `CatalogFeed.kt`, `HomeRowHold.kt`, `HomeRows.kt`, `UpNext.kt`, `RowArtwork.kt`
- `ui/`: `CatalogViewModels.kt` (`HomeViewModel`, `HomeRow`, `RowTail`, `LoadState`), `FocusHeld.kt`
- `ui/catalog/`: `BrowseViewModels.kt` (`Pager`, `PagedItems`, `BrowseFilter`, `orderGenresByTaste`)
- `data/home/`: `HomePageCache.kt`
- `data/history/`: `ProgressPolicy.kt`, `WatchStates.kt`, `WatchHistory.kt`
- `data/recommendations/`: `RecoCalculator.kt`, `RecoActivities.kt`, `RecommendationsRepository.kt`
- `data/profile/`: `WatchNextSelection.kt`, `ProfileRepository.kt`

| Категория | Конструкция или API Kotlin (Plasma) | Где встречается | Нужный эквивалент в профиле TS | Статус |
| --- | --- | --- | --- | --- |
| Синтаксис: деструктуризация | `val (progress, marks) = history`, `for ((key, row) in latestByEntity)`, `val (candidates, limit) = ...` | `CatalogViewModels.kt`, `WatchStates.kt`, `CatalogFeed.kt`, `HomePageCache.kt` | Деструктуризация объектов `{ a, b = def }` и массивов `[a, b = def]` в `const`/`let`, параметрах функций/лямбд и `for…of` | **добавить** |
| Синтаксис: параметры по умолчанию и опциональные | `ahead: Int = ROW_PRELOAD_AHEAD`, `replacingPlaceholder: Boolean = false`, `upcoming: List<...> = emptyList()` | `CatalogFeed.kt`, `HomeRowHold.kt`, `ProgressPolicy.kt`, `WatchNextSelection.kt` | Необязательные параметры `x?: T` и значения по умолчанию `x: T = expr` в функциях и стрелочных функциях | **добавить** (довести до полной поддержки, вкл. явный `undefined` и стрелочные функции) |
| Синтаксис: vararg / spread | `listOf(...)`, `maxOf(...)`, передача списков аргументов | `CatalogViewModels.kt`, `ProgressPolicy.kt`, `WatchStates.kt` | Rest-параметры `(...args: T[])` и spread аргументов `fn(...xs)` | **добавить** |
| Синтаксис: `for…of` | `for (entry in candidates)`, `for ((key, row) in map)`, `for (row in progress)` | `CatalogFeed.kt`, `WatchStates.kt`, `HomeRowHold.kt` | `for (const x of arr/set)` и `for (const [k, v] of map)` / деструктуризация элемента + per-iteration захват | **добавить** (расширить на деструктуризацию, `map.entries()/keys()/values()`, per-iteration захват) |
| Синтаксис: `when` / exhaustiveness | `when (sectionId)`, `when (val state = ...)`, exhaustive `when` по `LoadState`, `ResumeDecision`, `RecoOutcome` | `CatalogViewModels.kt`, `ProgressPolicy.kt`, `RecoCalculator.kt` | `switch` по дискриминанту discriminated union и literal union с проверкой exhaustiveness (`KLOG0016`), группировка пустых `case` | **добавить** (literal union exhaustiveness + группировка `case`) |
| Синтаксис: метки циклов | Выход/переход во внешнем цикле при сканировании рядов/серий | `CatalogFeed.kt`, `WatchStates.kt` | Метки `label: for/while` и `break label` / `continue label` | **добавить** |
| Коллекции: массивы | `map`, `filter`, `fold`/`reduce`, `firstOrNull`/`find`, `sortedWith`, `any`/`some`, `all`/`every`, `flatMap`, `indexOfFirst`/`findIndex`, `lastOrNull`/`findLast`, `getOrNull`/`at`, `subList`/`take`/`drop`/`slice`, `+`/`concat`, `contains`/`includes`, `indexOf`, `joinToString`/`join`, `sortedBy`/`toSorted`, `reversed`/`toReversed` | Повсеместно (`CatalogFeed.kt`, `HomeRows.kt`, `WatchStates.kt`, `WatchNextSelection.kt`, `UpNext.kt`) | `map`/`filter`/`reduce`/`find`/`sort` (есть) + `some`/`every`/`flatMap`/`findIndex`/`findLast`/`at`/`slice`/`concat`/`includes`/`indexOf`/`join`/`toSorted`/`toReversed` | **частично есть → добавить недостающие** |
| Коллекции: `Map` / `Set` | `LinkedHashMap`, `HashSet`, `get`, `set`, `has`, `delete`, `clear`, `keys`, `values`, `entries`, `size` | `CatalogFeed.kt`, `HomeRowHold.kt`, `WatchStates.kt`, `FocusHeld.kt`, `Pager` | `Map<K, V>`, `Set<T>` (`LinkedHashMap`/`LinkedHashSet` в Kotlin), нормализация `-0.0 → 0.0` | **есть** (дополнить `entries()` и `for…of`) |
| Записи / словари `Object.*` | `map.keys`, `map.values`, `map.entries`, `associateBy`, `toMap`, проекции `Record<string, V>` и полей записей | `CatalogFeed.kt`, `HomeRows.kt`, `WatchStates.kt`, `CatalogViewModels.kt` | `Object.keys`, `Object.values`, `Object.entries`, `Object.fromEntries` для записей и `Record<string, V>` | **добавить** |
| Строки | `substringAfter`, `substringBefore`, `removePrefix`, `startsWith`, `endsWith`, `contains`, `indexOf`, `lastIndexOf`, `split`, `trim`, `replace`, `lowercase(Locale.ROOT)`, `uppercase(Locale.ROOT)`, `padStart`, сравнение строк | `WatchHistory.kt`, `RecommendationsRepository.kt`, `BrowseViewModels.kt`, `SearchViewModel.kt`, `CatalogViewModels.kt` | `replace`/`replaceAll` строкой, `split` (с `limit`), `trim`/`trimStart`/`trimEnd`, `startsWith`/`endsWith`/`includes`, `indexOf`/`lastIndexOf`, `slice`/`at`, `padStart`/`padEnd`, `toLowerCase`/`toUpperCase` (root-правило), `localeCompare` (детерминированное правило) | **частично есть → добавить недостающие** |
| Асинхронность и комбинаторы | `coroutineScope { items.map { async { ... } }.awaitAll() }`, гонка запросов, независимая загрузка якорей с частичными ошибками, отмена проигравших | `CatalogViewModels.kt` (строки 205–231), `RecoCalculator.kt` (строки 59–82) | `Promise.all`, `Promise.race`, `Promise.allSettled` с отменой проигравших и JS-семантикой ошибок | **добавить** |
| Числа, `Math.*`, `Number.*` | `coerceAtLeast`, `coerceAtMost`, `coerceIn`, `roundToInt`, `floor`, `ceil`, `abs`, `maxOf`, `minOf`, парсинг чисел из строк (`toIntOrNull`, `toDoubleOrNull`), проверки конечности/целостности | `ProgressPolicy.kt`, `WatchHistory.kt`, `UpNext.kt`, `RecommendationsRepository.kt`, `RecoCalculator.kt` | `Math.min`/`max`/`floor`/`ceil`/`round`/`trunc`/`abs`/`sign`/`sqrt`/`pow`; `Number.isNaN`/`isFinite`/`isInteger`/`parseInt`/`parseFloat` (и глобальные `parseInt`/`parseFloat`) с JS-семантикой | **частично есть → добавить недостающие** |
| Форматирование чисел и длительностей | `"%,d".format(Locale.ROOT, n).replace(',', '\u00A0')`, форматирование `С2 Э1`, длительности и дней назад | `BrowseViewModels.kt`, `UpNext.kt` | Шаблонные строки + `padStart` + `Math.floor`/`Math.trunc` + `i18n`-функции Kiln (тексты и локальное форматирование — в i18n/адаптере) | **есть** (после добавления `padStart` и `replaceAll`) |
| Целые `Int` | Счётчики страниц, индексы рядов, `MAX_RETAINED_CARDS`, `generation + 1`, `episode + 1` | `CatalogFeed.kt`, `UpNext.kt`, `ProgressPolicy.kt`, `BrowseViewModels.kt` | Бренд-тип `Int`, функции `intAdd`/`intSub`/… + оценка вывода `Int` для `+ - *` над двумя `Int` по checker `tsrs` | **есть → оценить и расширить** |
| Время | `nowMs: () -> Long`, `clock: () -> Long`, вычисление возраста кеша `now - savedAtMs`, сравнение с `FRESH_PAGE_MS` / `USABLE_PAGE_MS` / `RELATED_TTL_MS` | `CatalogFeed.kt`, `HomePageCache.kt`, `RecoCalculator.kt`, `UpNext.kt` | `now()`, `monotonicNow()` из `@kiln/logic` с подменяемым `KilnClock`; `Date` / `Date.parse` запрещены (`KLOG0013`) | **есть** (`Date` запрещён) |
| JSON и DTO | `json.decodeFromString(StoredFirstPage.serializer(), text)`, `RecoJson.decodeTitles(json)`, `json.encodeToString(...)` | `HomePageCache.kt`, `RecoCalculator.kt`, `RecoStorage.kt` | Типизированные декодеры по схеме DTO `jsonDecode<T>(text)` / `jsonEncode<T>(value)` из `@kiln/logic`; нетипизированный `JSON.parse` запрещён (`KLOG0015`) | **добавить** (`JSON.parse` запретить) |
| Регулярные выражения (`RegExp`) | `Regex("s(\\d+)e(\\d+)")` в `WatchHistory.kt` (легко заменяется на `startsWith`/`split`/`parseInt`); `Regex("\\p{L}+")` в `BrowseViewModels.kt` (экран Browse, не Главная); `Regex("[0-9]{4}")` в `ProfileRepository.kt` (живёт в нативном адаптере `profiles`) | `WatchHistory.kt`, `BrowseViewModels.kt`, `ProfileRepository.kt` | Для Главной `RegExp` не требуется; расхождение движков V8 и `java.util.regex` (backtracking, `\p{}`, флаги) — риск рассинхрона | **запретить** с диагностикой (`KLOG0014` на литерал `/…/` и `new RegExp`) |
| Многофайловость и модули | Разделение `HomeRows`, `CatalogFeed`, `HomeRowHold`, `UpNext`, общие generic DTO `Page<T>`, `LoadState<T>`, `CatalogEntryState<T>` | Все файлы `ui/home/` и `data/` | Импорты типов и значений между модулями логики, `export { ... } from`, generic DTO из другого файла, явная диагностика циклических импортов | **добавить** |
| Запрещённые конструкции профиля | `class` (ViewModel/Pager → функции и замыкания/записи состояния), `Room`/`DataStore`/`OkHttp`/`Flow`/`StateFlow`/`Dispatchers`/`LocalDate.now()` | `CatalogViewModels.kt`, `HomePageCache.kt`, `WatchHistory.kt` | В логике Kiln: чистые функции, записи, `async`/`await`, `AbortSignal`; БД, сеть, `Flow` и нативные модули — за портами (KILN-07) и сигналами Solid (KILN-08) | **запретить** (уже `KLOG0001`–`KLOG0018`, не ослаблять) |

## 2. Приёмка по пунктам задания

| № | Пункт задания | Статус | Файлы | Свидетельство |
| --- | --- | --- | --- | --- |
| 1 | Инвентарь логики Главной Plasma и её данных по границе `data-layer` §1 | Выполнено | `docs/reviews/KILN-06b.md` §1 | Таблица инвентаря выше по 15+ файлам `ui/home/`, `ui/`, `ui/catalog/`, `data/{home,history,recommendations,profile}/` |
| 2 | Синтаксис: деструктуризация (объекты/массивы, параметры, `for…of`, умолчания, rest), rest-параметры и spread аргументов, опциональные/умолчания, `for…of` (массив/`Map`/`Set`), `switch` с exhaustiveness (discriminated + literal union, группировка пустых `case`), метки `break`/`continue` | Выполнено | `packages/logic/src/{ir,analyzer,emit-kotlin,emit-js}.ts` | Фикстуры `63_destr_obj_basic`–`74_labeled_while_forof` совпали в Node и JVM; негативные `36`, `55`, `56` |
| 3 | Стандартная библиотека: `Object.keys`/`values`/`entries`/`fromEntries`, `Promise.all`/`race`/`allSettled` с отменой проигравших, строки (`replace`/`replaceAll`, `split`, `trim*`, `startsWith`/`endsWith`/`includes`, `padStart`/`padEnd`, `toLowerCase`/`toUpperCase` root-правило, `localeCompare` детерминированное правило), массивы (`some`/`every`/`flatMap`/`findIndex`/`findLast`/`at`/`slice`/`concat`/`includes`/`indexOf`/`join`/`toSorted`/`toReversed`), `Math.*`, `Number.isFinite`/`isInteger`/`parseInt`/`parseFloat`, типизированный `jsonDecode<T>`/`jsonEncode<T>` (запрет `JSON.parse`), запрет `RegExp` | Выполнено | `packages/logic/src/{kiln-logic-dts,ir,analyzer,emit-kotlin,emit-js}.ts`, `packages/runtime-web/src/logic.ts`, `packages/runtime-logic/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt`, `docs/dev/logic.md` | Фикстуры `75_object_keys_values_entries_record`–`100_json_encode_roundtrip` совпали в Node и JVM; негативные `39`–`44`, `57`, `58`, `61` |
| 4 | Оценка и реализация вывода `Int` для `+ - *` над двумя `Int` по checker `tsrs` без потери проверки переполнения | Выполнено | `packages/logic/src/{analyzer,emit-kotlin}.ts`, `docs/dev/logic.md` §1 | `a + b`, `a - b`, `a * b` над двумя `Int` компилируются в `intAdd`/`Sub`/`Mul` и `kilnIntAdd`/`Sub`/`Mul` с автоматическим расширением в `Double` при ожидании `number`; функции `intAdd`..`intNeg` сохранены для TS-типа `Int`. Фикстура `101_int_inferred_ops` |
| 5 | Модуль `runtime-logic` (Q1 KILN-06): отдельный pure-JVM Gradle-модуль без Android/Compose/Robolectric; `runtime-compose` и `fixtures/android-app` подключены | Выполнено | `packages/runtime-logic/{build.gradle.kts,settings.gradle.kts,src/...}`, `packages/runtime-compose/{build.gradle.kts,settings.gradle.kts}`, `fixtures/android-app/settings.gradle.kts` | `./gradlew -p packages/runtime-logic test --no-daemon` → BUILD SUCCESSFUL (4.5s, pure JVM); `runtime-compose test` и `android-app assembleDebug` → exit 0 |
| 6 | Многофайловость: импорты типов и значений, алиасы, re-export, generic DTO из другого файла (`Page<T>`), явная диагностика циклических импортов | Выполнено | `packages/logic/src/{ir,analyzer,emit-kotlin,emit-js}.ts` | Фикстуры `102_multifile_generic_dto`–`104_multifile_union_narrowing` совпали в Node и JVM; негативные `48`, `49`, `50` |
| 7 | Фикстуры: 56 новых позитивных KILN-06b (вкл. 10 реальных фрагментов логики Главной Plasma и 4 сценария owner-scoped async) + 16 регрессий R1 = **134 позитивных** всего; 26 новых негативных = **61 негативных** всего; golden обновлён | Выполнено | `packages/logic/test/{fixtures-positive,fixtures-positive-06b,fixtures-negative,differential,generate-diff}.ts`, `packages/logic/test/golden/{GoldenLogic.kt,golden.mjs}` | `pnpm --dir packages/logic run test:diff` → 134/134 побайтно равны в Node и JVM, 61/61 негативных, golden совпадает |
| 8 | Документация `docs/dev/logic.md` и отчёт `docs/reviews/KILN-06b.md` с 8 мутациями (4 Kotlin + 4 JS) | Выполнено | `docs/dev/logic.md`, `docs/reviews/KILN-06b.md` | 8/8 мутаций убиты, `python3 tools/check-privacy.py` → 0 |

## 3. Исправления по ревью KILN-06-R1 (все 14 находок)

Все находки раздела 2 [`docs/reviews/KILN-06-R1.md`](KILN-06-R1.md) закрыты отдельными коммитами, 14 фикстур `r1_*` (плюс `r1_optional_index_oob` и `r1_microtasks_undispatched`) включены в штатный дифференциальный набор (`fixtures-positive.ts`).

| Важность | Находка R1 | Коммит | Что сделано и свидетельство |
| --- | --- | --- | --- |
| P0 | Экранирование `$` и ключевых слов Kotlin (`r1_names`) | `185d70f` | Детерминированный манглинг `$` → `__d_` (с экранированием `__d_` → `__d__`) + обратные кавычки для всех ключевых слов Kotlin; `$x` и `_x` не сталкиваются. Фикстура `r1_names` (`1\|2\|3\|4\|5\|6\|7`) совпала в Node и JVM. |
| P1 | `globalThis.Date.parse(...)` обходит проверку и переполняет стек | `4d35126` | Перехват `globalThis`/`window`/`self` до `resolveType` с точной диагностикой (`KLOG0013`/`KLOG0008`/`KLOG0009`/`KLOG0014`) + лимит глубины `visiting` в `resolveType`. Негативные `45`–`47`. |
| P1 | Локальный `.d.ts` с реэкспортом из npm обходит `KLOG0011` | `df876c3` | Проверка происхождения импортируемых символов через `unalias` и запрет value-импортов из `.d.ts` и `node_modules`. Негативная `48_dts_value_import`. |
| P1 | Поздний эффект после `withAbort` (`r1_late_abort`) | `1287667`, `743e089` | По окончательному решению владельца: неявная протяжка `AbortSignal` в JS (`__kiln_signal = null`, `delay(ms, __kiln_signal)`, `if (__kiln_signal) kilnThrowIfAborted(__kiln_signal);` после каждого `await` с source map на `await`); штатная отмена корутины в Kotlin. Фикстура `r1_late_abort` (`start\|finally`) совпала на обеих целях. |
| P1 | Порядок запуска `async` и сохранённый `Promise` (`r1_microtasks`) | `fbc08fe`, `44fad2c` | По окончательному решению владельца: `KilnOwnerScope` + `kilnLaunchDeferred` (`owner.async(start = CoroutineStart.UNDISPATCHED)`), `Promise.all`/`race`/`allSettled` (вкл. смешанные сохранённые и новые промисы), запрет `.then`/`.catch`/`.finally` (`KLOG0015`). Фикстура `r1_microtasks` (`start\|caller\|resume`) и `115`–`118` совпали на обеих целях. |
| P1 | Точность `Math.round` на `0.49999999999999994` и `4503599627370497` (`r1_round`) | `993aa47` | Точная реализация ECMAScript `kilnMathRound` (обработка `[-0.5, 0)`, `(0, 0.5)`, точных целых `floor(v) == v`). Фикстура `r1_round` совпала на обеих целях. |
| P1 | Fallthrough в `switch` (`case 1: n+=1; case 2: ...`) | `9b6f153` | Диагностика `KLOG0014` на непустой fallthrough (при сохранении группировки пустых `case "a": case "b":`). Негативная `36_switch_fallthrough`. |
| P1 | Публичный реэкспорт `export { twice as double } from "./base"` | `0af5a74` | `LogicExportDecl` в IR; реальный `export { ... } from` в JS и forwarding `fun`/`val`/`typealias` в Kotlin. Фикстура `102_multifile_generic_dto`. |
| P2 | Кратчайшая десятичная запись `5e-324` (`r1_shortest`) | `eba6a46` | Проверка укороченной round-trip записи в `kilnFormatPositive`. Фикстура `r1_shortest` (`5e-324\|1000000000000000100`) совпала на обеих целях. |
| P2 | Расхождение сообщения переполнения `intMul` (`r1_int`) | `a870619` | Форматирование переполнения `kilnIntMul` через `kilnFormatNumber(a.toDouble() * b.toDouble())`. Фикстура `r1_int` совпала на обеих целях. |
| P2 | `Array.includes` с `NaN` (`r1_nan`) | `9063a44` | `kilnSameValueZero` для `Array.includes` (в отличие от `kilnStrictEq` для `indexOf`). Фикстуры `r1_nan` и `91_arr_includes_indexof_lastindexof`. |
| P2 | Коллизия карт стектрейса для одноимённых файлов `a/calc.ts` и `b/calc.ts` | `9c98434` | Поле `packageName` в `KotlinSourceMap` и разрешение по полному имени класса кадра JVM в `resolveKotlinStackTrace`. |
| P2 | Ненаблюдаемая очистка в `57`/`58` и пробелы мутаций M6/M8 | `2cb7f4e` | `57` и `58` наблюдают журнал `finally`; добавлена `r1_optional_index_oob` (убивает M6), `r1_round` проверяет `1 / Math.round(-0.5)` (убивает M8). |
| P2 | `import { type T } from "./model"` в `packages/frontend` | `3657a13` | Поспецификаторная проверка `el.isTypeOnly` в `collectValueImports`; чисто типовой импорт не тянет модуль в граф значений. |

## 4. Прогоны проверок (чистый shell, финальное состояние ветки)

| Команда | Exit | Время | Ключевые строки вывода |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 45 ms | `Lockfile is up to date, resolution step is skipped` |
| `pnpm typecheck` | 0 | 101 ms | `$ tsrs -p tsconfig.json` (0 ошибок) |
| `pnpm test` | 0 | 3366 ms | `pass 62, fail 0` |
| `pnpm --dir packages/logic run test:diff` | 0 | 16424 ms | `KILN_DIFF_JVM=1`: 61 негативных + 134 позитивных (Node == JVM побайтно + JVM stack trace → `stack_probe.ts:3:5`) + golden Kotlin/JS |
| `./gradlew -p packages/runtime-logic test --no-daemon` | 0 | 4569 ms | `BUILD SUCCESSFUL in 4s` (pure JVM, без Android/Compose/Robolectric) |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 18170 ms | `BUILD SUCCESSFUL in 17s` |
| `./gradlew -p packages/gradle-plugin test --no-daemon` | 0 | 3743 ms | `BUILD SUCCESSFUL in 3s` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | 0 | 4273 ms | `Verified 108 cases with Chromium 145.0.7632.6` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 0 | 910 ms | `Verified 18 focus scenarios with Chromium 145.0.7632.6` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 2162 ms | `Chromium: four plural rules, reactive locale, direct URL, replace, player exclusion, browser history, Back, and entry context` |
| `./gradlew -p fixtures/android-app assembleDebug --no-daemon` | 0 | 9030 ms | `BUILD SUCCESSFUL in 8s` |
| `pnpm --dir fixtures/web-app build` | 0 | 433 ms | `built in 286ms` |
| `python3 tools/check-spec.py` | 0 | 57 ms | `spec: OK (96 CSS-свойств, 22 CSS-фикстур, 52 диагностик, 18 сценариев фокуса)` |
| `pnpm -r why typescript` | 0 | 60 ms | пустой вывод |
| `pnpm -r why lightningcss` | 0 | 19 ms | пустой вывод |
| `python3 tools/check-privacy.py` | 0 | — | Запускается последним шагом после финализации отчёта |

## 5. Мутации (8 мутаций: 4 Kotlin + 4 JS)

Каждая мутация вносилась по одной, прогонялась адресным тестом и откатывалась.

| № | Цель | Файл и мутация | Результат | Какой тест поймал |
| --- | --- | --- | --- | --- |
| M1 | Kotlin runtime | `packages/runtime-logic/.../KilnLogicRuntime.kt`: `kilnMathRound` заменён на `floor(v + 0.5)` | Убита (exit 1) | `LogicDifferentialTest` (`r1_round`) |
| M2 | Kotlin runtime | `packages/runtime-logic/.../KilnLogicRuntime.kt`: `kilnSameValueZero` без ветки `NaN` | Убита (exit 1) | `LogicDifferentialTest` (`r1_nan`, `91_arr_includes_indexof_lastindexof`) |
| M3 | Kotlin emitter | `packages/logic/src/emit-kotlin.ts`: `kilnJsonExpectInt` заменён на `kilnJsonExpectNumber(...).toInt()` | Убита (exit 1) | `LogicDifferentialTest` (`99_json_decode_errors_no_leak`) |
| M4 | Kotlin emitter | `packages/logic/src/emit-kotlin.ts`: `?.getOrNull(` заменён на `?.get(` | Убита (exit 1) | `LogicDifferentialTest` (`r1_optional_index_oob` — закрыт пробел M6 из R1) |
| M5 | JS emitter | `packages/logic/src/emit-js.ts`: отключена подстановка `??` для параметра по умолчанию | Убита (exit 1) | `differential.test.ts` (`69_default_params_expr`) |
| M6 | JS runtime | `packages/runtime-web/src/logic.ts`: удалена проверка `Number.isInteger(v)` в `kilnJsonExpectInt` | Убита (exit 1) | `differential.test.ts` (`99_json_decode_errors_no_leak`) |
| M7 | JS runtime | `packages/runtime-web/src/logic.ts`: удалён `toLowerCase()` в `kilnLocaleCompare` | Сначала выжила → усилена фикстура `86_str_case_root_and_locale_compare` (`"Banana"`) → **Убита (exit 1)** | `differential.test.ts` (`86_str_case_root_and_locale_compare`) |
| M8 | JS emitter | `packages/logic/src/emit-js.ts`: отключена проверка `isIntOp` (`intAdd`/`intSub`/`intMul`) | Убита (exit 1) | `differential.test.ts` (`101_int_inferred_ops`) |

## 6. Обновлённая оценка оставшейся работы

С учётом завершения KILN-06b (расширение синтаксиса, stdlib под Главную Plasma, типизированный JSON, вывод `Int`, pure-JVM `runtime-logic`, многофайловость с generic DTO, все 14 правок ревью KILN-06-R1 и окончательный договор async/отмены):

- Блок «расширение стандартной библиотеки и закрытие дефектов ядра» (1–2 недели по KILN-06 / 2–4 недели по KILN-06-R1) **выполнен**.
- Оставшаяся работа по слою логики и данных до первой доказанной Главной:
  - **KILN-07** (`fetch`, TanStack Query и `invoke`-мост ядра поверх неявного `AbortSignal` и `KilnOwnerScope`): **3–4 человеко-недели**.
  - **KILN-08** (стык выражений логики с эмиттерами UI и сигналами Solid 2.0): **2–3 человеко-недели**.
  - **Итого остаток:** **~5–7 человеко-недель** до первой доказанной Главной.

## 7. Ограничения и открытые вопросы

- **Вне объёма (не делалось):** `fetch`, TanStack Query, `invoke`-мост ядра (KILN-07); сигналы Solid и экраны `.tsx` (KILN-08); эмулятор и физический ТВ.
- **Ограничения:** `RegExp` запрещён (`KLOG0014`); нетипизированный `JSON.parse` запрещён (`KLOG0015`); цепочки `Promise.then`/`.catch`/`.finally` запрещены (`KLOG0015`); порядок продолжений при одновременном завершении нескольких промисов не гарантируется (своей очереди микрозадач нет); `tsrs` 7.1.0 удаляет ведущий U+FEFF из `StringLiteral.text`.
- **Открытые вопросы:**
  - Q1 (KILN-06) и Q2 (KILN-06) закрыты.
  - Q3: Понадобится ли ограниченное подмножество `RegExp` для экрана Browse (`subgenreLabel` с `\p{L}+`) в KILN-09 или нормализация поджанров останется в адаптере?

## 8. Версии инструментов и изменённые файлы

- **Инструменты:** Node v24.15.0, pnpm 12.5.1, tsrs 7.1.0, OpenJDK 21.0.13.1, Gradle 9.9.1, Kotlin 2.4.21, kotlinx-coroutines-core 1.11.0 (Apache-2.0), Vite 8.4.5, Chromium 145.0.7632.6.
- **Новые и изменённые файлы:**
  - `packages/runtime-logic/{build.gradle.kts,settings.gradle.kts}`, `packages/runtime-logic/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt`, `packages/runtime-logic/src/test/kotlin/app/kiln/logic/{KilnLogicRuntimeTest,LogicDifferentialTest}.kt`
  - `packages/runtime-compose/{build.gradle.kts,settings.gradle.kts}`, `fixtures/android-app/settings.gradle.kts`
  - `packages/runtime-web/src/logic.ts`
  - `packages/logic/src/{ir,analyzer,project,kiln-logic-dts,source-map,emit-kotlin,emit-js}.ts`
  - `packages/logic/test/{fixtures-positive,fixtures-positive-06b,fixtures-negative,differential,generate-diff}.ts`, `packages/logic/test/golden/{GoldenLogic.kt,golden.mjs}`
  - `packages/frontend/src/index.ts`
  - `docs/dev/logic.md`, `docs/reviews/KILN-06b.md`
