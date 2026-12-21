# KILN-06b-R1 — независимое ревью логики

**Вердикт — merge после правок.** Допустимые идентификаторы могут сломать сборку Kotlin. Сохранённые отклонённые промисы, отмена проигравших и async-колбэки расходятся с договором. Объект ревью — дифф `6306bb7^1..6306bb7` и критерии [KILN-06-R1](KILN-06-R1.md).

## 1. Критерии приёмки

| Критерий | Статус | Свидетельство |
| --- | --- | --- |
| Закрыть 14 находок R1 | Частично | Таблица ниже. Повторены все 14 независимых входов на обеих целях. Обе выжившие мутации первого раунда теперь ловятся. |
| Немедленный запуск, сохранение и время жизни промиса | Частично | `r1_microtasks`, `115`–`117` и `rev_escaped` проходят. `rev_saved_error` и `rev_delay_zero` показывают дефекты в `emit-js.ts:421` и `KilnLogicRuntime.kt:432,448`. |
| `Promise.all/race/allSettled`, ошибки и проигравшие | Частично | Штатные успешные сценарии и прямой `allSettled` проходят. Отдельные сохранённые и смешанные промисы проверены в `rev_race`, `rev_all_error`, `rev_settled_error`. |
| Отмена владельца, протяжка сигнала и карта | Частично | Вложенные вызовы через именованные функции и `118` проходят. `map(async …)` и строка карты для вложенного `await` расходятся, `emit-js.ts:357–387`. |
| Stdlib, синтаксис и JSON | Частично | На обеих целях совпали `split("", 2)`, длинный заполнитель `padStart`, `parseInt` с NBSP и `-0x`, правило `localeCompare` и `Ä/İ`, `flatMap`, `at(-1)`, labeled break. `jsonDecode` принял лишнее поле и округлил `9007199254740993` до `9007199254740992`, отклонил отсутствующее поле, строку вместо числа и `1e309`. Расхождения `rev_default` и `rev_uint32` описаны ниже. |
| Проверяемый вывод `Int` | Выполнено в проверенных сценариях | В `rev_int` контекст `number` сохранил проверку всех трёх операций. Сообщения `IntOverflow` совпали для `2147483648`, `-2147483649`, `2147483648`. Штатная `101` дополнительно проверяет обычные результаты. `analyzer.ts:1900,1913`. |
| JVM-модуль, classpath и инвалидация | Частично | `testRuntimeClasspath` содержит coroutines JVM, Kotlin stdlib, annotations, JUnit и Hamcrest. Android, Compose и Robolectric отсутствуют. Генерация отслеживает изменения logic, пропускает изменения исполняемого `kiln-ir`. `packages/runtime-logic/build.gradle.kts:23`. |
| Диагностика, каталог и UTF-16 | Частично | 61 штатная негативная фикстура прошла, в каталоге 52 записи. `KLOG0014` для RegExp/fallthrough и `KLOG0015` для Promise-цепочек и JSON-операций соответствуют назначению. В пробе RegExp после 😀 позиция `1:61` в UTF-16. Локальный `RegExp` принят. Два ложных срабатывания ниже. |
| Доказательства автора | Частично | 134/61 подтверждены. Данные по мутациям и происхождению 10 фрагментов приведены в разделе 5. |

### Закрытие KILN-06-R1

| Находка | Статус | Свидетельство по критерию исправления |
| --- | --- | --- |
| P0, допустимые имена Kotlin | Частично | Оригинальная `r1_names` даёт семь значений, включая отдельные `$x` и `_x`. Новая пара `$_` и `__d_` сливается в Kotlin, см. F1. |
| P1, `globalThis.Date.parse` и переполнение стека | Закрыта | `45_global_this_date` даёт `KLOG0013` в `2:10`, `46` и `47` тоже завершаются адресной диагностикой. Ложное срабатывание на локальном `window` — F7. |
| P1, локальный `.d.ts` реэкспортирует npm | Закрыта | CLI с alias `@review/vendor` на локальный `vendor/api.d.ts`, который реэкспортирует тестовый npm-пакет, даёт `KLOG0011` на импортируемый символ в `1:10`. |
| P1, эффект после `withAbort` | Частично | Оригинальная `r1_late_abort` и новая двухуровневая `rev_nested_abort` дают только `start\|finally` либо `slow:start\|slow:finally`. В колбэках протяжка нарушена, F4. |
| P1, ранний запуск и порядок сохранённого Promise | Частично | `r1_microtasks` теперь даёт `start\|caller\|resume` на обеих целях. `rev_delay_zero` и `rev_saved_error` показывают другие нарушения по тому же критерию, F2/F5. |
| P1, точность `Math.round` | Закрыта | `r1_round` совпала для половин, ближайшего меньшего значения около 0.5, большого нечётного целого и знака нуля. |
| P1, пропуск fallthrough | Закрыта | Исходный сценарий `36_switch_fallthrough` даёт `KLOG0014` в `4:5`. Пустая группировка проходит. Ложный запрет ветки с `try/finally` — F8. |
| P1, публичный реэкспорт | Закрыта | `102_multifile_generic_dto` вызывает функцию через именованный реэкспорт с alias и выводит `2:ONE,TWO` на обеих целях. |
| P2, кратчайшая десятичная запись | Закрыта по проверенной выборке | `r1_shortest` даёт `5e-324\|1000000000000000100`. `rev_format` совпала. 199 958 конечных значений, включая первые 99 999 положительных субнормальных и псевдослучайные битовые представления с seed 13, совпали с Node. |
| P2, сообщение переполнения `intMul` | Закрыта | Оригинальная `r1_int` совпала целиком, включая `IntOverflow: 4611686014132420600`. |
| P2, `includes(NaN)` | Закрыта | `r1_nan` и штатная `91` различают `includes` и `indexOf`. Знаковый ноль проверен отдельным вызовом JVM-helper и Node. Для массива `[-0]` аргумент `+0` даёт `includes=true` и `indexOf=0` на обеих целях. |
| P2, одноимённые файлы в картах JVM | Закрыта | Две карты реального эмиттера и два сконструированных кадра `CalcLogicKt.run` разрешились в `a/calc.ts:2:3` и `b/calc.ts:2:3`. |
| P2, очистка `57/58`, выжившие M6/M8 | Закрыта по исходному критерию | `57` наблюдает `start,finally` после отмены, `58` читает `ranFinally` и подтверждает ветку предварительной отмены. В `58` `delay` за пределами этой ветки. Повторы старых M6/M8 убиты. |
| P2, `import { type T }` во frontend | Закрыта | CLI принял экран с `import { type T as Props }`, где `T` — класс, используемый только как тип. `packages/frontend/src/index.ts:451`. |

## 2. Находки

| ID | Важность и статус | Место | Сценарий и свидетельство | Критерий исправления |
| --- | --- | --- | --- | --- |
| F1 | P0 · ПОДТВЕРЖДЕНО | `packages/logic/src/emit-kotlin.ts:19` | Оба допустимых имени `$_` и `__d_` превращаются в `__d__`. `rev_names` даёт `1\|2` в Node, Kotlin сообщает `Conflicting declarations` на строках 10 и 11 сгенерированного файла. | Взаимно однозначное отображение допустимых идентификаторов, включая уже похожие на escape-последовательности. |
| F2 | P1 · ПОДТВЕРЖДЕНО | `packages/runtime-web/src/logic.ts:187`, `packages/runtime-logic/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt:448,531,564` | В `rev_saved_error` уже установленный `try/catch` вокруг `await p` не удерживает ошибку в логике приложения. Node повторно бросает `Error: boom` из микрозадачи, JVM завершает owner scope с `KilnThrownException: boom`. `rev_settled_error` воспроизводит сбой отдельно на обеих целях, хотя `allSettled` должен дать `rejected,fulfilled`. Отдельный `rev_all_error` уходит из области JVM с тем же исключением. | Сохранённое отклонение доступно через `await`, `all` и `allSettled`. Обработанная ошибка не прерывает владельца и процесс. |
| F3 | P1 · ПОДТВЕРЖДЕНО | `packages/runtime-web/src/logic.ts:198,205`, `packages/runtime-logic/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt:531,543` | После победы быстрой задачи в `rev_race` JS дописывает `slow:late\|slow:finally`, JVM выполняет только `slow:finally`. При отклонении `all` в `rev_all_error` Node записывает `slow:start\|boom\|slow:late\|slow:finally`. В JS используются нативные комбинаторы без отмены, тестовые `78/79` наблюдают ошибку/победителя и пропускают эффект проигравшего. | Наблюдаемая отмена проигравших `race` и ещё работающих задач при отклонении `all` на обеих целях по критерию KILN-06b. Проверка отдельно наблюдает эффект после ожидания и `finally` с разнесёнными моментами завершения. |
| F4 | P1 · ПОДТВЕРЖДЕНО | `packages/logic/src/emit-js.ts:371`, `packages/logic/src/emit-kotlin.ts:724,1004` | В `rev_map_abort` нативный `Array.map` передаёт индекс на место скрытого сигнала однопараметрического async-колбэка. JS падает с `signal?.addEventListener is not a function`. Kotlin для того же входа выдаёт `'return' is prohibited here` в сгенерированном блоке. Одноимённые прямые async-вызовы через два уровня в `rev_nested_abort` проходят, поэтому общий успех протяжки из одного сценария не следует. | Колбэк получает контекст отмены и заявленные параметры, обе цели исполняют `finally` и не публикуют поздний эффект. |
| F5 | P1 · ПОДТВЕРЖДЕНО | `packages/runtime-logic/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt:432`, `packages/logic/src/emit-kotlin.ts:584` | Один дочерний промис с `await delay(0)` пишет `start\|caller\|resume` в Node и `start\|resume\|caller` в JVM. `delay(0)` в Kotlin не приостанавливает, вызов builtin обходится без `yield`. В сценарии нет нескольких одновременно завершившихся промисов. | Для одного промиса с `await delay(0)` сохранить наблюдаемое продолжение после возврата вызывающему или явно определить этот случай в договоре. |
| F6 | P2 · ПОДТВЕРЖДЕНО | `packages/logic/src/emit-js.ts:384–387,430–432` | Карта по `SourceMap.findEntry` для верхнего `await delay(1)` ведёт в `3:3`. Проверка после `await delay(2)` внутри arrow ведёт в `4:3` внешнего `await withAbort`, ожидается `5:5`. Строки временно извлекаются из общего буфера, позиция вложенной проверки теряется. | Каждая добавленная проверка указывает на свой `await`, включая тела многострочных колбэков. |
| F7 | P2 · ПОДТВЕРЖДЕНО | `packages/logic/src/analyzer.ts:2362` | `const window = {Date: 3}; return window.Date;` отвергается с `KLOG0013` в `1:66` при пустых TS-диагностиках. Проверка текстовая и захватывает локальный объект. | Ограничение действует только на глобальный символ. |
| F8 | P2 · ПОДТВЕРЖДЕНО | `packages/logic/src/analyzer.ts:1338` | `case 0: try { return 1; } finally { } default: return 2;` получает `KLOG0014` в `1:54`. Выход через `try/finally` гарантирован. | Диагностировать достижимое падение в следующий case, сохранить допустимые гарантированные выходы. |
| F9 | P2 · ПОДТВЕРЖДЕНО | `packages/runtime-logic/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt:254,714` | Node следует 32-битной нормализации аргумента: `"abc".split("", 4294967296).length` даёт 0, `Number.parseInt("11", 18446744073709551616)` даёт 11. JVM ограничивает/насыщает преобразование и выдаёт `3\|NaN` в `rev_uint32`. Обычный лимит и шестнадцатеричный префикс прошли. | Преобразования лимита и radix совпадают с JS во всём принимаемом диапазоне `number`. |
| F10 | P2 · ПОДТВЕРЖДЕНО | `packages/logic/src/analyzer.ts:962,1025`, `docs/dev/logic.md:13` | В `rev_default` деструктуризация с default даёт `d\|d` в обеих целях при явных `undefined` и `null`, тогда как TS/JS даёт `d\|null`. Nullish lowering отражён в таблице документации, следовательно это документированное отклонение профиля. | Для JS-семантики, требуемой проверкой задания, default применяется только при отсутствии значения. Если nullish-семантика профиля намеренная, зафиксировать это решение на уровне контракта и привести ожидание приёмки в соответствие. |
| F11 | P2 · ПОДТВЕРЖДЕНО | `packages/runtime-logic/build.gradle.kts:23`, `packages/logic/test/generate-diff.ts:4` | После временной вставки `throw` в вызываемый `packages/ir/src/index.ts:compareText` Gradle оставил `generateLogicDiffSources UP-TO-DATE`, прямой вызов используемого Node-генератора упал с меткой пробы. Дифференциальный прогон защищён `--rerun-tasks`, стандартный Gradle-путь может использовать устаревшие исходники. | Инвалидировать генерацию при изменении её исполняемых входов за пределами `logic/src` и `logic/test`. |

## 3. Прогоны

Время в миллисекундах, wall clock. Команды проверок выполнялись из корня worktree.

| Команда | Exit | Время | Результат |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 139 | Lockfile принят. |
| `pnpm typecheck` | 0 | 86 | Checker прошёл. |
| `pnpm test` | 0 | 3653 | Штатные тесты прошли. |
| `pnpm --dir packages/logic run test:diff` | 0 | 22120 | 134/61, Node/JVM, golden и трасса стека. |
| `pnpm --dir packages/logic run test:diff` | 0 | 17149 | Повтор после восстановления всех мутаций и коммита проб. |
| `./gradlew -p packages/runtime-logic test --no-daemon` | 0 | 4591 | JVM-сборка и тесты прошли. |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 33807 | Сборка и тесты прошли. |
| `./gradlew -p packages/gradle-plugin test --no-daemon` | 0 | 75458 | Сборка и тесты прошли. |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 3065 | Браузерные контракты прошли. |
| `node packages/logic/test/review-kiln-06-r1.mjs` | 1 | 676 | Все 14 выполнились. Расходится только историческое ожидание `r1_late_abort`, выход теперь `start\|finally`. |
| `node packages/logic/test/review-kiln-06b-r1.mjs --diagnostics` | 0 | 235 | Печать фактических диагностик, включая F7/F8. |
| `node packages/logic/test/review-kiln-06b-r1.mjs --map` | 0 | 161 | Печать фактических координат, включая F6. |
| `node packages/logic/test/review-kiln-06b-r1.mjs --r1-maps` | 0 | 149 | Два одноимённых JVM-файла разрешены. |
| `node packages/logic/test/review-kiln-06b-r1.mjs --node delay_zero` | 0 | 167 | `start\|caller\|resume`. |
| `node packages/logic/test/review-kiln-06b-r1.mjs --node default` | 1 | 183 | `d\|d`. |
| `node packages/logic/test/review-kiln-06b-r1.mjs --node names` | 0 | 174 | `1\|2`. |
| `node packages/cli/bin/kiln.mjs build --config /tmp/kiln06br1/basic/kiln.config.json --target compose --out /tmp/kiln06br1/basic/out` | 0 / 1 | 246 / 244 | Чистый type specifier принят. Добавленный alias на npm-реэкспорт отклонён с `KLOG0011`. |
| `./gradlew -p packages/runtime-logic dependencies --configuration testRuntimeClasspath --no-daemon` | 0 | 3465 | Зависимости pure JVM. |
| `./gradlew -p packages/runtime-logic generateLogicDiffSources --no-daemon` | 0 / 0 | 3949 / 3522 | До временной правки зависимого IR и после неё. Второй прогон UP-TO-DATE. |
| `node packages/logic/test/generate-diff.ts --kt-out /tmp/kiln06br1/manual-kt` | 1 | 148 | После той же временной правки выброшен `review_invalidation_probe`. |
| `python3 tools/check-spec.py` | 0 | 122 | 96 CSS-свойств, 22 CSS-фикстуры, 52 диагностики, 18 сценариев фокуса. |
| `python3 tools/check-privacy.py` | 0 | 552 | 0 совпадений в дереве с добавленным отчётом. |

Независимые [фикстуры](../../packages/logic/test/review-kiln-06b-r1.mjs) запускаются с `--node <id>` по одной, поскольку часть воспроизводит завершение процесса. Для JVM `--append <id...>` печатает добавление в `fixtures-positive.ts`. Для повтора оригинальных 14 взять `--append common` и `--append names` из скрипта первого раунда, заменить одноимённые штатные элементы и изменить старое ожидание `r1_late_abort` на `start|finally`. JVM-команда ниже запускалась с отдельным буквальным каталогом вывода в каждой строке. После прогонов временные изменения восстановлены.

| Команда | Exit | Время |
| --- | ---: | ---: |
| `./gradlew -p packages/runtime-logic test --tests app.kiln.logic.LogicDifferentialTest -Dkiln.logic.diff.out=/tmp/kiln06br1/replay --no-daemon` | 0 | 7430 |
| `./gradlew -p packages/runtime-logic test --tests app.kiln.logic.LogicDifferentialTest -Dkiln.logic.diff.out=/tmp/kiln06br1/edges --no-daemon` | 1 | 9032 |
| `./gradlew -p packages/runtime-logic test --tests app.kiln.logic.LogicDifferentialTest -Dkiln.logic.diff.out=/tmp/kiln06br1/saved --no-daemon` | 1 | 8413 |
| `./gradlew -p packages/runtime-logic test --tests app.kiln.logic.LogicDifferentialTest -Dkiln.logic.diff.out=/tmp/kiln06br1/map --no-daemon` | 1 | 6576 |
| `./gradlew -p packages/runtime-logic test --tests app.kiln.logic.LogicDifferentialTest -Dkiln.logic.diff.out=/tmp/kiln06br1/names --no-daemon` | 1 | 6936 |
| `./gradlew -p packages/runtime-logic test --tests app.kiln.logic.LogicDifferentialTest -Dkiln.logic.diff.out=/tmp/kiln06br1/zero --no-daemon` | 1 | 11759 |
| `./gradlew -p packages/runtime-logic test --tests app.kiln.logic.LogicDifferentialTest -Dkiln.logic.diff.out=/tmp/kiln06br1/settled --no-daemon` | 1 | 9772 |
| `./gradlew -p packages/runtime-logic test --tests app.kiln.logic.LogicDifferentialTest -Dkiln.logic.diff.out=/tmp/kiln06br1/all --no-daemon` | 1 | 10196 |

## 4. Мутации

JVM — `./gradlew -p packages/runtime-logic test --tests app.kiln.logic.LogicDifferentialTest --no-daemon`. JS — `node --test packages/logic/test/differential.test.ts`. Мутации применялись по одной к штатному набору без добавления новых фикстур.

| № | Изменение | Прогон | Exit | Время | Свидетельство |
| --- | --- | --- | ---: | ---: | --- |
| M1 | В `emit-kotlin.ts` заменить optional `?.getOrNull` на `?.get` | JVM | 1 | 10379 | Убита. Повтор M6 первого раунда, `r1_optional_index_oob` выходит за границу. |
| M2 | В `kilnMathRound` вернуть `+0.0` для `[-0.5, 0)` | JVM | 1 | 11318 | Убита. Повтор M8 первого раунда, `r1_round` наблюдает знак через деление. |
| M3 | `kilnLaunchDeferred` с `CoroutineStart.DEFAULT` | JVM | 1 | 10660 | Убита JVM-дифференциальным тестом. |
| M4 | Убрать скрытый сигнал из JS-вызова `delay` | JS | 1 | 2141 | Убита `118_async_owner_cancel_unawaited`. |
| M5 | Удалить lowercase левого операнда в `kilnLocaleCompare` | JS | 0 | 2107 | **Выжила.** `"B".localeCompare("a")` на нормальном helper даёт +1, мутант даёт −1. Штатной `86` не хватает прямой проверки обоих направлений. |
| M6 | Отключить повторный выброс ошибки из `kilnDeferred` | JS | 0 | 2122 | **Выжила.** Штатный набор не наблюдает обработку сохранённого отклонения. С выключенной веткой `node packages/logic/test/review-kiln-06b-r1.mjs --node saved_error` возвращает `boom` из обработчика, exit 0 за 162 мс. |
| M7 | Отключить проверку непустого fallthrough | JS | 1 | 1609 | Убита `36_switch_fallthrough`. |
| M8 | Отключить отмену проигравших сохранённых `Deferred` в `kilnPromiseRaceDeferred` | JVM | 0 | 10583 | **Выжила.** Нужна проверка позднего эффекта сохранённого проигравшего, как в `rev_race`. |

## 5. Честность отчёта автора

- **134/61 и golden подтверждены.** Длины массивов проверены независимо. В JVM исполняются артефакты, сгенерированные из этих входов. Успех относится к наблюдениям штатных фикстур.
- **«Отмена проигравших» и «все пользовательские async-функции» — заявленная полнота не достигнута.** `78/79` проверяют только возврат ошибки и победителя. `rev_race` и `rev_map_abort` воспроизводят наблюдаемое поведение, отсутствующее в штатных проверках.
- **8 авторских мутаций перечислены.** Исторические точные патчи и первичные журналы отсутствуют в диффе. Повторены две ранее выжившие мутации из R1 и выполнены шесть других проверок из таблицы выше. Авторская M7 воспроизведена в варианте с удалением обоих вызовов lowercase. Команда `node --test packages/logic/test/differential.test.ts` завершилась с exit 1 за 2145 мс на `86_str_case_root_and_locale_compare`. Односторонняя M5 в нашем наборе пережила прогон.
- **Десять адаптаций Plasma имеют соответствия в читаемом дереве, срез `1b6beb90`.** `105` — `CatalogFeed.kt:423–427`, `106–108` — `HomeRows.kt:14,31,51`, `109` — `ProgressPolicy.kt:42,61`, `110` — `UpNext.kt:54` и `orderContinue`, `111` — `WatchStates.kt:110–128`, `112` — `WatchNextSelection.kt:10–48`, `113` — `CatalogFeed.kt:142–146,401–406` и загрузка в `HomePageCache.kt`, `114` — `HomeRowHold.kt:52,82` и `FocusHeld.kt:29`. Это адаптации с синтетическими входами. Например, в `112` лимит 5 против 10 в дереве Plasma, опущены слоты upcoming. В `114` опущены исчезновение ряда и принудительная публикация. Эти фикстуры подтверждают переносимость отдельных путей, полной проверки паритета поведения Home не было.

## 6. Вопросы и границы

- Нужна развязка для F10, поскольку описание lowering и критерий JS-семантики дают разные ожидаемые результаты для явного `null`.
- Вне объёма — `fetch`, TanStack Query, мосты, TSX-интеграция и аппаратная приёмка. Визуальных изменений для сравнения в задаче нет. Эмулятор и ТВ не использовались.
- Не выполнялись полный перебор `Double` и Unicode, отдельные многопоточные стресс-тесты отмены или повтор всех исторических авторских мутаций.
