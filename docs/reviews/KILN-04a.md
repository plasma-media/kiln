# KILN-04a — компиляция CSS-модулей

> **Цель:** зафиксировать результаты проверки CSS-компилятора и интеграции сборки.
> **Статус:** действует
> **Обновлено:** 2026-12-21 · **Решения:** 2026-12-21
> **Связанные:** [формат CSS IR](../dev/css.md), [спецификация](../../spec/README.md), [сборка](../dev/build.md)

## Приёмка

1. CSS-компилятор проверяет селекторы, состояния, значения по грамматике каталога,
   единицы, `var()`, media, фазу появления и keyframes. Выход содержит longhand
   со сбросами, ссылки на токены, координаты dp/sp и коэффициенты `calc()`,
   порядок, специфичность, стоимость и модели движения. Каталог читается
   напрямую. [Компилятор](../../packages/css-compiler/src/index.ts),
   [грамматика](../../packages/css-compiler/src/grammar.ts),
   [модель](../../packages/css-compiler/src/model.ts),
   [нормализация](../../packages/css-compiler/src/normalize.ts).
2. Frontend проверяет статические ссылки на CSS-классы в `class`, сохраняя
   исходные диапазоны TSX. Обе цели пишут CSS IR с указателем в manifest.
   DOM дополнительно импортирует scoped CSS с картой исходников. Модули, тема и
   спецификация входят в хеши и наборы входов сборки. Базовая фикстура имеет
   собственный `package.json`, поэтому tsrs видит одинаковую область пакета
   в репозитории и в отдельной копии. [Frontend](../../packages/frontend/src/index.ts),
   [CLI](../../packages/cli/src/index.ts),
   [DOM-эмиттер](../../packages/css-compiler/src/emit.ts),
   [модуль фикстуры](../../fixtures/basic/src/screens/Home.module.css).
3. Тесты читают 20 пар из `spec/`. Шесть позитивных пар сверяют правила,
   дополнительные утверждения каскада и предупреждения, 14 негативных
   сверяют код, аргументы, два локализованных текста и точную позицию.
   Отдельно проверены сбросы, регистр имён keyframes, повторное применение
   списков движения, `!important`, Unicode и CRLF, опечатка в TSX,
   инвалидация по теме, карта и golden-файл. [Фикстуры](../../spec/css/fixtures),
   [тесты компилятора](../../packages/css-compiler/test/compiler.test.ts),
   [тесты CLI](../../packages/cli/test/cli.test.ts).
4. Описаны JSON темы, CSS IR и порядок добавления свойства. [Руководство](../dev/css.md).

По уточнению оркестратора исправлена запись грамматики градиентов. В обоих видах
градиента вся преамбула вместе с запятой опциональна, при наличии преамбулы
требуется запятая. Отрицательные фикстуры теперь требуют `position` с 1-based
UTF-16 координатами в схеме. Добавлены коды `KCSS0012` для синтаксиса и
`KCSS0013` для отсутствующего класса. [Диалект](../../spec/css/dialect.json),
[схема](../../spec/data.schema.json), [реестр](../../spec/diagnostics.json).

## Прогоны

`$T` обозначает временный каталог. В `$T/copy` была полная копия
`fixtures/basic`. В `$T/bad` такая же копия с декларацией
`.root { width: 12vw; }` на второй строке CSS-модуля после комментария с
Unicode и CRLF.

| Команда | Exit | Время, с | Результат |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 1,133 | Frozen lockfile принят |
| `pnpm typecheck` | 0 | 0,106 | tsrs |
| `pnpm test` | 0 | 2,690 | 36 проходят |
| `node packages/cli/bin/kiln.mjs build --config fixtures/basic/kiln.config.json --target compose --out "$T/reference-compose"` | 0 | 0,191 | Kotlin-заглушка, IR и CSS IR |
| `node packages/cli/bin/kiln.mjs build --config "$T/copy/kiln.config.json" --target compose --out "$T/copy-compose"` | 0 | 0,196 | Повтор из копии |
| `diff -r "$T/reference-compose" "$T/copy-compose"` | 0 | 0,001 | Побайтное совпадение |
| `node packages/cli/bin/kiln.mjs build --config fixtures/basic/kiln.config.json --target dom --out "$T/reference-dom"` | 0 | 0,195 | Solid-заглушка, IR, CSS IR, CSS и карта |
| `node packages/cli/bin/kiln.mjs build --config "$T/copy/kiln.config.json" --target dom --out "$T/copy-dom"` | 0 | 0,189 | Повтор из копии |
| `diff -r "$T/reference-dom" "$T/copy-dom"` | 0 | 0,001 | Побайтное совпадение |
| `node packages/cli/bin/kiln.mjs build --config "$T/bad/kiln.config.json" --target dom --out "$T/bad-output"` | 1 | 0,188 | `screens/Home.module.css:2:16: error KCSS0003: Unit vw is invalid for width.` |
| `./gradlew -p fixtures/android-app assembleDebug` | 0 | 1,533 | `BUILD SUCCESSFUL`, Kotlin использует сгенерированные файлы |
| `pnpm --dir fixtures/web-app build` | 0 | 0,550 | Vite собрал JS и CSS |
| `python3 tools/check-spec.py` | 0 | 0,053 | 96 свойств, 20 CSS-фикстур, 22 диагностики, 13 сценариев фокуса |
| `pnpm -r why typescript` | 0 | 0,019 | Пусто |
| `pnpm -r why lightningcss` | 0 | 0,019 | Пусто |
| `python3 tools/check-privacy.py` | 0 | <1 | `privacy: 0 hits` |

Документацию подтвердил проверкой относительных ссылок. Предусмотренный
`docs/agents/check-links.py` отсутствует в репозитории.

## Мутации

Команда каждого прогона — `node --test packages/css-compiler/test/compiler.test.ts`.
Изменения вносились по одному и полностью восстановлены.

| Изменение | Exit | Время, с | Упавший тест |
| --- | ---: | ---: | --- |
| Сбросить опущенные составляющие `border` в `0` | 1 | 0,135 | `paint-text.json`, `shorthand resets, CSS units and explicit motion` |
| Инвертировать приоритет интерактивных состояний | 1 | 0,128 | `cascade.json` |
| Разрешить неизвестный токен как `white` | 1 | 0,128 | `bad-unknown-token.json` |
| Увеличить колонку диагностики на единицу | 1 | 0,135 | Все 14 отрицательных фикстур, тест Unicode и CRLF |

## Дальнейшие этапы

- KILN-04b получает CSS IR и реализует flex layout, вычисление наследуемых
  значений и размеров, интерполяцию после каскада, reduced motion, уход
  узлов и метрики Inter. Опубликованные экраны пока выводятся заглушками.
- KILN-04c получает приоритеты состояний и подключает их к вводу и фокусу.
  Видимость канта в достижимых сочетаниях классов и состояний проверяется
  после подключения фокуса.
- Визуальный паритет, метрики эффектов и аппаратные испытания относятся
  к последующим этапам.

Прогоны выполнены на Node 26.15.0, pnpm 12.5.1, tsrs 7.1.0,
Gradle 9.9.1, JDK 21 и Vite 8.4.5. Новых сторонних зависимостей нет.
Изменились пакеты CSS-компилятора, frontend, IR, CLI и Vite, Android-
и базовая фикстуры, lockfile, спецификация и документация.

## Открытые вопросы

Нет.
