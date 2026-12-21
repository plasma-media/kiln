# KILN-04b — раскладка Compose и паритет с Chromium

> **Цель:** зафиксировать результаты проверки геометрии CSS-раскладки на JVM.
> **Статус:** действует
> **Обновлено:** 2026-12-21 · **Решения:** 2026-12-19, 2026-12-21
> **Связанные:** [API и стенд](../dev/layout.md), [CSS IR](../dev/css.md), [каталог](../../spec/css/catalog.json)

## Приёмка

1. Kotlin-рантайм принимает типизированные, разрешённые после каскада longhand.
   Собственный Compose layout размещает flex-линии, повторно распределяет
   свободное место после min/max clamping, вычисляет поля, рамки и размеры
   коробки. Отдельный проход размещает абсолютные элементы относительно
   содержащего блока, вычисляет порядок рисования и обрезает по padding-box.
   [Kotlin API](../../packages/runtime-compose/src/main/kotlin/app/kiln/runtime/LayoutStyle.kt),
   [геометрия](../../packages/runtime-compose/src/main/kotlin/app/kiln/runtime/FlexLayout.kt),
   [Compose](../../packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnLayout.kt).
2. Одно дерево с longhand питает HTML и Compose. На JVM сравниваются
   `x`, `y`, ширина и высота измеренных коробок. Порядок наложения и
   обрезка проверяются контрольными точками, а `display:none` проверяется
   по отсутствию коробки. Все 59 фикстур проходят порог 1 dp. Максимум
   0,75 dp в `phone-411`. Два состояния ряда на ТВ подтверждают сдвиг
   соседей при переходе второй карточки с 112 до 299 dp.
   [Данные](../../packages/test-harness/fixtures.json),
   [эталон](../../packages/test-harness/chromium.golden.json),
   [JVM-тест](../../packages/runtime-compose/src/test/kotlin/app/kiln/runtime/LayoutParityTest.kt).
3. Статически известное нарушение ограничения на блочный поток выдаёт
   `KCSS0002` на `display`. Для структуры, определяемой компонентами или
   динамическими классами, ограничение проверяет рантайм. Тест frontend
   различает обычных, абсолютных и скрытых детей.
   [Frontend](../../packages/frontend/src/index.ts),
   [тест](../../packages/frontend/test/frontend.test.ts).
4. Телефонные окна 360 и 411 dp и ТВ 960 × 540 dp использованы в Chromium
   и JVM. ТВ-фикстуры используют размеры героя, карточек, навигации и полей
   из дизайн-системы. [Дизайн-система](../design/plasma-design-system.md),
   [токены](../design/plasma-Tokens.kt).

## Геометрия

Максимум абсолютной разницы по четырём координатам каждой видимой коробки.
Сравнение выполнено с Chromium 145.0.7632.6 при плотности Compose 1.

| Фикстура | Максимум, dp |
| --- | ---: |
| `grow-weighted` | 0,328125 |
| `grow-factors-under-one` | 0,0 |
| `shrink-scaled-by-base` | 0,0 |
| `shrink-factors-under-one` | 0,0 |
| `grow-refreeze-at-max` | 0,0 |
| `shrink-refreeze-at-min` | 0,0 |
| `conflicting-min-and-max` | 0,0 |
| `basis-overrides-width` | 0,0 |
| `zero-percent-definite` | 0,0 |
| `zero-percent-indefinite` | 0,0 |
| `content-basis` | 0,0 |
| `automatic-min-visible` | 0,0 |
| `automatic-min-hidden` | 0,0 |
| `row-wrap-stretch` | 0,0 |
| `row-wrap-space-between` | 0,5 |
| `row-wrap-space-around` | 0,25 |
| `column-wrap-gap` | 0,0 |
| `wrap-single-line-align-content` | 0,0 |
| `justify-space-evenly` | 0,0 |
| `justify-center-overflow` | 0,0 |
| `main-auto-margins` | 0,328125 |
| `cross-auto-margins` | 0,0 |
| `cross-align-self-and-stretch` | 0,0 |
| `baseline` | 0,0 |
| `percent-calc` | 0,0 |
| `indefinite-percent-cross` | 0,0 |
| `content-and-border-box` | 0,0 |
| `border-padding-floor` | 0,0 |
| `percentage-padding-uses-width` | 0,0 |
| `aspect-width-and-height` | 0,0 |
| `aspect-both-explicit` | 0,0 |
| `relative-offset` | 0,0 |
| `absolute-inset-stretches` | 0,390625 |
| `absolute-end-and-explicit-size` | 0,0 |
| `absolute-static-position` | 0,0 |
| `absolute-intrinsic-inset` | 0,0 |
| `absolute-skips-static-ancestor` | 0,0 |
| `display-variants` | 0,0 |
| `positioned-stacking` | 0,0 |
| `overflow-clip` | 0,0 |
| `rtl-axes` | 0,0 |
| `phone-360` | 0,0 |
| `phone-411` | 0,75 |
| `plasma-tv-home` | 0,0 |
| `plasma-tv-poster-expanded` | 0,0 |
| `nested-baseline` | 0,0 |
| `indefinite-basis-falls-back-to-content` | 0,0 |
| `column-percent-after-stretch` | 0,0 |
| `absolute-auto-margins` | 0,0 |
| `nested-stacking-context` | 0,0 |
| `absolute-escapes-intervening-clip` | 0,0 |
| `absolute-clipped-by-containing-box` | 0,0 |
| `absolute-dual-inset-alignment` | 0,0 |
| `absolute-negative-auto-margins` | 0,0 |
| `absolute-insets-with-ratio` | 0,0 |
| `root-auto-inline-margins` | 0,0 |
| `wrap-column-intrinsic-width` | 0,0 |
| `negative-stack-behind-root` | 0,0 |
| `negative-stack-inside-root-context` | 0,0 |

## Прогоны

| Команда | Exit | Время, с | Результат |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 0,051 | Lockfile принят |
| `pnpm typecheck` | 0 | 0,139 | tsrs |
| `pnpm test` | 0 | 2,780 | 37 тестов прошли |
| `pnpm --dir packages/test-harness exec playwright install chromium --only-shell` | 0 | 0,674 | Закреплённый headless Chromium найден в кэше |
| `pnpm --dir packages/test-harness golden` | 0 | 1,368 | Повторная запись побайтно совпала |
| `pnpm --dir packages/test-harness golden --check` | 0 | 1,477 | 59 фикстур, Chromium 145.0.7632.6 |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 16,368 | Robolectric API 35, 59 фикстур и контрольные точки |
| `./gradlew -p fixtures/android-app assembleDebug --no-daemon` | 0 | 11,637 | Debug APK собран |
| `pnpm --dir fixtures/web-app build` | 0 | 0,751 | 55 модулей, JS и CSS |
| `python3 tools/check-spec.py` | 0 | 0,104 | 96 свойств, 20 CSS-фикстур, 22 диагностики, 13 сценариев фокуса |
| `pnpm -r why typescript` | 0 | 0,029 | Пусто |
| `pnpm -r why lightningcss` | 0 | 0,030 | Пусто |
| `python3 tools/check-privacy.py` | 0 | <1 | `privacy: 0 hits` |

Ссылки изменённых документов проверены по относительным путям. Скрипт
`docs/agents/check-links.py` в репозитории отсутствует.

## Мутации

Каждый вариант запускался отдельно командой
`./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.runtime.LayoutParityTest --no-daemon`.
После прогона исходный файл восстанавливался.

| Изменение | Exit | Время, с | Нарушенный сценарий |
| --- | ---: | ---: | --- |
| Распределять shrink без учёта внутреннего flex basis | 1 | 17,62 | `shrink-scaled-by-base`, 10 dp |
| Убрать min/max clamping из итерации | 1 | 17,62 | `grow-refreeze-at-max`, 20 dp, и `shrink-refreeze-at-min`, 33 dp |
| Обнулять долю auto-margin | 1 | 17,37 | `main-auto-margins`, 41,671875 dp |
| Исключить right из вычисления растянутой абсолютной ширины | 1 | 17,15 | `absolute-inset-stretches`, 20 dp |
| Пропустить поперечный gap при переходе к следующей линии | 1 | 17,06 | `row-wrap-stretch`, 7 dp |

## Среда и зависимости

Node 26.15.0, pnpm 12.5.1, Gradle 9.9.1, JDK 21, AGP 9.5.1,
Kotlin 2.4.21. Playwright и Chromium используются для создания эталона.
Тесты JVM читают эталон из git. Первый запуск полной загрузки Chromium
завис при распаковке. Headless shell установлен отдельно через Playwright
в изолированный кэш, обе команды генерации использовали этот shell.

| Зависимость | Версия | Лицензия и использование |
| --- | --- | --- |
| Playwright и Playwright Core | 1.58.2 | Apache-2.0, стенд браузера |
| Chrome Headless Shell | 145.0.7632.6 | Chromium BSD-3-Clause и лицензии компонентов дистрибутива, бинарник скачивается Playwright |
| Robolectric | 4.16.1 | MIT, тесты JVM |
| JUnit 4 | 4.13.2 | EPL-1.0, тесты JVM |
| Compose BOM и UI | 2026.09.00 и 1.12.1 | Apache-2.0, рантайм |
| AndroidX Activity Compose | 1.13.0 | Apache-2.0, хост ComposeView в тестах, версия уже используется Android-фикстурой |

## Дальнейшие этапы

- KILN-04b2 получает API раскладки для отрисовки фона, рамки, теней и
  текста с Inter, а также для переходов, keyframes и ухода узлов.
  Подключение `LayoutStyle` к сгенерированным экранам проверяется с эмиттером.
- KILN-04c подключает визуальные состояния и маршрутизацию фокуса.
- Эмулятор и физические ТВ по условиям задачи не использовались.
  Допуск ±4 dp относительно ручного Compose проверяется в KILN-09.

## Открытые вопросы

Нет.
