# KILN-04c — рантайм фокуса и ввода

## Приёмка

| Контракт | Реализация | Свидетельство |
| --- | --- | --- |
| Регистрация и подтверждение | `focusId`, проверка дубликатов, фильтр scope и доступности, нативные `FocusRequester` / `activeElement`. Наблюдатель Compose установлен до `focusRequester` и `focusable`. | `FocusScenarioTest`, Chromium runner. Цепочка Compose проверяется каждым переходом с ожиданием callback. |
| Граф и режимы ряда | `KilnFocus` / `FocusController` реализуют порядок, границы, память ряда, колонку и ограниченный группой пространственный поиск. | `rail-row`, `shelf-memory`, `shelf-memory-clamp`, `grid-column`, `leaving-node`. |
| Восстановление и публикация | Запрос помечается ID, epoch, revision и generation. Отменённая материализация освобождается, прежний индекс сохраняется до авторитетной публикации. Отложенные изменения рядов реализованы в `KilnFocusRows` / `FocusRows`. | `back-restore`, `removed-key`, `load-while-focused`, `loading-retains-focus`, `insert-above-focus`. |
| Модальность и удержание | Клавиши адаптеров, press/release, защита от повторной доставки OK, переключение pointer/touch. Проверка DOM читает фактический активный элемент. | `held-arrows`, `modality`, `phone-tap`, `hover-retains-anchor`. Robolectric отправляет D-pad через `KeyEvent` и тап через `MotionEvent`. |
| Overlay и Back | Стек scope с якорем открытия. Передача Back системному вводу, слою, экрану, истории. Экран и история стенда реализованы моделью. | `modal-scope`, `root-back`, `back-restore`. |
| CSS и движение | Эмиттер связывает `:focus-visible` с состоянием зарегистрированных DOM-контролов. Compose передаёт подтверждённое состояние в `KilnAnimatedStyle`. | `poster-reflow`, `FocusPaintTest`, Chromium `visual.mjs`. |
| API и сценарии | [Документация API](../dev/focus.md), [сценарии](../../spec/focus/scenarios), [схема v2](../../spec/focus/scenario.schema.json). | 17 сценариев: 13 исходных и четыре дополнительных. |

Сценарии сравнивают с одним JSON поля, объявленные в каждом ожидании. Промежуточная геометрия `poster-reflow` сравнивается с допуском 0,5 dp на Compose из-за округления координат до пикселя. Функциональные поля сравниваются точно.

## Прогоны

Команды Node выполнялись внутри `fnm exec --using=26.15.0 bash --noprofile --norc`. Gradle выполнялся из `bash --noprofile --norc`. Время указано по `real`.

| Команда | Exit | Время | Результат |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 0,097 с | Lockfile актуален, 10 проектов |
| `pnpm typecheck` | 0 | 0,086 с | tsrs |
| `pnpm test` | 0 | 3,346 с | 40 тестов |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | 0 | 4,823 с | 108 прежних эталонов Chromium |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 0 | 0,851 с | 17 сценариев и пиксельные пробы C1 |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 29,741 с | 17 сценариев, C1 и 108 прежних эталонов в допуске |
| `./gradlew -p packages/gradle-plugin test --no-daemon` | 0 | 4,909 с | Задачи актуальны |
| `./gradlew -p fixtures/android-app assembleDebug --no-daemon` | 0 | 21,755 с | Debug APK |
| `pnpm --dir fixtures/web-app build` | 0 | 0,545 с | Сборка Vite |
| `python3 tools/check-spec.py` | 0 | 0,067 с | 17 сценариев, 96 свойств, 20 CSS-фикстур, 22 диагностики |
| `pnpm -r why typescript` | 0 | 0,021 с | Пустой вывод |
| `pnpm -r why lightningcss` | 0 | 0,020 с | Пустой вывод |
| `python3 tools/check-privacy.py` | 0 | < 0,1 с | 0 совпадений |

Первый полный прогон Compose завершился с exit 1 за 20,397 с. Одновременная сборка Android fixture использовала тот же included build, и Kotlin потерял промежуточный classpath snapshot. Повтор выполнен после завершения сборки APK.

## Мутации

Каждая мутация внесена отдельно в `packages/runtime-web/src/focus.ts`, проверена командой `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` под Node 26.15.0 и отменена.

| Мутация | Exit | Время | Первое падение |
| --- | ---: | ---: | --- |
| Пропустить проверку epoch | 1 | 0,520 с | `back-restore`, шаг 3 |
| Всегда выбирать индекс 0 вместо зажима | 1 | 0,784 с | `grid-column`, шаг 3 |
| Допустить уходящий узел | 1 | 0,680 с | `leaving-node`, шаг 2 |
| Сохранить hover как D-pad якорь | 1 | 0,741 с | `hover-retains-anchor`, шаг 1 |
| Обработать промежуточный снимок как авторитетный | 1 | 0,773 с | `loading-retains-focus`, шаг 3 |
| Потерять якорь открытия модалки | 1 | 0,812 с | `modal-scope`, шаг 7 |

В Kotlin каждую мутацию вносили отдельно в `KilnFocus.kt` и откатывали после прогона. Команда из `bash --noprofile --norc`:

```sh
./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.runtime.FocusScenarioTest --no-daemon
```

| Мутация Compose | Exit | Время | Первое падение |
| --- | ---: | ---: | --- |
| Исключить epoch из сравнения запросов размещения | 1 | 15,657 с | `back-restore`, шаг 3. Устаревший запрос переводит фокус с якоря загрузки на карточку `b`. |
| Использовать индекс 0 вместо зажима | 1 | 15,087 с | `grid-column`, шаг 3. Фокус получает `d` вместо `e`. |
| Допустить уходящий узел в поиск фокуса | 1 | 14,771 с | `leaving-node`, шаг 2. Фокус получает уходящая карточка `b` вместо `c`. |
| Считать промежуточный снимок авторитетным | 1 | 15,039 с | `loading-retains-focus`, шаг 3. Теряется ожидающий запрос на карточку `f`. |

Все четыре мутации обнаружены существующими сценариями. После отката исходник Kotlin совпал с коммитом, а полный прогон `./gradlew -p packages/runtime-compose test --no-daemon` завершился с exit 0 за 20,328 с.

## Визуальная проверка

Стенд компилирует CSS для C1 в IR, передаёт разрешённые декларации в Compose, а DOM получает CSS из того же IR. На обеих целях размер контрола 60 × 40. Пять пиксельных проб на входе и выходе подтверждают двухпиксельный внутренний кант `#F4F3F8` и белый фон за границей. Compose проверяет промежуточный цвет и симметричный линейный переход фона в обе стороны. Chromium проверяет старт двух CSS transitions и конечные пиксели.

## Ограничения и открытые вопросы

- Пиксельные пробы с переключением modality покрывают C1. K2 и A3 остаются для визуальной сверки на макетах Plasma при интеграции.
- На стенде pointer move и pointer down на Compose передаются в нормализованный API. Нативные touch down/up, клавиши, запрос фокуса и callback проходят через Compose.
- Back проходит на модели истории. Native editor и predictive Back остаются за пределами текущего набора сценариев. Эмулятор и физические устройства в проверках не использовались.
- Q4 и Q5 остаются открытыми в [индексе контрактов](../../spec/README.md#открытые-вопросы).

Node 26.15.0, pnpm 12.5.1, tsrs 7.1.0, Playwright 1.58.2, Chromium 145.0.763.2.6, JDK 21.0.13.1, Gradle 9.9.1, AGP 9.5.1, Robolectric 4.16.1 с SDK 35. Compose Foundation 1.12.1 закреплён через существующий BOM 2026.09.00. POM артефактов `foundation-android` и `foundation-layout-android` указывают Apache-2.0.
