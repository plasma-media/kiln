# KILN-07

## Проба Soil

Сценарии взяты из Главной Plasma. Ряд каталога загружается один раз на ключ, догружает страницу при приближении фокуса к концу и отменяет ожидающие запросы при уходе. Для «Продолжить просмотр» нужен ключ истории и запись свежих данных после изменения позиции.

| Сценарий | TanStack | Soil alpha15 |
| --- | --- | --- |
| Запись в отсутствующий ключ | `setQueryData` создаёт запись | `updateQueryData` бездействует, нужна вставка на уровне адаптера |
| Уход последнего подписчика при обновлении | Отменяет активную загрузку с сигналом | При `keepAliveTime = 0` отменяет корутину, в пробе сохранил последний результат |

Версии и лицензии проверены по POM Maven Central для `com.soil-kt.soil:query-core-jvm:1.0.0-alpha15` и `query-core-android:1.0.0-alpha15` (Apache-2.0), LICENSE в npm-архивах `@tanstack/solid-query@5.108.9`, `@tanstack/query-core@5.108.9` и `solid-js@1.9.21` (MIT).

Проба R8 в отдельном checkout. В базовой сборке включён `isMinifyEnabled`. В пробе Activity вызывала `SwrCache.prefetchQuery`, `updateQueryData`, `invalidateQueriesBy` и `gc(High)` для одного ключа каталога. Это замер достижимого кода пробы.

| Команда | Код | Время | APK |
| --- | ---: | ---: | ---: |
| `./gradlew -Dorg.gradle.jvmargs=-Xmx1800m -p fixtures/android-app assembleRelease` | 0 | 64 с | 2 513 385 байт |
| `./gradlew -Dorg.gradle.jvmargs=-Xmx1800m -p fixtures/android-app assembleRelease` — с Soil | 0 | 18 с | 2 578 921 байт |

Прирост 65 536 байт (64 КиБ), порог 300 КиБ соблюдён.
