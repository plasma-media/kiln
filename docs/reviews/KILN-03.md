# KILN-03 — каркас сборки

> **Цель:** зафиксировать результаты приёмки TSX → IR → Compose и Solid.
> **Статус:** действует
> **Обновлено:** 2026-12-21 · **Решения:** 2026-12-19, 2026-12-21
> **Связанные:** [сборка](../dev/build.md), [архитектура](../architecture.md), [реестр диагностик](../../spec/diagnostics.json)

## Приёмка

1. Workspace установился по lockfile в исходном checkout и в копии из `git archive HEAD`. `node:test` запускает нативные TS-тесты и CLI без дополнительного раннера и транспилятора. [Workspace](../../pnpm-workspace.yaml), [конфиг инструментов](../../package.json).
2. Шесть тестов проверили разрешение alias и re-export, поля props, позиции после кириллицы, emoji и суррогатной пары, код из реестра, детерминированную сериализацию, сбой записи и удаление входов, включая удаление всех TS/TSX-файлов из проекта. При ошибке стадирования прежний каталог сохранился побайтно. [Тесты frontend](../../packages/frontend/test/frontend.test.ts), [IR](../../packages/ir/test/ir.test.ts), [CLI](../../packages/cli/test/cli.test.ts).
3. CLI собрал оба target из [базовой фикстуры](../../fixtures/basic/kiln.config.json). [Ошибочная фикстура](../../fixtures/broken/src/Broken.tsx) дала `Broken.tsx:1:42: error KFR0001: TS2322: Type 'number' is not assignable to type 'string'.`
4. Побайтное сравнение обеих целей в двух каталогах прошло, включая пути с пробелом и Unicode во втором checkout. Поиск путей машины в выходах совпадений не дал.
5. Gradle собрал APK Debug и Release. Повтор Debug дал `:compileKilnDebug UP-TO-DATE`. Добавление JSX-узла в Home запустило задачу и сменило текст Kotlin с `Home (2 IR nodes)` на `Home (3 IR nodes)`. Добавление и удаление отдельного экрана с default export создало и удалило `Screen_default.kt`. Ошибка типа в TSX дошла до лога `screens/Home.tsx:8:14: error KFR0001: TS2322`. [Фикстура Android](../../fixtures/android-app/build.gradle.kts), [задача](../../packages/gradle-plugin/src/main/kotlin/app/kiln/gradle/KilnTask.kt).
6. Vite собрал бандл с `Home (2 IR nodes)`. На ошибочном конфиге production завершился с exit 1. Dev-сервер выдал событие overlay, сохранил предыдущие manifest и TSX, пересобрал после исправления TSX и отдельно обновил хеши при правке CSS и конфига. [Фикстура веба](../../fixtures/web-app/vite.config.ts), [плагин](../../packages/vite-plugin/src/index.ts).
7. Валидатор спецификации прошёл с кодами `KFR0001–KFR0005`. В его проверку формата добавлен префикс `KFR`. Privacy-проверка выполнена по локальным шаблонам после подготовки отчёта. [Валидатор](../../tools/check-spec.py).

## Прогоны

В командах ниже `$CFG` означает `fixtures/basic/kiln.config.json`, `$COPY` — копию в каталоге под `/tmp/`, `$CLI` — `node packages/cli/bin/kiln.mjs build`. Время wall в секундах. Отрицательные прогоны сверены с ожидаемым кодом и текстом.

| Команда и условие | Exit | Wall, с | Результат |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 0,020 | Lockfile принят |
| `pnpm install --frozen-lockfile` в копии | 0 | 0,030 | Чистый checkout |
| `pnpm typecheck` | 0 | 0,072 | tsrs |
| `pnpm test` | 0 | 1,252 | 6/6 |
| `$CLI --config "$CFG" --target compose --out build/verification/compose` | 0 / 0 | 0,199 / 0,177 | Исходный checkout и копия |
| `$CLI --config "$CFG" --target dom --out build/verification/dom` | 0 / 0 | 0,190 / 0,170 | Исходный checkout и копия |
| `$CLI --config fixtures/broken/kiln.config.json --target dom --out build/verification/broken` | 1 | 0,165 | `Broken.tsx:1:42`, `KFR0001`, `TS2322` |
| `pnpm --dir packages/vite-plugin exec kiln build --config ../../fixtures/basic/kiln.config.json --target dom --out ../../build/verification/bin` | 0 | 0,190 | Бин pnpm |
| `diff -r build/verification/dom build/verification/bin` | 0 | 0,011 | Вывод CLI совпал с запуском бина |
| `diff -r build/verification/compose "$COPY/build/verification/compose"` | 0 | 0,001 | Вывод и manifest совпали |
| `diff -r build/verification/dom "$COPY/build/verification/dom"` | 0 | 0,001 | Вывод и manifest совпали |
| `grep -r` для compose и dom с шаблоном ниже | 1 / 1 | 0,001 / 0,001 | Пустой stdout, код 1 означает отсутствие совпадений |
| `./gradlew -p fixtures/android-app assembleDebug` | 0 | 0,921 | `BUILD SUCCESSFUL` |
| `./gradlew -p fixtures/android-app assembleDebug` повторно | 0 | 0,761 | `:compileKilnDebug UP-TO-DATE` |
| `./gradlew -p fixtures/android-app assembleDebug` в копии | 0 | 7,712 | Первая сборка копии |
| `./gradlew -p fixtures/android-app assembleDebug` в копии после правки TSX | 0 | 1,885 | Свежий `Screen_Home.kt` |
| `./gradlew -p fixtures/android-app assembleDebug` в копии после добавления экрана | 0 | 1,525 | Появился `Screen_default.kt` |
| `./gradlew -p fixtures/android-app assembleDebug` в копии после удаления экрана | 0 | 1,395 | Исчез `Screen_default.kt` |
| `./gradlew -p fixtures/android-app assembleDebug` в копии после ошибки типов | 1 | 0,990 | В журнале имеется исходная позиция TSX |
| `./gradlew -p fixtures/android-app --no-daemon '-Dorg.gradle.jvmargs=-Xmx1g -XX:MaxMetaspaceSize=512m' assembleRelease` | 0 | 6,719 | `BUILD SUCCESSFUL`, первый опыт со штатной кучей демона упал с GC thrashing |
| `pnpm --dir fixtures/web-app build` | 0 | 0,465 | Бандл Solid |
| `rg -lF 'Home (2 IR nodes)' fixtures/web-app/dist` | 0 | 0,005 | Строка есть в JS |
| `KILN_CONFIG=../broken/kiln.config.json pnpm --dir fixtures/web-app build` | 1 | 0,320 | В журнале `Broken.tsx:1:42`, `KFR0001` |
| `node fixtures/web-app/dev-check.mjs` в копии, временный сценарий через Vite `createServer` | 0 | 1,319 | HTTP-запрос точки входа, overlay, сохранение выхода, изменения TSX/CSS/конфига |
| `pnpm --dir fixtures/web-app build` в копии с временным импортом CSS | 0 | 0,607 | CSS появился в `dist/assets/` |
| `pnpm -r why typescript` | 0 | 0,051 | Пустой вывод |
| `pnpm -r why lightningcss` | 0 | 0,040 | Пустой вывод |
| `python3 tools/check-spec.py` | 0 | 0,055 | 96 свойств, 20 CSS-фикстур, 20 диагностик, 13 сценариев |
| `python3 /tmp/kiln03-links.py` | 0 | 0,019 | Временный скрипт проверил относительные пути в трёх изменённых документах |
| `python3 tools/check-privacy.py` | 0 | 0,161 | `privacy: 0 hits` |

Поиск абсолютных путей для каждого target:

```sh
grep -r "$HOME\|/mnt/" "build/verification/$TARGET"
```

SHA-256 после `diff -r` одинаков в обоих каталогах:

```text
d1be9b46c35f536b1161bffe90128a170ac9c014eb1660263229433fe110d717  compose/ir.json, dom/ir.json
63c00c30665746aae7dde7a415a92166c0c1095373a46e0bf5f52a30b2eafda9  compose/manifest.json
98996cfdd88db6ebb7a3f270c4443591f7f38c4ac2ce3bbaa5e7e99b811f502d  dom/manifest.json
```

## Мутации

Каждую мутацию применяли отдельно в копии и откатывали после падения assertion.

| Мутация | Команда | Exit | Wall, с |
| --- | --- | ---: | ---: |
| Потеря разрешённого пути импорта | `node --test --test-name-pattern 'resolves paths' packages/frontend/test/frontend.test.ts` | 1 | 0,217 |
| Колонка диагностики с нуля | `node --test --test-name-pattern 'registered error' packages/frontend/test/frontend.test.ts` | 1 | 0,233 |
| Удаление сортировки ключей | `node --test --test-name-pattern 'serializes rotated' packages/ir/test/ir.test.ts` | 1 | 0,092 |
| Копирование старых `.kt` из manifest | `node --test --test-name-pattern 'deleting a source' packages/cli/test/cli.test.ts` | 1 | 0,629 |
| Удаление прежнего IR до успешной записи | `node --test --test-name-pattern 'write failure' packages/cli/test/cli.test.ts` | 1 | 0,798 |

## Версии и лицензии

Node 26.15.0, pnpm 12.5.1, JDK 21.0.13.1, Gradle 9.9.1. `compileSdk = 37` выбран по требованиям AAR из Compose BOM. Версию Kotlin 2.4.21 подтвердил `buildEnvironment`.

| Прямая внешняя зависимость | Версия | Лицензия |
| --- | --- | --- |
| `tsrs` | 7.1.0 | Apache-2.0 |
| `@types/node` | 26.0.0 | MIT |
| `vite` | 8.4.5 | MIT |
| `@solidjs/vite-plugin` | 3.0.1 | MIT |
| `solid-js`, `@solidjs/web` | 2.0.6 | MIT |
| AGP и `com.android.tools.build:gradle-api` | 9.5.1 | Apache-2.0 |
| Kotlin JVM и Kotlin Compose Gradle plugins | 2.4.21 | Apache-2.0 |
| `androidx.compose:compose-bom` | 2026.09.00 | Apache-2.0 |
| `androidx.compose.material3:material3` | 1.4.0 из BOM | Apache-2.0 |
| `androidx.activity:activity-compose` | 1.13.0 | Apache-2.0 |

Лицензии сверены с метаданными зафиксированных npm-пакетов и Maven POM. Проверка всей npm-развязки, включая варианты бинарников и pnpm, дала только MIT, Apache-2.0, ISC, BSD-3-Clause и 0BSD. Из Vite исключён Lightning CSS (MPL-2.0), минификация CSS отключена. Для свежего точного релиза Vite 8.4.5 lockfile использует исключение pnpm по возрасту релиза. Oxc работает через Rust-компилятор Solid 2, отдельный Oxc-пакет каркасу не нужен. Пакет `typescript` 5.x отсутствует и в lockfile, и в дереве установки.

## Ограничения и следующие этапы

- tsrs разрешил `paths` и re-export и выдал UTF-16 напрямую. Каркас сохраняет текст типов, поля props, структуру JSX и исходные диапазоны. Для CSS-модулей поддержан относительный импорт, их содержимое только хешируется. JSX-выражения пока не понижаются. Пропы и JS-выражения не служат исполняемым контрактом IR.
- Регистрация generated Kotlin работает через AGP API `variant.sources.kotlin` с built-in Kotlin и application variants. Gradle передаёт координаты диагностик frontend. Обратное отображение ошибок Kotlin ожидает карты эмиттера.
- Vite разрешает `virtual:kiln/screens` в физический сгенерированный TSX, который преобразует Solid. Успешная пересборка вызывает полную перезагрузку страницы. Проверка dev охватила сервер и HMR-события, визуальный рендер браузера и запуск APK не проверялись.
- CLI блокирует параллельную публикацию в один каталог. Между переименованиями есть короткое окно для стороннего читателя. Принудительное завершение процесса может оставить служебный каталог с предыдущим выводом.
- KILN-04 добавит каскад CSS, layout и фокус. KILN-05 добавит переводы и маршруты. KILN-06 добавит IR и компиляцию логики. KILN-07 добавит Fetch, запросы и мост. KILN-08 заменит текстовые заглушки полноценными эмиттерами, добавит golden-тесты целей и карты до TSX.

## Открытые вопросы

Нет.
