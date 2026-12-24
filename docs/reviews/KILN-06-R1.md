# KILN-06-R1 — независимое ревью компилятора логики

**Вердикт — merge после правок.** В разделе 2 есть блокирующие расхождения между Node и JVM, а допустимый идентификатор ломает компиляцию Kotlin. Ревью относится к слиянию `546bb41` и диффу к его первому родителю.

## 1. Критерии приёмки

| Критерий | Статус | Свидетельство |
| --- | --- | --- |
| Стенд действительно дифференциальный | Выполнено | `packages/logic/test/differential.test.ts:49,89` вызывает генератор и запускает JVM с `--rerun-tasks`. Gradle свежим `Exec` пишет в `build/generated/logic-diff` и подключает результат к компиляции тестов (`packages/runtime-compose/build.gradle.kts:66,79`). Подмена входных TS дала новые значения и ошибку компиляции на JVM. |
| Профиль, позиции, UTF-16 | Частично | 35 штатных негативных примеров прошли. Дополнительные `this` в стрелке, двойной `as`, `?.…!`, `==` в шаблоне, coercion в `+`, импорт/реэкспорт npm и union в generic отвергнуты. Диагностика `==` после эмодзи точно в UTF-16 колонке 61. Остались обходы и ложные допуски из раздела 2. |
| Числа | Частично | Базовый `String(number)`, знак `%`, `NaN` в прямом сравнении, пограничные `Int` и деление на ноль проверены. Расходятся четыре сценария из раздела 2. |
| Async, отмена и ошибки | Частично | Штатные тесты runtime проверяют обе стороны и проброс отмены (`KilnLogicRuntimeTest.kt:49–78`). В независимом примере `finally` выполняется на обеих целях, `catch` отмену не глотает. Поздний эффект и порядок запуска различаются. |
| Эмиттеры | Частично | `sealed/when`, `copy` с переопределением после spread, циклические замыкания, стабильный `sort`, порядок `Map/Set` и сохранение falsy прошли независимые пробы. Компаратор `a < b` отвергнут TS2345, `NaN` как числовой результат сохраняет порядок. |
| Карты | Частично | Реальный JVM stack trace штатно ведёт в `stack_probe.ts:3:5`. Повторные сборки CLI дали одинаковые байты карт, поля пути относительные. Для совпадающих имён Kotlin-файлов resolver выбирает чужую карту. |
| CLI, Gradle, Vite | Выполнено для изменения и удаления модуля | С исходником из `logic` CLI/Gradle/Vite dev выдали 101, после правки 202, после удаления из списка и с диска удалили выходы. Gradle дал `UP-TO-DATE` на повторе, `FROM-CACHE` при возврате входа. CLI-выходы до правки и после восстановления побайтно совпали на обеих целях. |
| Лицензии и зависимости | Выполнено для этого репозитория | `pnpm -r why` пуст для `typescript` и `lightningcss`. Версия `kotlinx-coroutines-core:1.11.0` в `packages/runtime-compose/build.gradle.kts:25` и в локальных метаданных артефакта, POM указывает Apache-2.0. |

## 2. Находки

| Важность | Статус | Место | Сценарий и свидетельство | Критерий исправления |
| --- | --- | --- | --- | --- |
| P0 | ПОДТВЕРЖДЕНО | `packages/logic/src/emit-kotlin.ts:19` | `r1_names` проходит профиль и выдаёт `1\|2\|3\|4\|5\|6\|7` в Node. Kotlin экранирует `val/when/object/fun/is`, но генерирует `val $x` и обращение к `$x` без экранирования. `compileDebugUnitTestKotlin` падает с `Expecting property name or receiver type`. `in` — синтаксическое ключевое слово самого TS. | Допустимые TS-имена компилируются, одновременно присутствующие `$x` и `_x` сохраняют отдельные связывания. |
| P1 | ПОДТВЕРЖДЕНО | `packages/logic/src/analyzer.ts:290,347,460` | `globalThis.Date.parse("2000-01-01")` в теле типизированной функции обходит проверку прямого `Date` и переполняет стек `RangeError` в цепочке `registerRecord/resolveType/resolveUnionType`. `const D = Date` завершается с `KLOG0013`. | Запрещённый глобальный доступ завершается диагностикой с позицией без падения анализатора. |
| P1 | ПОДТВЕРЖДЕНО | `packages/logic/src/analyzer.ts:1906,2066` | Прямой npm-импорт и alias `@renamed` в `node_modules` дают `KLOG0011`. Alias `@rel` в локальный `vendor/api.d.ts`, где объявлен реэкспорт из того же npm-пакета, проходит без диагностик. CLI сообщает успех, хотя JS импортирует отсутствующий `@rel.mjs`, а Kotlin ссылается на отсутствующий package и вызывает неопределённый `f`. | Происхождение запрещённой зависимости проверяется через локальный декларативный реэкспорт. У успешно собранного выходного модуля есть разрешимые импорты. |
| P1 | ПОДТВЕРЖДЕНО | `packages/runtime-web/src/logic.ts:114,126` и `packages/runtime-compose/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt:299,309` | `r1_late_abort` отменяет `withAbort`, пока callback ждёт `delay(60)` без своего сигнала. Внешний результат отменён, но Node продолжает callback и пишет `start\|late\|finally`, JVM пишет `start\|finally`. Защита `settled` в JS защищает результат промиса, сохранённый callback продолжает выполнять эффекты. | Единый договор о прекращении callback и публикации после abort. Тест независимо наблюдает позднюю запись, `finally` и результат. |
| P1 | ПОДТВЕРЖДЕНО | `packages/logic/src/emit-kotlin.ts:391,434` | `r1_microtasks` хранит промис от `step`. Node выходит с `start\|caller\|resume`, JVM с `caller\|start\|resume`. `async {…}` откладывает старт, непосредственный вызов `suspend` может пройти без уступки. Раздел 3 исследования предлагал запретить eager Promise, но профиль компилятора принимает программу, док `docs/dev/logic.md` описывает понижение сохранённого Promise. | Принятые программы сохраняют наблюдаемый порядок. Договор профиля явно определяет допустимые асинхронные формы. |
| P1 | ПОДТВЕРЖДЕНО | `packages/runtime-compose/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt:174` | `r1_round`. JVM с `floor(v + 0.5)` округляет `0.49999999999999994` в `1` и `4503599627370497` в `4503599627370498`. Node возвращает соответственно `0` и `4503599627370497`. Обычные половины и `-0` прошли. | Совпадение с JS на половинах, соседних представимых значениях и больших нечётных целых. |
| P1 | ПОДТВЕРЖДЕНО | `packages/logic/src/analyzer.ts:768` и `packages/logic/src/emit-kotlin.ts:704` | `switch(x){case 1:n+=1; case 2:n+=2;break;}` принят без диагностик. Для `x=1` JS проходит обе ветки и возвращает `3`. Сгенерированный `when` выполняет одну ветку и возвращает `1`. | Запрет fallthrough из раздела 3 профиля диагностируется или понижение сохраняет все выполняемые ветки. |
| P1 | ПОДТВЕРЖДЕНО | `packages/logic/src/analyzer.ts:2062` | `export { twice as double } from "./base";` принят с пустым списком диагностик. Эмиттер JS возвращает пустой модуль, Kotlin — только заголовок и импорты. Перепроверено с реально присутствующей `base.ts` с функцией `twice`. | Поддерживаемый публичный реэкспорт доступен на обеих целях или компилятор отклоняет форму. |
| P2 | ПОДТВЕРЖДЕНО | `packages/runtime-compose/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt:118` | `r1_shortest`. `String(5e-324)` в Node даёт `5e-324`, JVM форматирует `4.9e-324`. `BigDecimal` подстраивает форму исходного `Double.toString()`, выбор минимальной JS-записи остаётся JVM-зависимым. | Для конечных значений Double кратчайшая десятичная запись совпадает с JS. |
| P2 | ПОДТВЕРЖДЕНО | `packages/runtime-compose/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt:77` | `r1_int`. Переполнение `2147483647 × 2147483647` ловят обе цели, но доступный приложению `errorMessage(e)` содержит `4611686014132420600` в Node и `4611686014132420609` на JVM. Сложение и вычитание с переполнением, `MIN/-1`, `/0`, дробный ввод и `intToNumber` дали одинаковые результаты. | Категория и наблюдаемое сообщение ошибки одинаковы для всех поддерживаемых `Int`-операций. |
| P2 | ПОДТВЕРЖДЕНО | `packages/logic/src/emit-kotlin.ts:485` | `r1_nan`. `[n].includes(n)` при `n=0/0` даёт `true` в Node и `false` на JVM. JVM применяет одну функцию сравнения для `includes` и `indexOf`, хотя `indexOf` с `NaN` корректно даёт `-1`. | `includes` и `indexOf` проходят раздельные тесты с `NaN` и знаковым нулём. |
| P2 | ПОДТВЕРЖДЕНО | `packages/logic/src/source-map.ts:116` | Для `a/calc.ts` и `b/calc.ts` эмиттер выдаёт два `CalcLogic.kt` в разных package. На двух кадрах формы JVM resolver направил обе строки в `b/calc.ts:3:34`, хотя имена классов различались. Проба использовала карты реального эмиттера и сконструированные JVM-кадры. | Оба кадра разрешаются по полным именам классов в свой TS-файл. |
| P2 | ПОДТВЕРЖДЕНО | `packages/logic/test/fixtures-positive.ts:960,996,1005` и `packages/logic/test/differential.test.ts:66` | В `57` обе стороны сводят отмену к `__CANCELLED__` и не наблюдают журнал. В `58` `ranFinally` присваивается без чтения. Результаты подтверждают проброс отмены и флаг предварительной отмены, а факт очистки доказывает отдельный наблюдаемый эффект в `59`. Мутации M6 и M8 обнаружили дополнительные пробелы покрытия. | Тесты независимо наблюдают очистку при отмене, границу optional-индекса и знак результата `Math.round(-0.5)`. |
| P2 | ПОДТВЕРЖДЕНО | `packages/frontend/src/index.ts:448` | Экран использует класс `T` только как тип. CLI с `import type { T } from "./model"` выходит 0, с эквивалентным `import { type T } from "./model"` выходит 1 с `model.ts:1:1 KLOG0001`. | Смешанный импорт обрабатывается по specifier; чисто типовой импорт не включает модуль в граф значений. |

## 3. Независимые фикстуры

Исходники и ожидаемые результаты сохранены в [review-kiln-06-r1.mjs](../../packages/logic/test/review-kiln-06-r1.mjs). Node выполнил 14/14; на JVM 13 были сгенерированы и исполнены одним пакетом, `r1_names` отдельно дошла до компилятора JVM. Для повторения прогона JVM нужно сохранить `fixtures-positive.ts`, дописать результат `node packages/logic/test/review-kiln-06-r1.mjs --append common`, выполнить команду `jvm-common`, восстановить файл и повторить для `--append names`. Каталог вывода JVM задаёт `-Dkiln.logic.diff.out`, результат конкретного запуска лежит в `jvm-results.json`.

| Фикстура | Результат |
| --- | --- |
| `r1_format` | `1e21`, `1e-7`, `-0`, `NaN`, `0.1+0.2` и округлённое большое целое совпали. |
| `r1_shortest` | `5e-324` на Node, `4.9e-324` на JVM. |
| `r1_round` | Знак `%`, две половины и отрицательный ноль совпали. Два пограничных значения разошлись, см. раздел 2. |
| `r1_nan` | `===`, `!==`, `<` и `indexOf` совпали; `includes` расходится. |
| `r1_int` | Ошибки переполнения и деления на ноль пойманы на обеих целях; расходится сообщение умножения. |
| `r1_spread` | `1\|5` после spread с override. Обратный overwrite известного поля отдельно отвергнут TS2783. |
| `r1_bindings` | `10\|12\|14` через лексические привязки вложенного `let` и индекса цикла. |
| `r1_sort` | `a1\|a2\|b1\|b2` с отрицательной дробью и `NaN` компаратора. |
| `r1_collections` | `b2a3xy` после удаления и повторной вставки. |
| `r1_nullish` | `0\|\|false`. |
| `r1_microtasks` | `start\|caller\|resume` против `caller\|start\|resume`. Проверка `.then` отдельно отвергнута диагностиками недопустимых типов. |
| `r1_late_abort` | `start\|late\|finally` против `start\|finally`. |
| `r1_names` | Node вернул все семь значений, Kotlin не компилируется. |
| `r1_sealed` | `2\|b` через обе ветки `sealed/when`. |

## 4. Мутации

Вносились по одной в исходник, проверялись на авторских тестах и откатывались. `M5` и `M7` уронили `LogicDifferentialTest.allDifferentialFixturesMatchExpectedOnJvm`. Результаты запусков приведены ниже.

| № | Изменение | Результат |
| --- | --- | --- |
| M1 | JS-эмиттер, `??` → `\|\|` | Убита `22_null_coalesce_falsy_preserved`. |
| M2 | JS-эмиттер, распространять пустой объект вместо исходного spread | Убита `19_rec_spread`. |
| M3 | JS-рантайм, `floor` вместо `trunc` при `intDiv` | Убита `08_int_basic` и тестом `checks Int32 range and overflow`. |
| M4 | JS-рантайм, инвертировать условие очистки `withScopeAbort` | Убита `60_async_with_scope_abort` и тестом отмены рантайма. |
| M5 | Kotlin-эмиттер, убрать переопределения из `copy` | Убита `19_rec_spread` и `20_rec_nested`. |
| M6 | Kotlin-эмиттер, `?.get` вместо `?.getOrNull` | **Выжила**. Существующие проверки не отличают доступ за границей непустого массива. |
| M7 | Kotlin-рантайм, не нормализовать ключ при `Map.set` | Убита `38_map_ops_and_neg_zero`. |
| M8 | Kotlin-рантайм, вернуть `+0` вместо `-0` в `Math.round` | **Выжила**. Существенное различие наблюдается через `1 / Math.round(-0.5)` в `r1_round`. |

## 5. Честность отчёта и оценка

- **62/35 подтверждено.** Фактические длины массивов 62 и 35, штатный прогон сравнивает исполненный сгенерированный JS с JVM. Прямое исполнение исходного TS в Node с подстановкой рантайма совпало с ожиданиями на 61 из 62: `57` ловит родную JS-отмену и возвращает `false:start,caught-should-not-run,finally`, Kiln намеренно пробрасывает её. У `59` прямой Node также наблюдает необработанное отклонение отмены, которое сгенерированный `kilnDeferred` обрабатывает. Штатные ожидания сравнивают именно семантику Kiln.
- **Фиктивных `run()`, где тело обеих целей сводится к безусловной печати ожидаемой строки, при просмотре не обнаружено.** Два случая с ненаблюдаемой очисткой описаны в разделе 2. Негативные фикстуры имеют заявленные ожидания для `KLOG0001`–`KLOG0017`; отдельное ожидаемое `KLOG0018` в 35 случаях отсутствует.
- **Семь авторских мутаций заявлены.** В таблице семь отдельных строк `M1–M6b`. Точные патчи и логи отсутствуют в диффе; исторические семь прогонов независимо не воспроизводились. Восемь новых измерений дали шесть убитых и две выжившие мутации.
- **6–9 человеко-недель — сумма авторских трёх диапазонов.** У неё отсутствует резерв на подтверждённые дефекты ядра и повторное сравнение с Plasma. Моя предварительная оценка для того же объёма — **8–13 человеко-недель**, включая 2–4 на закрытие подтверждённых дефектов профиля, чисел, отмены и регрессий поверх 6–9. Сужать диапазон имеет смысл после первого вертикального сценария Home с DTO и отменой в обеих целях.

## 6. Вопросы и границы

- Какой договор по сохранённым Promise, `await` и поздним эффектам должен действовать перед KILN-07? Текущие реализации по-разному исполняют уже принятый профиль.
- Вне объёма были обвязка `fetch`/TanStack Query/портов, UI-понижение KILN-08, визуальная и аппаратная приёмка. Эмулятор и телевизоры не использовались.
- Штатный Gradle TestKit проверил переносимость кеша на копиях своего проекта. Проверка с модулем логики показала попадание в кеш в одном рабочем дереве. Vite dev проверялся по изменениям и исчезновению сгенерированных файлов без выполнения логики из TSX в браузере. Специально сконструированные межпоточные гонки внутри Kotlin `AbortSignal`, полный перебор чисел и политика зависимостей в репозитории Plasma не проверялись.

## 7. Прогоны

Время — wall clock в миллисекундах. Команды на строках M1–M8 выполнены с соответствующей временной мутацией. Скрипты в рабочем каталоге `/tmp` служили для независимых прогонов и сбора результатов. Постоянные TS-фикстуры находятся в репозитории.

| Прогон | Команда | Exit | Время |
| --- | --- | ---: | ---: |
| install | `pnpm install --frozen-lockfile` | 0 | 110 ms |
| type | `pnpm typecheck` | 0 | 174 ms |
| test | `pnpm test` | 0 | 5434 ms |
| diff | `pnpm --dir packages/logic run test:diff` | 0 | 27314 ms |
| runtime | `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 26414 ms |
| plugin | `./gradlew -p packages/gradle-plugin test --no-daemon` | 143 | 442034 ms |
| plugin-retry | `env GRADLE_RO_DEP_CACHE=$HOME/.gradle/caches ./gradlew -p packages/gradle-plugin test --no-daemon --offline` | 1 | 2723 ms |
| plugin-retry-copy | `env GRADLE_RO_DEP_CACHE=/tmp/kiln-r1.05Ya1m/readonly ./gradlew -p packages/gradle-plugin test --no-daemon --offline` | 0 | 22332 ms |
| contracts | `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 4389 ms |
| committed-probes | `node packages/logic/test/review-kiln-06-r1.mjs` | 0 | 732 ms |
| jvm-common | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.logic.LogicDifferentialTest -Dkiln.logic.diff.out=/tmp/kiln-r1.05Ya1m/common --no-daemon` | 1 | 8510 ms |
| jvm-names | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.logic.LogicDifferentialTest -Dkiln.logic.diff.out=/tmp/kiln-r1.05Ya1m/names --no-daemon` | 1 | 7013 ms |
| diff-final | `pnpm --dir packages/logic run test:diff` | 0 | 15039 ms |
| native | `node /tmp/kiln-r1.05Ya1m/native.mjs` | 0 | 140 ms |
| profile | `node /tmp/kiln-r1.05Ya1m/profile.mjs` | 1 | 55194 ms |
| profile-other | `timeout 30s node /tmp/kiln-r1.05Ya1m/profile.mjs` | 0 | 8900 ms |
| type-only | `node /tmp/kiln-r1.05Ya1m/type-only.mjs` | 0 | 507 ms |
| npm-alias-attempt | `node /tmp/kiln-r1.05Ya1m/npm-alias.mjs` | 1 | 21 ms |
| npm-alias | `node /tmp/kiln-r1.05Ya1m/npm-alias.mjs` | 0 | 1280 ms |
| maps | `node /tmp/kiln-r1.05Ya1m/maps.mjs` | 0 | 166 ms |
| ts-why | `pnpm -r why typescript` | 0 | 244 ms |
| css-why | `pnpm -r why lightningcss` | 0 | 35 ms |
| M1 | `node --test packages/logic/test/differential.test.ts packages/runtime-web/test/logic.test.ts` | 1 | 1152 ms |
| M2 | `node --test packages/logic/test/differential.test.ts packages/runtime-web/test/logic.test.ts` | 1 | 1071 ms |
| M3 | `node --test packages/logic/test/differential.test.ts packages/runtime-web/test/logic.test.ts` | 1 | 1044 ms |
| M4 | `node --test packages/logic/test/differential.test.ts packages/runtime-web/test/logic.test.ts` | 1 | 1061 ms |
| M5 | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.logic.* --no-daemon` | 1 | 8828 ms |
| M6 | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.logic.* --no-daemon` | 0 | 8476 ms |
| M7 | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.logic.* --no-daemon` | 1 | 9125 ms |
| M8 | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.logic.* --no-daemon` | 0 | 8363 ms |
| integration-attempt1 | `bash /tmp/kiln-r1.05Ya1m/integration` | 2 | 17300 ms |
| integration-attempt2 | `bash /tmp/kiln-r1.05Ya1m/integration` | 2 | 12040 ms |
| integration | `bash /tmp/kiln-r1.05Ya1m/integration` | 0 | 34622 ms |
| spec | `python3 tools/check-spec.py` | 0 | 102 ms |

- Gradle Compose прошёл весь штатный набор. Первый Gradle TestKit прерван после 442 секунд ожидания HTTP HEAD внутри разрешения метаданных. Первая offline-попытка встретила конфликт блокировки общего кеша. При последней попытке nested TestKit переведён в offline временным init-скриптом, read-only cache скопирован отдельно. Два теста прошли.
- Первые две интеграционные попытки завершились на путях проверочной обвязки. Итоговый прогон CLI и Gradle завершился с exit 0 во всех пяти фазах. Vite dev был запущен через `node /tmp/kiln-r1.05Ya1m/vite.mjs`, успешно пересобрал вывод на изменении и удалении.
- JVM-пакет `common` вышел 1 из-за шести расхождений с Node, `names` — из-за синтаксической ошибки Kotlin. После отката повторный `test:diff` прошёл.
- `check-spec` вернул 96 CSS-свойств, 22 CSS-фикстуры, 52 диагностики и 18 сценариев фокуса.

| Фаза интеграции | CLI DOM / Compose, мс | Gradle, мс | Gradle outcome |
| --- | ---: | ---: | --- |
| first | 247 / 256 | 6665 | `UP-TO-DATE` |
| same | 230 / 226 | 6118 | `UP-TO-DATE` |
| changed | 240 / 230 | 6361 | `SUCCESS` |
| removed | 233 / 228 | 6607 | `SUCCESS` |
| restored | 241 / 240 | 6124 | `FROM-CACHE` |

CLI в таблице вызван как `node packages/cli/bin/kiln.mjs build --target dom --config fixtures/basic/kiln.config.json --out /tmp/kiln-r1.05Ya1m/out-dom` и `node packages/cli/bin/kiln.mjs build --target compose --config fixtures/basic/kiln.config.json --out /tmp/kiln-r1.05Ya1m/out-compose`. Для каждой фазы Gradle вызван как `./gradlew -p fixtures/android-app compileKilnDebug --build-cache --no-daemon`.

`python3 tools/check-privacy.py` завершился с exit 0 за 228 мс и вывел `privacy: 0 hits`. Путь к домашнему каталогу в строке первой offline-попытки записан через `$HOME`.
