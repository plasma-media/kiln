# KILN-08a

## Приёмка

| Пункт | Результат и свидетельство |
| --- | --- |
| 1. Примитивы | Общие декларации JSX, props, children, события и ref. Фикстуры basic и contracts используют пакет типов. [Декларации](../../packages/primitives/index.d.ts) |
| 2. Компоненты | Компилятор разрешает TSX-импорты по символам. Есть типизированные props, реактивные чтения, children, статические проекции `omit` и `merge`. `Controls` вызывает импортированный `Label`, `Trace` передаёт проекцию в дочерний компонент. [Фикстуры](../../fixtures/basic/src/screens) |
| 3. Реактивность | Журналы DOM и Compose побайтно совпали по общему эталону для очереди updater-вызовов, чтений до и после flush, memo, untrack, применения эффекта и очистки владельца. [Эталон](../../packages/test-harness/ui-trace.json), [Robolectric](../../packages/runtime-compose/src/test/kotlin/app/kiln/runtime/UiTraceTest.kt), [Chromium](../../packages/test-harness/ui.mjs) |
| 4. Ветвления | `Show` с обычной и keyed-областью, `Switch`/`Match` с fallback. Журнал проверяет освобождение при смене ключа и закрытии ветки. [Эмиттер Compose](../../packages/cli/src/ui-compose.ts) |
| 5. Малые списки | Ключ по элементу, selector и позиционная область. Перемещённая строка сохраняет локальный сигнал. Статический дубль даёт `K201`, дубль данных показывает fallback. [Диагностика и карты](../../packages/cli/test/ui.test.ts) |
| 6. CSS, ввод и фокус | CSS Modules и токены, условные классы, каскад, основные layout/paint/text и переходы поддержанных Compose longhands. Прямой ввод, фокус и активация используют платформенные элементы и существующий контроллер. Одинаковый журнал смены фокуса на сгенерированном экране и проверка размера постера 299×168 по существующему golden. [Адаптер Compose](../../packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnUi.kt), [DOM-фикстура](../../fixtures/web-app/src/ui.tsx) |
| 7. Логика | Вызовы `.ts` используют существующий lowering и рантайм логики. Async-вызов отменяется при уходе владельца в Chromium и Robolectric, `finally` выполняется, запись о завершении отсутствует. [Сценарий](../../fixtures/basic/src/screens/Trace.tsx) |
| 8. Карты | Матрица LF/CRLF, кириллица, emoji, три выражения на строке и импортированный тип проверены на обеих целях. Vite-композиция карт проверена для сгенерированного модуля. При подстановке `nonexistentProperty()` Kotlin компилятор сообщил generated `27:26`, Gradle вывел `screens/Home.tsx:5:32: error K401 [compose]`. [Подключение Gradle](../../packages/gradle-plugin/src/main/kotlin/app/kiln/gradle/KilnPlugin.kt) |
| 9. Граница диалекта | `K126`, `K127`, `K128`, `K201`, `K401` зарегистрированы. Проверены динамический тег, лишний атрибут, вызов компонента как обычной функции и дубликат. [Каталог](../../spec/diagnostics.json) |
| 10. Интеграция | Kotlin и JS после Solid/Oxc сверяются с golden. Gradle и Vite компилируют все экраны basic. APK запущен на `tv36x64`, у экрана доступно имя «Kiln». [Golden](../../packages/cli/test/golden/ui) |

## Расхождения

- В Compose после `flush` чтение уже видит новое значение. Эффекты и очистка
  веток могут произойти в позже обработанном commit. В первом прогоне с записью,
  влияющей одновременно на эффект и ветку, Solid вызвал эффект внутри `flush`,
  а Compose после возврата из него. Общий сценарий проверяет каждый из этих
  переходов в своей операции. Байтное совпадение полного синхронного порядка
  при такой совмещённой записи остаётся открытым.
- CSS-компилятор выдаёт полный нормализованный CSS в DOM. В Compose текущая
  привязка покрывает геометрию, основные свойства текста и paint, переходы
  `width`, `height`, `opacity` и `background-color`. Полное покрытие paint,
  keyframes, анимированного ухода и модальной изоляции на сгенерированных
  экранах остаётся открытым. Геометрический прогон сгенерированного экрана
  сравнивает один раскрытый постер, а широкий golden сохраняется на уровне
  рантайма.
- Compose объединяет `null` и `undefined` при использовании `merge` с
  умолчанием. DOM сохраняет различие. Хост фокуса использует граф, заданный
  оболочкой приложения. Совпадение журнала подтверждено для перехода
  между двумя сгенерированными контролами, отдельно от 18 существующих
  сценариев контроллера.
- До 08b остаются виртуализация, `Loading`/`Errored`, подключение запросов,
  переводов и маршрутов к экранам, визуальная проверка Roborazzi.

## Инструменты и стенд

Node 26.15.0, pnpm 12.5.1, JDK 21, Gradle 9.9.1, Solid 2.0.6,
Solid/Oxc compiler 2.0.5, Chromium 145.0.7632.6, Robolectric SDK 35.
Лицензия тестового `@solidjs/compiler@2.0.5` сверена с `LICENSE`
установленного пакета. Проверялся только собственный эмулятор
`emulator-5580`. После smoke он остановлен.

## Прогоны

Команды выполнены из корня в окружении `fnm exec --using=26.15.0`.

| Команда | Exit | Время | Результат |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 0s |  |
| `pnpm typecheck` | 0 | 0s |  |
| `pnpm test` | 0 | 5s | 73 теста, 0 ошибок |
| `pnpm --dir packages/logic run test:diff` | 0 | 13s |  |
| `./gradlew -p packages/runtime-logic test --no-daemon` | 0 | 8s |  |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 18s | 23 теста, включая 5 проверок сгенерированного UI |
| `./gradlew -p packages/gradle-plugin test --no-daemon` | 0 | 3s |  |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | 0 | 4s | 108 случаев |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 0 | 1s | 18 сценариев |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 3s | локали, история, Back и контекст маршрута |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` | 0 | 1s | журналы, геометрия, отмена, карта Vite |
| `./gradlew -p fixtures/android-app assembleDebug` | 0 | 4s |  |
| `pnpm --dir fixtures/web-app build` | 0 | 0s |  |
| `pnpm -r why typescript` | 0 | 0s | пустой вывод |
| `pnpm -r why lightningcss` | 0 | 0s | пустой вывод |
| `python3 tools/check-spec.py` | 0 | 1s | 60 диагностик |
| `bash /tmp/kiln08a-smoke.sh` | 0 | 5s | установился APK, `Status: ok`, найдено доступное имя «Kiln» |
| `python3 tools/check-privacy.py` | 0 | <1s | `privacy: 0 hits` |

Сборка с инъекцией ошибки проверялась отдельным вызовом `./gradlew -p fixtures/android-app compileDebugKotlin -I /tmp/kiln08a-inject.init.gradle` в том же Node-окружении. Exit 1, 11s, позиция и исходная Kotlin-ошибка приведены выше. Инъекция затронула только сгенерированный файл, следующий `assembleDebug` восстановил вывод.

Smoke выполнил `adb -s emulator-5580 install fixtures/android-app/build/outputs/apk/debug/kiln-android-fixture-debug.apk`, `adb -s emulator-5580 shell am start -W -n app.kiln.fixture/.MainActivity`, сверку идентификатора пакета и доступного имени через `uiautomator dump`, затем `adb -s emulator-5580 emu kill`.

## Мутации

Каждая мутация применялась отдельно и затем снималась. Все 20 прогонов упали на проверке поведения, карты или диагностики.

| Цель | Поломка | Exit | Время | Проверка |
| --- | --- | ---: | ---: | --- |
| compose | Запись видна до flush | 1 | 7.1s | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests '*UiTraceTest.generatedScreenMatchesSharedTrace'` |
| compose | Очередь применяет updater-функции в обратном порядке | 1 | 6.1s | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests '*UiTraceTest.generatedScreenMatchesSharedTrace'` |
| compose | Чтение untrack подписывает эффект на посторонний сигнал | 1 | 6.5s | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests '*UiTraceTest.generatedScreenMatchesSharedTrace'` |
| compose | Следующее применение пропускает cleanup | 1 | 6.4s | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests '*UiTraceTest.generatedScreenMatchesSharedTrace'` |
| compose | Смена условия keyed Show сохраняет прежнюю область | 1 | 7.3s | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests '*UiTraceTest.generatedScreenMatchesSharedTrace'` |
| compose | Позиционный ключ заменяет selector списка | 1 | 6.1s | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests '*UiTraceTest.keyedRowKeepsLocalSignalWhenMoved'` |
| compose | Убрана регистрация цели в контроллере | 1 | 5.2s | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests '*UiTraceTest.focusUsesCompiledTargetsAndSharedController'` |
| compose | Ширина Compose увеличена на 10 dp | 1 | 5.4s | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests '*UiTraceTest.compiledPosterMatchesExistingGeometryGolden'` |
| compose | Сдвинута колонка диапазона Kotlin | 1 | 0.4s | `node --test --test-name-pattern 'UI maps' packages/cli/test/ui.test.ts` |
| compose | Убрана диагностика статического дубля | 1 | 0.3s | `node --test --test-name-pattern 'diagnoses dialect' packages/cli/test/ui.test.ts` |
| dom | Запись видна до flush | 1 | 1.0s | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` |
| dom | Очередь применяет updater-функции в обратном порядке | 1 | 1.0s | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` |
| dom | Чтение untrack подписывает эффект на посторонний сигнал | 1 | 1.0s | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` |
| dom | Следующее применение пропускает cleanup | 1 | 6.0s | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` |
| dom | Смена условия keyed Show сохраняет прежнюю область | 1 | 6.0s | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` |
| dom | Позиционный ключ заменяет selector списка | 1 | 1.0s | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` |
| dom | Владелец DOM перестаёт отменять запрос | 1 | 6.1s | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` |
| dom | DOM использует content-box для раскрытого постера | 1 | 1.0s | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` |
| dom | Сдвинута исходная колонка DOM | 1 | 0.7s | `node --test --test-name-pattern 'UI maps' packages/cli/test/ui.test.ts` |
| dom | Убрана диагностика динамического тега | 1 | 0.3s | `node --test --test-name-pattern 'diagnoses dialect' packages/cli/test/ui.test.ts` |
