# KILN-04b2 — отрисовка, текст и движение в Compose

> **Цель:** зафиксировать результаты проверок рисования, текстовых метрик и движения.
> **Статус:** действует
> **Обновлено:** 2026-12-21 · **Решения:** 2026-12-21
> **Связанные:** [текст и шрифты](../dev/paint.md), [KILN-04b](KILN-04b.md)

## Приёмка

1. `KilnPaint` рисует цвета фона и несколько слоёв линейных/радиальных
   градиентов, рамки solid/dashed, внешние и inset-тени. Внешние и внутренние
   радиусы учитываются при рисовании и обрезке. Групповая отрисовка
   применяет opacity, transform, brightness/saturate и polygon clip-path.
   [Код отрисовки](../../packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnPaint.kt),
   [эффекты](../../packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnEffects.kt).
2. Статические Inter Regular, Medium, SemiBold, Bold закреплены в версии
   4.1. Android и Chromium используют одинаковые файлы. SHA-256 и
   происхождение перечислены в [описании источника](../dev/paint.md#inter-41).
   Проверка четырёх cmap через `fc-query` дала пустой список отсутствующих
   символов. Прочитанные из TTF метрики `hhea` и `OS/2 sTypo` для каждого
   веса составляют 1984 / −494 / 0 при 2048 единицах на em.
3. `KilnAnimatedStyle` применяет исходный каскад при монтировании,
   переходы и keyframes к типизированным longhand. `KilnPresence`
   сохраняет место уходящего и допускает восстановление прежнего ключа.
   Допуск кадров проверен при задержке, отмене, реверсе и reduced motion.
   Снятие интерактивности передаётся в `LayoutNode` флагом,
   CSS-каскадом и временем владеет вызывающий код.
   [Код движения](../../packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnMotion.kt),
   [вход стиля](../../packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnAnimatedStyle.kt).
4. Эталон включает 108 сценариев, из них 59 исходных, 12 текстовых, 23
   с пиксельными пробами и 14 с движением. Допуски и их обоснование
   опубликованы в [API стенда](../dev/paint.md). Геометрия текста
   совпадает, разница baseline не превышает 1 dp. Пиксельные пробы
   допускают до 3 из 255 на канал. Привязки движения в тесте выводят
   промежуточную ширину на расчёт реальной flex-коробки.
5. Наблюдения относятся к Chromium и Robolectric NATIVE mdpi. Проверка
   на Android, производительность GPU и измерения фокуса входят в
   другие этапы. Эмулятор и ТВ не использовались.

## Измерения

Chromium 145.0.7632.6 и Robolectric API 35, mdpi. Значения высоты относятся
ко всей коробке, baseline к первой строке, единица dp.

| Сценарий | Chromium, высота / baseline | Compose, высота / baseline |
| --- | ---: | ---: |
| Герой 34/40 | 80 / 32 | 80 / 32 |
| Описание 15/22 | 44 / 16 | 44 / 16 |
| Карточка, две строки 12/15 | 30 / 12 | 30 / 12 |
| Карточка, одна строка 12/15 | 15 / 12 | 15 / 12 |
| Пункт навигации 14/18 | 18 / 14 | 18 / 14 |
| Кнопка 14/18 | 18 / 14 | 18 / 14 |
| Заголовок подробностей 40/46 | 92 / 37 | 92 / 38 |
| Метаданные 13/18 | 18 / 14 | 18 / 14 |
| Название ряда 18/24 | 24 / 18 | 24 / 19 |
| Бейдж 12/16 | 16 / 12 | 16 / 12 |
| Явный перенос 15/22 | 44 / 16 | 44 / 16 |
| Схлопывание пробелов 14/18 | 18 / 14 | 18 / 14 |

Две попытки измерения `40/46` через Compose Paragraph дали одинаковый
результат. В первой включены `includeFontPadding=false` и
`Alignment.Center / Trim.None`. Во второй явно задан
`LineHeightStyle.Mode.Fixed`. На двух строках разница 4 dp по суммарной
высоте и 2 dp по первой базовой линии. По решению координатора задан
отдельный расчёт CSS line boxes по метрикам Inter, сохранился перенос и
shaping Compose. После коррекции высота обеих строк совпала,
расхождение baseline стало 1 dp. Фикстура и допуск сохранены.

## Прогоны

| Команда | Exit | Время | Результат |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 0,140 с по pnpm | Lockfile принят |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden` | 0 | 2,793 с для запуска вместе с измерением TTF | Эталон записан |
| `env -u PLAYWRIGHT_BROWSERS_PATH bash --noprofile --norc -c 'PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check'` | 0 | 3,402 с | Побайтное совпадение, 71 случай |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 21 с | 59 исходных случаев до подключения текстовых фикстур |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 1 | 8 с | Исправлена ошибка компиляции типа ключа alignment line |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 1 | 24 с | Текстовый тест, первая попытка |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 1 | 42 с | Текстовый тест, явный Fixed |

Финальные команды Chromium и JS выполнялись через
`bash --noprofile --norc -c` с указанным кэшем браузера.

| Команда | Exit | Время | Результат |
| --- | ---: | ---: | --- |
| `pnpm typecheck` | 0 | <1 с | Typecheck через tsrs |
| `pnpm test` | 0 | 2,763 с | 37 тестов |
| `pnpm --dir fixtures/web-app build` | 0 | 0,291 с по Vite | 55 модулей |
| `python3 tools/check-spec.py` | 0 | <1 с | 96 свойств, 20 CSS-фикстур, 22 диагностики, 13 сценариев фокуса |
| `pnpm -r why typescript` | 0 | <1 с | Пусто |
| `pnpm -r why lightningcss` | 0 | <1 с | Пусто |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness exec playwright install chromium --only-shell` | 0 | 1 с | Playwright использовал кэш Chromium |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden` | 0 | 4,464 с | Записан эталон движения и отрисовки |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | 0 | 4,733 с | Побайтное совпадение всех 108 сценариев |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 18,353 с | Robolectric NATIVE, 94 сценария layout/paint/text, 14 браузерных сценариев движения и 3 проверки рантайма |
| `./gradlew -p fixtures/android-app assembleDebug --no-daemon` | 0 | 10,079 с | Debug APK с четырьмя TTF и OFL |
| `python3 tools/check-privacy.py` | 0 | <1 с | 0 совпадений |

Ссылки проверены по относительным путям. Скрипт
`docs/agents/check-links.py` в рабочем дереве отсутствует.

## Мутации

Команды `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.runtime.LayoutParityTest --no-daemon`
(первые три строки) и `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.runtime.MotionParityTest --no-daemon`
(следующие три строки). В каждом запуске включалась одна мутация.
После запуска исходный код восстанавливался.

| Мутация | Exit | Время | Фикстура и наблюдаемая ошибка |
| --- | ---: | ---: | --- |
| Использовать естественную высоту Compose | 1 | 18,81 с | Герой 82 вместо 80 dp |
| Принудительно обнулить радиусы | 1 | 19,16 с | Угол постера, разница 32 на канал |
| Принудительно сделать группу непрозрачной | 1 | 19,36 с | Hero opacity, разница 94 на канал |
| Игнорировать задержку | 1 | 17,32 с | Hero delay, opacity 0,2 вместо 0 |
| Использовать полное время на реверсе | 1 | 15,03 с | Rail reverse, 145,5 вместо 135 dp |
| Сразу удалять уходящий ключ | 1 | 13,84 с | Presence, отсутствует слот постера в фазе ухода |

## Среда и зависимости

Node v24.15.0, pnpm 12.5.1, Gradle 9.9.1, JDK 21, AGP 9.5.1,
Kotlin 2.4.21. Новых Gradle- и npm-зависимостей нет. Compose 1.12.1
и Playwright 1.58.2 используют Apache-2.0, Robolectric 4.16.1 MIT.
Inter 4.1 распространяется по SIL OFL 1.1, лицензия из архива приложена.

Размытые тени растеризуются в кэшированный bitmap на программном Canvas.
Это сохраняет размытие при выводе на аппаратный Canvas, в котором
`Paint.setMaskFilter` не поддерживается.
[Таблица совместимости Android](https://developer.android.com/develop/ui/views/graphics/hardware-accel#unsupported).

## Ограничения

- Проверены точки изображения и вычисленные значения в контролируемом
  времени. Визуальная эквивалентность всех сочетаний свойств, глифов и
  кадров на устройстве требует проверки в KILN-09.
- API движения принимает каскад и время от владельца узла. Генерация
  привязок, автоматический выбор платформенного режима reduced motion
  и сценарии фокуса относятся к интеграции.
- Гарантия исключения из интерактивности относится к модификаторам
  `LayoutNode` и семантике текста. Переданное дерево Compose `content`
  используется как пассивное содержимое.
- Перенос и разбиение текста делает Android Paragraph, поэтому
  совпадение границ переноса для всех языков, включая `keep-all`,
  остаётся непроверенным.

## Открытые вопросы

Q1. Метрики, аппаратная отрисовка и стоимость дорогих эффектов
на Android проверяются в KILN-09.
