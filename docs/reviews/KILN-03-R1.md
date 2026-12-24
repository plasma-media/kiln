# KILN-03-R1 — независимое ревью каркаса сборки KILN-03

> **Цель:** независимая проверка каркаса сборки KILN-03 (`cee262f`, база `9ec217a`) в текущем состоянии `main`.
> **Статус:** действует
> **Обновлено:** 2026-12-21
> **Связанные:** [отчёт автора](KILN-03.md), [сборка](../dev/build.md), [архитектура](../architecture.md), [решения](../decisions.md)

## 1. Вердикт

**merge после правок** (KILN-03 уже влит в `main` коммитом `cee262f`; каркас сборки, детерминизм, атомарная публикация, `tsrs`, лицензии, AGP 9.x public API, configuration cache и Vite dev работают корректно, но требуются доработки отдельным коммитом: автоматические тесты для `gradle-plugin`, `vite-plugin` и `KFR0004`/CRLF/BOM, а также включение `@CacheableTask` на `KilnTask`).

## 2. Критерии приёмки и фокус ревью

| Пункт контракта / фокуса | Статус | Место |
| --- | --- | --- |
| 1. Workspace, frozen lockfile, `tsrs` typecheck, нативные TS-тесты `node:test` | Выполнено | `package.json:7-10`, `pnpm-workspace.yaml:1-8` |
| 2. Детерминизм: одинаковый вход → побайтно одинаковый выход (другой `cwd`, путь с пробелом и Unicode, без абсолютных путей хоста) | Выполнено | `packages/ir/src/index.ts:45-56`, `packages/frontend/src/index.ts:32-37,137-149,306-308`, `packages/cli/src/index.ts:184-199` |
| 3. Атомарная публикация: сбой не портит прошлый вывод, удалённые входы исчезают, посторонние файлы сохраняются | Выполнено | `packages/cli/src/index.ts:91-172` |
| 4. Gradle-плагин: публичный API AGP 9.x, `@Input/@InputFiles/@OutputDirectory`, `UP-TO-DATE`, инвалидация по токенам/исходникам, configuration cache, build cache | Частично | `packages/gradle-plugin/src/main/kotlin/app/kiln/gradle/KilnPlugin.kt:17-42`, `packages/gradle-plugin/src/main/kotlin/app/kiln/gradle/KilnTask.kt:20-65` (нет `@CacheableTask`, нет автотестов) |
| 5. Vite dev и build: overlay при ошибке без падения сервера, сохранение прежнего выхода, восстановление, переименование/удаление файлов и каталогов | Частично | `packages/vite-plugin/src/index.ts:21-97` (поведение подтверждено пробой, нет автотестов в репозитории) |
| 6. `tsrs` (без `typescript` 5.x), диагностика из checker; позиции UTF-16 с кириллицей, emoji, суррогатными парами, CRLF, BOM; формат `file:line:col: error CODE` | Частично | `packages/frontend/src/index.ts:3-5,113-131,241-246`, `packages/cli/src/index.ts:31-34` (поведение подтверждено, но тесты не покрывают `KFR0004`, CRLF, BOM) |
| 7. Лицензии: только MIT, Apache-2.0, ISC, BSD-3-Clause, 0BSD; без MPL/GPL/LGPL; `typescript` и `lightningcss` отсутствуют | Выполнено | `pnpm-workspace.yaml:4-8`, `pnpm-lock.yaml` |
| 8. Валидаторы `check-spec.py` и `check-privacy.py` | Выполнено | `tools/check-spec.py`, `spec/diagnostics.json:243-312` |

## 3. Находки

### F1 · P1 · ПОДТВЕРЖДЕНО · `packages/gradle-plugin/src/main/kotlin/app/kiln/gradle/KilnPlugin.kt:30-34`, `packages/vite-plugin/src/index.ts:48-95`
- **Сценарий → результат:** ключевая логика интеграции с системами сборки (`projectInputs` в `KilnPlugin`, dev-пересборка/overlay/восстановление/удаление в `vite-plugin`) не покрыта автоматическими тестами в репозитории. При удалении `task.projectInputs.from(...)` в `KilnPlugin.kt` (мутация M6) задача `:compileKilnDebug` ложно возвращает `UP-TO-DATE` после правки `fixtures/basic/src/screens/Home.tsx`, однако `./gradlew -p packages/gradle-plugin test` и `pnpm test` проходят с кодом 0. Аналогично `packages/vite-plugin` не содержит каталога `test/` (сценарий `dev-check.mjs` из отчёта автора запускался временно в копии и не сохранён в репо).
- **Свидетельство:** мутация M6 — `./gradlew -p packages/gradle-plugin test` → `exit=0` (`2.184s`), при этом `./gradlew -p fixtures/android-app :compileKilnDebug` после правки `Home.tsx` вывел `> Task :compileKilnDebug UP-TO-DATE`.
- **Что исправить:** добавить Gradle TestKit тест в `packages/gradle-plugin/src/test` (проверяющий `UP-TO-DATE`, инвалидацию при правке TSX/токенов/конфига, удаление экрана и ошибку типов) и автоматический тест `node:test` в `packages/vite-plugin/test` (overlay при ошибке, сохранение прежнего выхода, восстановление, переименование и удаление файла).

### F2 · P2 · ПОДТВЕРЖДЕНО · `packages/gradle-plugin/src/main/kotlin/app/kiln/gradle/KilnTask.kt:20-41`
- **Сценарий → результат:** все файловые входы `KilnTask` (`config`, `cli`, `compilerInputs`, `projectInputs`) аннотированы `@PathSensitive(PathSensitivity.RELATIVE)` для переносимого Gradle Build Cache, но сам класс `KilnTask` не аннотирован `@CacheableTask`. В результате при сборке с `--build-cache` задача никогда не кешируется.
- **Свидетельство:** `./gradlew -p fixtures/android-app :compileKilnDebug --build-cache --info` выводит:
  ```text
  Caching disabled for task ':compileKilnDebug' because:
    Caching has not been enabled for the task
  ```
- **Что исправить:** добавить `@CacheableTask` на `KilnTask` (или явно зафиксировать в `docs/dev/build.md`, почему задача намеренно не кешируется в build cache) и проверить `FROM-CACHE` в тесте при сборке из второго каталога с `--build-cache`.

### F3 · P2 · ПОДТВЕРЖДЕНО · `packages/frontend/src/index.ts:241-246`, `packages/frontend/test/frontend.test.ts:42-55`
- **Сценарий → результат:** расчёт 1-based позиции диагностики для отсутствующего CSS-модуля (`KFR0004`) не проверяется тестами, как и многострочные файлы с CRLF и UTF-8 BOM. Замена `line: line + 1, column: character + 1` на 0-based `line: line, column: character` в `packages/frontend/src/index.ts:243` (мутация M5) не ломает ни один тест.
- **Свидетельство:** мутация M5 — `node --test packages/frontend/test/frontend.test.ts` → `exit=0` (`0.318s`, 2/2 pass). Ручная проба подтвердила, что сама реализация (`tsrs` + `frontend`) корректно вычисляет 1-based UTF-16 позиции при кириллице, суррогатных парах emoji, CRLF (`crlf.tsx:2:40`) и UTF-8 BOM (`bom.tsx:1:31`, `bom.tsx:2:15`).
- **Что исправить:** добавить в `packages/frontend/test/frontend.test.ts` тесты на `KFR0004` (точная 1-based позиция), CRLF (ошибка на 2+ строке после кириллицы и emoji) и UTF-8 BOM.

## 4. Прогоны

Среда проверки: Node `v24.15.0` по умолчанию в shell (`v26.15.0` из `.nvmrc` также присутствует в fnm), pnpm `12.5.1`, OpenJDK `21.0.13.1`, Android SDK `android-37.0` и `build-tools/37.0.0`. Эмулятор и физические ТВ не использовались, `./gradlew --stop` не запускался.

| Команда и условие | Exit | Wall, с | Ключевой вывод |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 0.299 | Lockfile up to date, 41 пакет |
| `pnpm typecheck` | 0 | 0.135 | `tsrs -p tsconfig.json` без ошибок |
| `pnpm test` | 0 | 2.354 | 36/36 pass (`cli`, `css-compiler`, `frontend`, `ir`) |
| `pnpm -r test` | 0 | 0.136 | 0 скриптов (скрипт `test` задан только в корневом `package.json`) |
| `node packages/cli/bin/kiln.mjs build --config fixtures/basic/kiln.config.json --target compose --out <tmp>/compose1` | 0 | 0.199 | Сборка compose; повтор (`compose2`, `0.195s`) дал `diff -r` = 0 |
| `node packages/cli/bin/kiln.mjs build --config fixtures/basic/kiln.config.json --target dom --out <tmp>/dom1` | 0 | 0.197 | Сборка dom; повтор (`dom2`, `0.199s`) и запуск из `/tmp` (`0.200s`) дали `diff -r` = 0 |
| Сборка `fixtures/basic` в копии под `/tmp/kiln тест .../проект с пробелом` (compose и dom) + `diff -r` | 0 | — | `UNICODE_PATH_DIFF_COMPOSE: OK`, `UNICODE_PATH_DIFF_DOM: OK`; `grep` путей хоста = 0 совпадений |
| `node packages/cli/bin/kiln.mjs build --config fixtures/broken/kiln.config.json --target dom --out <tmp>/broken` | 1 | 0.193 | `Broken.tsx:1:42: error KFR0001: TS2322: Type 'number' is not assignable to type 'string'.` |
| Проба позиций UTF-16 (кириллица, ZWJ-emoji, CRLF, UTF-8 BOM) через `analyze()` | 0 | — | `crlf.tsx:2:40` (ожидалось 40), `bom.tsx:1:31` (без BOM, ожидалось 31), `bom.tsx:2:15` (`KFR0004`, ожидалось 15) |
| `./gradlew -p fixtures/android-app assembleDebug` | 0 | 22.213 | `BUILD SUCCESSFUL`, 43 executed |
| `./gradlew -p fixtures/android-app assembleDebug` (повтор) | 0 | 1.158 | `> Task :compileKilnDebug UP-TO-DATE`, 43 up-to-date |
| `./gradlew -p fixtures/android-app :compileKilnDebug --configuration-cache --rerun-tasks` | 0 | 2.335 | `Configuration cache entry stored.` |
| `./gradlew -p fixtures/android-app :compileKilnDebug --configuration-cache` | 0 | 0.781 | `Reusing configuration cache.`, `UP-TO-DATE` |
| `./gradlew -p fixtures/android-app :compileKilnDebug --configuration-cache` после правки `fixtures/basic/theme.json` | 0 | 0.644 | `Reusing configuration cache.`, задача `:compileKilnDebug` перезапустилась |
| `./gradlew -p fixtures/android-app :compileKilnDebug --build-cache --info` | 0 | — | `Caching disabled for task ':compileKilnDebug' because: Caching has not been enabled for the task` |
| `pnpm --dir fixtures/web-app build` + `rg -lF 'Home (2 IR nodes)' fixtures/web-app/dist` | 0 | 0.608 | Бандл собран, строка найдена в `dist/assets/index--o7QnXKy.js` |
| `KILN_CONFIG=../broken/kiln.config.json pnpm --dir fixtures/web-app build` | 1 | 0.329 | `[plugin kiln] Error: Broken.tsx:1:42: error KFR0001: TS2322` |
| Проба Vite `createServer` в копии: старт с ошибкой → восстановление; ошибка во время работы → overlay + сохранение `manifest.json` → восстановление; переименование/удаление файла и каталога | 0 | — | Сервер не падает, `error` overlay и `full-reload` приходят, `manifest.json` сохраняется при ошибке и очищается при удалении |
| `pnpm -r why typescript` / `pnpm -r why lightningcss` | 0 / 0 | — | Пустой вывод у обеих команд |
| Проверка лицензий всех 41 внешних пакетов в `node_modules/.pnpm/**/package.json` | 0 | — | MIT (35), Apache-2.0 (3), 0BSD (1), BSD-3-Clause (1), ISC (1); MPL/GPL/LGPL = 0 |
| `python3 tools/check-spec.py` | 0 | 0.086 | `spec: OK (96 CSS-свойств, 20 CSS-фикстур, 22 диагностик, 13 сценариев фокуса)` |
| `python3 tools/check-privacy.py` | 0 | 0.169 | `privacy: 0 hits` |

Примечание по SHA-256: в текущем `main` (после слияния KILN-04a, добавившего `theme.json` и CSS IR в `fixtures/basic`) хеши выходов предсказуемо отличаются от снимка в `docs/reviews/KILN-03.md`: `ir.json` — `4cfb3254d3bb0fe530f303dce27f3093732938e42b6513dd1391d8c0e6e26131` (одинаков для `compose` и `dom`), `compose/manifest.json` — `0f3cfec489ccda7452765e2c52b6e8b17a414a0649d7f0550b62d646569967e5`, `dom/manifest.json` — `cad77ff7cd66fe5908c2d366239ec9690ba7a369b75060ef3309720ac4b7b980`.

## 5. Мутации

Каждая мутация вносилась отдельно и откатывалась через `git checkout -- <файл>`.

| # | Область и мутация | Файл | Команда | Exit | Wall, с | Итог |
| --- | --- | --- | --- | ---: | ---: | --- |
| M1 | Атомарная запись: убрать `{ flag: "wx" }` в `writeFileSync` | `packages/cli/src/index.ts:157` | `node --test packages/cli/test/cli.test.ts` | 1 | 2.408 | Поймана (`a write failure during staging leaves every previous file intact`) |
| M2 | Атомарная запись: `filter: () => true` при копировании в staging (старые выходы не удаляются) | `packages/cli/src/index.ts:130` | `node --test packages/cli/test/cli.test.ts` | 1 | 2.095 | Поймана (`deleting a source removes its outputs and keeps unrelated files`) |
| M3 | Детерминизм: убрать сортировку ключей в `serialize()` | `packages/ir/src/index.ts:52` | `node --test packages/ir/test/ir.test.ts` | 1 | 0.089 | Поймана (`serializes rotated key insertion order to identical bytes...`) |
| M4 | Позиции: 0-based `column` в `collect()` (`KFR0001`/`KFR0005`) | `packages/frontend/src/index.ts:126` | `node --test packages/frontend/test/frontend.test.ts` | 1 | 0.318 | Поймана (`reports a registered error at a relative, one-based UTF-16 position`) |
| M5 | Позиции: 0-based `line` и `column` для `KFR0004` | `packages/frontend/src/index.ts:243` | `node --test packages/frontend/test/frontend.test.ts` | 0 | 0.318 | **ВЫЖИЛА** (находка F3) |
| M6 | Inputs Gradle: убрать `task.projectInputs.from(...)` | `packages/gradle-plugin/src/main/kotlin/app/kiln/gradle/KilnPlugin.kt:30-34` | `./gradlew -p packages/gradle-plugin test` (и проба `:compileKilnDebug` после правки `Home.tsx`) | 0 | 2.184 | **ВЫЖИЛА** (`:compileKilnDebug` дал ложный `UP-TO-DATE`, находка F1) |

## 6. Честность отчёта автора (`docs/reviews/KILN-03.md`)

| Заявление автора | Факт проверки |
| --- | --- |
| `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test` проходят | Подтверждено (0, 0, 36/36). |
| Побайтный детерминизм для `compose` и `dom`, в т. ч. путь с пробелом и Unicode, без путей хоста | Подтверждено (`diff -r` = 0, `grep` путей хоста = 0). |
| `fixtures/broken` → `Broken.tsx:1:42: error KFR0001: TS2322` | Подтверждено дословно. |
| Gradle `assembleDebug` успешен, повтор даёт `:compileKilnDebug UP-TO-DATE` | Подтверждено; дополнительно проверены `--configuration-cache` и инвалидация по `theme.json`. |
| Vite production build и dev overlay/recovery/rename/delete работают | Подтверждено; однако сценарий `dev-check.mjs` не сохранён в виде автотеста (находка F1). |
| Лицензии npm только MIT, Apache-2.0, ISC, BSD-3-Clause, 0BSD; без `typescript` и `lightningcss` | Подтверждено по `node_modules/.pnpm/**/package.json` и `pnpm -r why`. (В pnpm 12.5.1 `pnpm licenses list --json` выдаёт `Unknown: 41 packages`, поэтому проверка делалась напрямую по манифестам пакетов.) |

## 7. Вопросы и вне объёма

- **Вопросы:** нет.
- **Вне объёма:** изменения CSS-компилятора из KILN-04a (`packages/css-compiler`, правила CSS-диагностик в `packages/frontend/src/index.ts:287-305` и генерация `styles.css`/`styles.css.map` в `packages/cli/src/index.ts:48-56`) не ревьюились отдельно, за исключением их стыка с `kiln build` и `fixtures/basic`.

## 8. Что не проверено

- `./gradlew -p fixtures/android-app assembleRelease` не запускался (в отчёте автора отмечено, что требовалось отключение демона и подбор кучи; сборка `assembleDebug`, повтор, `--configuration-cache`, `--build-cache` и инвалидация по токенам проверены).
- Запуск APK на эмуляторе/физическом ТВ и визуальный рендер веб-фикстуры в браузере (за рамками KILN-03 и запрета на трогание устройств).
- Поведение путей на Windows (проверялось на Linux).
