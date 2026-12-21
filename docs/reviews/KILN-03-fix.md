# KILN-03-fix — исправления по ревью

> **Цель:** закрыть F1–F3 из [KILN-03-R1](KILN-03-R1.md).
> **Статус:** действует
> **Обновлено:** 2026-12-21
> **Связанные:** [сборка](../dev/build.md), [исходный отчёт](KILN-03.md)

| Находка | Изменение | Проверка |
| --- | --- | --- |
| F1 Gradle | TestKit запускает Android-проект с копией фикстуры во временном каталоге через настоящий плагин. | `inputsDeletionAndDiagnostics`: повтор `UP-TO-DATE`, изменения TSX, токенов и конфига, удаление экрана и ошибка типов с позицией. |
| F1 Vite | Добавлен тест dev-сервера в общий `pnpm test`. | `dev rebuilds, reports errors, recovers, renames and removes screens`: событие ошибки, сохранение manifest и IR, восстановление, переименование и удаление. |
| F2 | На `KilnTask` добавлен `@CacheableTask`. | `cacheIsRelocatable`: общий локальный кеш, второй каталог получает `FROM-CACHE` и manifest. |
| F3 | Добавлены проверки 1-based позиции KFR0004 и UTF-16 позиции с кириллицей и emoji, CRLF и BOM. | Тесты frontend проверяют конкретные строку и колонку. |

TestKit использует TestNG 7.10.2 (Apache-2.0); его зависимости SLF4J, JCommander и jQuery имеют лицензии MIT, Apache-2.0 и MIT соответственно. Новых npm-зависимостей нет.

## Прогоны

Команды запускались из корня без дополнительных переменных окружения; в среде задан `ANDROID_HOME`. Node 24.15.0, pnpm 12.5.1, JDK 21.0.13.1. Время — wall-clock.

| Команда | Exit | Секунды | Результат |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 0.02 | lockfile актуален |
| `pnpm typecheck` | 0 | 0.11 | без ошибок |
| `pnpm test` | 0 | 2.63 | 40 тестов прошли |
| `./gradlew -p packages/gradle-plugin test --no-daemon` | 0 | 27.84 | TestKit прошёл |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 7.18 | тесты прошли |
| `./gradlew -p fixtures/android-app assembleDebug --no-daemon` | 0 | 10.76 | сборка успешна |
| `pnpm --dir fixtures/web-app build` | 0 | 0.43 | сборка успешна |
| `python3 tools/check-spec.py` | 0 | 0.06 | spec OK |
| `pnpm -r why typescript` | 0 | 0.03 | вывод пуст |
| `pnpm -r why lightningcss` | 0 | 0.02 | вывод пуст |
| `python3 tools/check-privacy.py` | 0 | 0.47 | 0 совпадений |

## Мутации

Мутации вносились по одной и откатывались после каждого запуска; ненулевой exit ожидаем.

| Мутация | Команда | Exit | Секунды | Упавший тест |
| --- | --- | ---: | ---: | --- |
| M5: 0-based строка и колонка KFR0004 | `node --test packages/frontend/test/frontend.test.ts` | 1 | 0.65 | `reports missing CSS imports with one-based UTF-16 positions across CRLF and BOM` |
| M6: убрать `projectInputs.from` | `./gradlew -p packages/gradle-plugin test --no-daemon --tests '*inputsDeletionAndDiagnostics'` | 1 | 30.35 | `inputsDeletionAndDiagnostics`: изменение TSX ошибочно `UP-TO-DATE` |
| M7: не отправлять событие ошибки Vite | `node --test packages/vite-plugin/test/dev.test.ts` | 1 | 10.40 | `dev rebuilds, reports errors, recovers, renames and removes screens`: ожидание error истекло |
| M8: удалить `@CacheableTask` | `./gradlew -p packages/gradle-plugin test --no-daemon --tests '*cacheIsRelocatable'` | 1 | 27.34 | `cacheIsRelocatable`: результат не `FROM-CACHE` |

## Границы проверки

Физические устройства и эмуляторы не использовались. Проверка Vite использует API сервера и события HMR без браузера; внешний вид overlay не проверялся. Пути Windows не проверялись.
