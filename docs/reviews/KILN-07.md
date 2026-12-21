# KILN-07

## Проба Soil

Сценарии взяты из Главной Plasma. Ряд каталога загружается один раз на ключ, догружает страницу при приближении фокуса к концу и отменяет ожидающие запросы при уходе. Для «Продолжить просмотр» нужен ключ истории и запись свежих данных после изменения позиции.

| Сценарий | TanStack Solid Query | Soil и адаптер Kiln | Совпало |
| --- | --- | --- | --- |
| Два параллельных читателя ряда | Одна загрузка и одно значение | Одна операция на ключ, два ожидания | Да, `data_query` |
| `staleTime` и `gcTime` | Свежий ряд повторно не загружается, запись с нулевым TTL исчезает | Свежесть проверяет адаптер, TTL неактивной записи хранит Soil | Да, `data_query` |
| `enabled: false` | Наблюдатель читает кеш без автоматической загрузки | Подписчик получает последнее состояние без запуска запроса | Да, `soil-reference`, `KilnDataTest` |
| Инвалидация `["catalog"]` | Обновляет ряд и оставляет свежую историю | Префикс инвалидирует соответствующие записи, мутация дожидается `onSuccess` | Да, `data_query` |
| Два ретрая | Успех после двух ответов с ошибкой | Третья попытка возвращает данные | Да, `data_query` |
| `initialPageParam` и `getNextPageParam` | Страница 1, затем 2, затем конец | Совпадают страницы и вычисленный конец | Да, `data_query` |
| Уход последнего владельца | AbortSignal отменяет HTTP и закрывает ответ | Отмена корутины достигает `call.cancel()` и освобождает соединение | Да, `data.test.ts`, `KilnDataTest`, эмулятор |
| Ошибка обновления истории | Статус `error`, данные истории доступны | Статус `error`, последнее значение хранится до GC | Да, `soil-reference`, `KilnDataTest` |
| Запись в отсутствующий ключ | `setQueryData` создаёт запись | Soil `updateQueryData` бездействует, адаптер создаёт запись | Да, `SoilProbeTest`, `data_query` |

В пробе вызовов Soil сравнили также снятие последней подписки во время обновления при `keepAliveTime = 0`. Корутина отменилась, чтение вернуло сохранённый ряд. В итоговом рантайме используется Soil `QueryCache` для хранения неактивных записей. Поверх него адаптер обеспечивает поведение TanStack на активных ключах и вставку при `setQueryData`.

Версии и лицензии проверены по POM Maven Central для `com.soil-kt.soil:query-core-jvm:1.0.0-alpha15` и `query-core-android:1.0.0-alpha15` (Apache-2.0), LICENSE в npm-архивах `@tanstack/solid-query@5.108.9`, `@tanstack/query-core@5.108.9`, `solid-js@1.9.21`, `seroval@1.6.12` и `seroval-plugins@1.6.12` (MIT). Для HTTP по POM проверены `okhttp-coroutines:5.5.1`, `okhttp-jvm:5.5.1`, `mockwebserver3:5.5.1`, `okio-jvm:3.18.1` и транзитивная зависимость Soil `kotlinx-coroutines-swing:1.11.0` (Apache-2.0). В архиве исходников `okhttp-coroutines:5.5.1` проверен `ExecuteAsync.kt`: обработчик отмены вызывает `Call.cancel()`, а callback отмены при возобновлении закрывает ответ через `closeQuietly()`.

Проба R8 в отдельном checkout. В базовой сборке включён `isMinifyEnabled`. В пробе Activity вызывала `SwrCache.prefetchQuery`, `updateQueryData`, `invalidateQueriesBy` и `gc(High)` для одного ключа каталога. Для повтора добавьте `implementation("com.soil-kt.soil:query-core:1.0.0-alpha15")` в зависимости APK и в `onCreate` после `super.onCreate` выполните фрагмент ниже. Это замер достижимого кода пробы на базе `8a44d90`.

```kt
val cache = soil.query.SwrCache(soil.query.SwrCacheScope())
val id = soil.query.QueryId<String>("catalog", "trending")
val row = soil.query.buildQueryKey(id) { "catalog row" }
cache.prefetchQuery(row)
cache.updateQueryData(id) { uppercase() }
cache.invalidateQueriesBy(id)
cache.gc(soil.query.core.MemoryPressureLevel.High)
```

| Команда | Код | Время | APK |
| --- | ---: | ---: | ---: |
| `./gradlew -Dorg.gradle.jvmargs=-Xmx1800m -p fixtures/android-app assembleRelease` | 0 | 64 с | 2 513 385 байт |
| `./gradlew -Dorg.gradle.jvmargs=-Xmx1800m -p fixtures/android-app assembleRelease` — с Soil | 0 | 18 с | 2 578 921 байт |

Прирост 65 536 байт (64 КиБ), порог 300 КиБ соблюдён. Первые прогоны `./gradlew -p fixtures/android-app assembleRelease` завершились с exit 1 (15 с, синтаксис DSL Gradle, затем 38 с, heap 512 МиБ при R8). Замер выполнен с исправленным DSL и heap 1800 МиБ.

## Что реализовано

1. [HTTP](../../packages/runtime-logic/src/main/kotlin/app/kiln/logic/KilnFetch.kt) и [веб-граница](../../packages/runtime-web/src/data.ts). `data_http` сверяет метод и тело POST, статус, заголовки, текст, декодирование DTO и ошибку JSON. KLOG0020 отклоняет неподдерживаемые операции.
2. [Кеш запросов](../../packages/runtime-logic/src/main/kotlin/app/kiln/logic/KilnQuery.kt), [веб-адаптер](../../packages/runtime-web/src/query.ts) и [Compose](../../packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnQueries.kt). Эмиттеры понижают API логики на обе цели. Веб-сборка сохраняет отдельный peer Solid 1 у TanStack Query v5, а экран использует Solid 2.
3. [Мост команд](../../packages/runtime-logic/src/main/kotlin/app/kiln/logic/KilnInvoke.kt). `data_invoke` проверяет успех, доменную ошибку, неподходящий ответ, исключение обработчика и `unsupported`. Написание типизированных обёрток и JNI остаётся задачей ядра приложения. KLOG0021 отклоняет отсутствующие и несовместимые с JSON типы.
4. [Проверка Node/JVM](../../packages/logic/test/differential.test.ts) и [эмулятор](../../fixtures/android-app/data-smoke.sh). Фикстуры Node используют локальный HTTP-сервер с теми же ответами, что MockWebServer на JVM. Суммарно 152 позитивные и 72 негативные фикстуры. Smoke для `tv36x64` через `emulator-5580` получил `row-1|row-1|row-2` по `10.0.2.2` и дождался разрыва HTTP-соединения после ухода из композиции. JVM-тест отдельно наблюдает `EventListener.canceled` и `connectionReleased`. На физических устройствах прогонов не было.

## Расхождения с полным API

Поддерживаемый контракт и ограничения перечислены в [профиле данных](../dev/data.md). Существенные ограничения первого среза — плоские ключи из примитивов и ограничение Soil на 50 неактивных записей. Браузер применяет собственные CORS и cookies. Обе цели буферизуют тело HTTP. Эмиттеры TSX будут подключать Compose API в KILN-08.

## Проверки

Node `26.15.0`, pnpm `12.5.1`, Gradle `9.9.1`, JDK `21.0.13.1`. Перед командами использовался `export PATH="$HOME/.local/share/fnm/node-versions/v26.15.0/installation/bin:$PATH"`.

| Команда | Код | Время | Результат |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 1 с | Lockfile принят |
| `pnpm typecheck` | 0 | 0 с | tsrs без диагностик |
| `pnpm test` | 0 | 7 с | 69 тестов прошли |
| `pnpm --dir packages/logic run test:diff` | 0 | 12 с | 152 Node/JVM, 72 негативные, golden и карты |
| `./gradlew -p packages/runtime-logic test --no-daemon` | 0 | 7 с | LogicDifferentialTest, KilnDataTest и SoilProbeTest прошли |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 44 с | JVM-набор Compose прошёл |
| `./gradlew -p packages/gradle-plugin test --no-daemon` | 0 | 7 с | Набор Gradle-плагина прошёл |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | 0 | 9 с | 108 проверок Chromium |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 0 | 2 с | 18 сценариев Chromium |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 7 с | Реактивная локаль и браузерные маршруты |
| `./gradlew -p fixtures/android-app assembleDebug` | 0 | 5 с | Debug APK собран |
| `./gradlew -p fixtures/android-app assembleDebugAndroidTest` | 0 | 3 с | Instrumentation APK собран |
| `bash fixtures/android-app/data-smoke.sh` | 0 | 6 с | KILN_DATA_SMOKE_OK, эмулятор остановлен |
| `./gradlew -Dorg.gradle.jvmargs=-Xmx1800m -p fixtures/android-app assembleRelease` | 0 | 21 с | 2 556 079 байт. Smoke Activity входит только в debug |
| `pnpm --dir fixtures/web-app build` | 0 | 2 с | Vite собрал production bundle |
| `pnpm -r why typescript` | 0 | 0 с | Пустой вывод |
| `pnpm -r why lightningcss` | 0 | 0 с | Пустой вывод |
| `python3 tools/check-spec.py` | 0 | 0 с | 55 диагностик, spec OK |
| `python3 /tmp/kiln07-links.py docs/dev/data.md docs/dev/logic.md docs/reviews/KILN-07.md` | 0 | 0 с | Относительные ссылки ведут к существующим файлам |

Первые сборки Vite и браузерных контрактов падали на `solid-js/web` из-за принудительного объединения Solid 1 и Solid 2 в резолвере. После исправления обе команды прошли. Первый вариант smoke (exit 1 за 20 с) одновременно держал медленный ряд и ждал инвалидацию всего префикса каталога. Инвалидация ждала и медленный ряд. В итоговом smoke медленный ряд появляется после проверки инвалидации. Отдельная проба Chromium через `bash /tmp/kiln07-browser.sh` с `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright` прошла за 1 с (exit 0), два HTTP-запроса подтвердили дедупликацию и инвалидацию по префиксу.

### Мутации

Изменения применялись по одному в отдельном checkout. Для Node, кроме отмены, запускалась `node --test packages/logic/test/differential.test.ts`. Для JVM, кроме отмены, запускалась `./gradlew -p packages/runtime-logic test --no-daemon --tests '*LogicDifferentialTest'`. Для отмены команды были `node --test packages/runtime-web/test/data.test.ts` и `./gradlew -p packages/runtime-logic test --no-daemon --tests '*KilnDataTest'`. Все 16 прогонов завершились с exit 1 из-за тестовых отказов. После отката зелёные прогоны приведены выше.

| Мутация | Node | JVM |
| --- | --- | --- |
| Сломать дедупликацию, вернуть другому владельцу 999 | `data_query`, 3,2 с | `data_query`, 14,3 с |
| Обнулить `staleTime` на вебе, инвертировать сравнение возраста на JVM | `data_query`, 3,2 с | `data_query`, 11,9 с |
| Подменить префикс точным сравнением | `data_query`, 3,1 с | `data_query`, 17,6 с |
| Убрать сигнал отмены из HTTP на вебе, пропустить `call.cancel()` при чтении тела на JVM | Таймаут закрытия ответа, 2,7 с | Таймаут наблюдения отмены, 13,2 с |
| Подменить доменную ошибку `invoke` на `unsupported` | `data_invoke`, 6,2 с | `data_invoke`, 7,5 с |
| Обнулить число повторов | `data_query`, ошибка первого запроса, 4,7 с | `data_query`, ошибка первого запроса, 6,7 с |
| Удержать запись с `gcTime = 0` минимум 60 с | `data_query`, 10,9 с | `data_query`, 6,6 с |
| Вместо следующей страницы перезагрузить текущую на вебе, вернуть конец на JVM | `data_query`, 9,4 с | `data_query`, 6,6 с |

### Конфиденциальность

`python3 tools/check-privacy.py` — exit 0, менее секунды, `privacy: 0 hits`.
