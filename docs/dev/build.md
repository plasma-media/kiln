# Сборка Kiln

> **Цель:** собрать каркас Kiln и подключить сгенерированные экраны к Android и вебу.
> **Статус:** действует
> **Обновлено:** 2026-12-21 · **Решения:** 2026-12-19, 2026-12-21
> **Связанные:** [архитектура](../architecture.md), [решения](../decisions.md)

## Инструменты

Используйте Node из [`.nvmrc`](../../.nvmrc), pnpm 12.5.1 и JDK 21. Для Android нужен SDK Platform 37.0 и Build Tools 37.0.0. Gradle 9.9.1 загружает wrapper. Хостовый SDK задаётся через `ANDROID_HOME` или локальный `local.properties` в Android-фикстуре.

Из корня репозитория выполните:

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
```

CLI запускается из checkout через Node с поддержкой удаления аннотаций TypeScript. Проверку типов выполняет tsrs. `pnpm test` включает dev-тест Vite; отдельно его можно запустить командой `node --test targets/web/vite-plugin/test/dev.test.ts`.

Gradle TestKit проверяет инкрементальную сборку и переносимый build cache во временных каталогах:

```sh
./gradlew -p targets/compose/gradle-plugin test --no-daemon
```

## Входы и выходы

Конфиг [базовой фикстуры](../../fixtures/basic/kiln.config.json) задаёт пути относительно своего каталога. `sourceRoot` указывает корень исходников. `tsconfig` выбирает проект tsrs, по умолчанию `tsconfig.json`. В `tsconfig` задаются `include` и `paths`. Необязательный `routeRoot` указывает каталог файлов маршрутов. Конфиг `"translations": { "root": "strings", "locales": ["ru", "en", "uk", "kk"] }` задаёт каталог переводов и упорядоченный список локалей. Строковое значение `translations` поддерживает прежний формат с одним файлом на локаль. Форматы входов описаны в [маршрутах](routes.md) и [переводах](i18n.md).

```sh
node cli/bin/kiln.mjs build --config fixtures/basic/kiln.config.json --target compose --out build/kiln/compose
node cli/bin/kiln.mjs build --config fixtures/basic/kiln.config.json --target dom --out build/kiln/dom
```

`kiln check --config <файл>` проверяет проект без записи: ядро выполняется один раз, затем `checkTarget` для каждой цели. Цели берутся из необязательного поля `targets` в `kiln.config.json` (список имён без дубликатов); по умолчанию — все цели реестра CLI. Диагностика содержит id цели, код возврата как у `build`: 1 при ошибках анализа или проверок цели.

```sh
node cli/bin/kiln.mjs check --config fixtures/basic/kiln.config.json
```

Каждый каталог вывода содержит `ir.json` и `manifest.json`. При импорте CSS-модулей обе цели получают `css-ir.json`, цель `dom` также получает CSS и карту исходников. [Формат CSS IR и темы](css.md). В manifest записываются версии форматов и CLI, цель, SHA-256 входов по путям относительно конфига и список выходов. Диапазоны IR используют полуоткрытые смещения UTF-16, пути указаны от `sourceRoot`. CLI печатает ошибки в формате `файл:строка:колонка: severity код: сообщение`, строка и колонка считаются с единицы. Компилятор формирует Kotlin в `compose/`, Solid TSX в `dom/` и точку входа веба `index.tsx`. Веб-плагин передаёт карты UI в Vite, Gradle добавляет позиции TSX к ошибкам сгенерированного Kotlin. [Диалект интерфейсов и карты](ui.md).

Выделите отдельный каталог для каждого target. При следующей сборке CLI заменяет файлы из предыдущего manifest и сохраняет остальные файлы. Ошибка анализа или записи оставляет последнюю опубликованную сборку. CLI переносит подготовленный каталог под блокировкой и возвращает предыдущий каталог при ошибке переноса. Сторонний читатель может застать короткий интервал между двумя переименованиями. После принудительного завершения процесса проверьте соседний каталог `.<имя>.kiln-lock`. Если в нём остался `previous/`, он содержит предыдущий вывод.

## Интеграции

| Пакет | Роль |
| --- | --- |
| [parse](../../core/parse/index.ts) | Проект tsrs, статические импорты и re-export, типы props, JSX и диагностика |
| [ir](../../core/ir/index.ts) | Версионированный формат и стабильная JSON-сериализация |
| [cli](../../cli/src/index.ts) | Команды `kiln build` и `kiln check`, manifest, публикация; цели — в `targets/` |
| [gradle-plugin](../../targets/compose/gradle-plugin/build.gradle.kts) | `compileKiln<Variant>`, входы Gradle и регистрация Kotlin через AGP |
| [vite-plugin](../../targets/web/vite-plugin/src/index.ts) | Prebuild, `virtual:kiln/screens` и пересборка в dev |
| [compose runtime](../../targets/compose/runtime/ui/build.gradle.kts), [web runtime](../../targets/web/runtime/src/index.ts) | Привязки UI и экспорт версии рантайма |

```sh
./gradlew -p fixtures/android-app assembleDebug
pnpm --dir fixtures/web-app build
pnpm --dir fixtures/web-app dev
```

Android-фикстура подключает два included build и регистрирует вывод в `fixtures/android-app/build/generated/kiln/debug/`. Если входы проекта находятся вне каталога с конфигом, добавьте их в `kiln.compilerInputs` вместе с файлами CLI и lockfile. Веб-фикстура пишет файлы Kiln в `fixtures/web-app/build/kiln/dom/`, Vite собирает бандл в `fixtures/web-app/dist/`. Dev-сервер после правки пересобирает экран и перезагружает страницу. Ошибка показывает overlay, опубликованные файлы остаются доступны.

Веб-фикстура использует PostCSS и отключает минификацию CSS. Закреплённый override в [workspace](../../pnpm-workspace.yaml) исключает зависимость Vite от Lightning CSS с лицензией MPL-2.0.

Для проверки диагностики запустите CLI с [ошибочной фикстурой](../../fixtures/broken/kiln.config.json) или выполните `KILN_CONFIG=../broken/kiln.config.json pnpm --dir fixtures/web-app build`. Обе команды завершаются ненулевым кодом и указывают на `Broken.tsx:1:42`.

## Открытые вопросы

Нет.
