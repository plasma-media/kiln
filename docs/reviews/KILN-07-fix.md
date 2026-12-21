# KILN-07-fix — исправления по ревью KILN-07-R1

> **Основание:** `docs/reviews/KILN-07-R1.md` (3 P1: F1–F3; 5 P2: F4–F8), пробы `2794766`.
> **Дата:** 2026-12-22
> **Ветка:** `kiln-07-fix`

## 1. Находки → что сделано → тест → свидетельство

| Находка | Приоритет | Что сделано (`file:line`) | Тест | Свидетельство |
| --- | --- | --- | --- | --- |
| **F1** — `status == "error"` при `staleTime > 0` не перезапрашивался на JVM | P1 | `KilnQuery.kt:148-151`: `isFresh()` проверяет `entry.state.value.status != "error"`. | `KilnDataTest.disabledObserverKeepsCachedDataAndErrorStateKeepsItsPreviousValue`, дифференциальная фикстура `data_query_parity` (Node + JVM), `packages/runtime-web/test/data.test.ts` | Node и JVM возвращают `calls=1, recovered="ep3", status="success"`; мутация `P1-M1` убита (`exit=1`). |
| **F2** — `invalidateQueries` во время refetch наблюдателя отменял параллельный `fetchQuery` с `CancellationException` | P1 | `KilnQuery.kt:86-89, 139-146, 224-239, 290-296`: обёртка `FetchTask(deferred, supersededBy)`. При замене задачи в `invalidateQueries` старая задача связывается с новой; цикл в `fetch()` переподключается к `supersededBy`, а `CancellationException` пробрасывается только при отмене вызывающей корутины или `close()`. | `KilnDataTest.invalidateQueriesDuringObserverRefetchResolvesConcurrentFetchQuery`, `KilnDataTest.cancellingFetchQueryCallerStillThrowsCancellationException`, `packages/runtime-web/test/data.test.ts` | Параллельный `fetchQuery` получает `"v2"` (паритет с TanStack v5), отмена самого вызывающего по-прежнему бросает `CancellationException`; мутация `P1-M2` убита (`exit=1`). |
| **F3** — неподдерживаемые методы DOM `Headers` (`forEach`, `entries`, `append`) проходили без `KLOG0020` | P1 | `packages/logic/src/analyzer.ts:2536-2547`: для `KilnFetchHeaders` любой метод вне `["get", "has"]` (а также опциональный вызов) отклоняется диагностикой `KLOG0020` с точной позицией. | `packages/logic/test/fixtures-negative.ts` (`data_headers_foreach`, `data_headers_entries`, `data_headers_append`) | Все 3 негативные фикстуры выдают `KLOG0020` на точной позиции UTF-16; мутация `P1-M3` убита (`exit=1`). |
| **F4** — секундное усечение `gcTime` в Soil (`inWholeSeconds`) | P2 | `KilnQuery.kt:96, 118-125, 134-144`: `soilTtl` округляется вверх до `≥ 1 s` (`ceil(retention / 1000.0)`), чтобы Soil не выбрасывал подсекундные записи мгновенно, а точное миллисекундное истечение проверяется через `entry.expiresAt = now() + entry.retention` в `idleEntry()` и `trimMemory(critical = false)`. Обновлён `docs/dev/data.md`. | `KilnDataTest.subSecondGcTimeRetainsEntryUntilMillisecondExpiry`, `data_query_parity` (Node + JVM), `packages/runtime-web/test/data.test.ts` | `gcTime = 500 ms` сохраняется сразу после `fetchQuery`, `gcTime = 40 ms` истекает через `80 ms`. |
| **F5** — вспышка `pending` на первом кадре и отсутствие тестов `KilnQueries.kt` | P2 | `KilnQuery.kt:311-315`: добавлен синхронный снимок `peekState<T>(queryKey)`. `KilnQueries.kt:48-77`: `rememberQuery` и `rememberInfiniteQuery` передают `peekState` как начальное значение `collectAsState(initial)`. Добавлен Robolectric/Compose набор `KilnQueriesTest.kt`. | `KilnQueriesTest.rememberQueryRendersCachedDataOnFirstFrameWithoutPendingFlash`, `rememberInfiniteQueryRendersCachedPagesOnFirstFrameWithoutPendingFlash`, `rememberQueryCancelsInFlightRequestWhenLeavingComposition` | На первом кадре композиции `status == "success"` с кешированными данными, `pending` не наблюдается ни на одном кадре; мутация `P2-M4` убита (`exit=1`). |
| **F6** — `TRIM_MEMORY_UI_HIDDEN` сбрасывал кеш; жёсткий лимит 50 неактивных записей | P2 | `KilnQuery.kt:71-85, 355-383`: `KilnQueryClient(idleCapacity: Int = DEFAULT_IDLE_CAPACITY)` с `DEFAULT_IDLE_CAPACITY = 256` и `trimMemory(critical: Boolean = true)` (`false` → вытеснение только истёкших, `true` → `idle.clear()`, активные не трогаются). `KilnQueries.kt:21-45`: `rememberQueryClient(idleCapacity)` различает уровни `ComponentCallbacks2` (`TRIM_MEMORY_UI_HIDDEN` и умеренные → `critical = false`, `TRIM_MEMORY_RUNNING_CRITICAL` / `TRIM_MEMORY_COMPLETE` / `onLowMemory` → `critical = true`). **Обоснование 256 по Plasma:** на Главной ТВ Plasma (`TmdbCatalogProvider.SECTIONS` + `GENRE_ROWS`) 8 основных + 7 жанровых = 15 каталожных рядов + 4 локальных ряда («Продолжить», рекомендации, «Далее», избранное) = 19 рядов; с дозагрузкой 3–5 страниц на ряд (60–95 записей), открытыми карточками/сезонами/рекомендациями (50–100 записей) и списками жанров/фильтров (10–20 записей) сессия занимает ~150–215 записей, поэтому 256 исключает молчаливое вытеснение на Главной ТВ при ограниченном потреблении памяти. | `KilnDataTest.idleCacheCapacityExceedsFiftyAndIsConfigurable`, `KilnDataTest.trimMemoryRespectsPressureLevelAndKeepsActiveEntries`, `KilnQueriesTest.rememberQueryClientHandlesTrimMemoryLevels` | 81+ неактивных записей сохраняются без вытеснения; `idleCapacity = 4` вытесняет по лимиту; `TRIM_MEMORY_UI_HIDDEN` сохраняет валидный кеш и удаляет только истёкшие; `RUNNING_CRITICAL` и `COMPLETE` очищают неактивные, сохраняя активные. |
| **F7** — ложный `KLOG0020` на неаннотированной переменной `init` | P2 | `packages/logic/src/analyzer.ts:2245-2277`: структурная проверка объектного типа `init` (поля ограничены `method`/`headers`/`body`, без массивов/кортежей/индексных сигнатур/сигнатур вызова). `packages/logic/src/emit-kotlin.ts:24, 697-729`: конвертация структурно совместимой записи в `KilnFetchInit(...)` и backtick-экранирование дефисных имён полей заголовков в `ktIdent`. | `fixtures-positive-07.ts` (`data_http` использует неаннотированную переменную `opts` с дефисными заголовками на Node и JVM), `fixtures-negative.ts` (`data_init_var_invalid` → `KLOG0020`) | `data_http` компилируется и проходит побайтно на Node и JVM; невалидная переменная `opts` с `credentials` отклоняется с `KLOG0020`. |
| **F8** — 7 из 8 мутаций ревьюера выжили | P2 | Добавлены проверки скрытия `set-cookie`/`set-cookie2` (M1/M2), запрета повторного `response.text()` (M3/M4), `invalidateQueries({ exact: true })` (M5), микротасковой гонки отмены `invoke` после завершения обработчика (M7) и ожидания асинхронного `onSuccess` в `executeMutation` (M8). | `data_http`, `data_query_parity`, `KilnDataTest`, `packages/runtime-web/test/data.test.ts` | Все 8 мутаций ревьюера M1–M8 + 4 свои мутации убиты (`exit = 1`, см. раздел 2). |

Исходные пробы ревьюера (`packages/logic/test/review-kiln-07-r1.ts`, `packages/runtime-logic/test/review-kiln-07-r1.kt`, `packages/runtime-web/test/review-kiln-07-r1.ts`) сохранены без удаления; каждый воспроизводимый сценарий перенесён в штатные наборы с ожиданиями по семантике TanStack Query v5.

## 2. Мутации

Каждая мутация вносилась по одной и откатывалась через `git checkout -- <файл>`.
Переменная окружения для Node-команд: `PATH="$HOME/.local/share/fnm/node-versions/v26.15.0/installation/bin:$PATH"`.

| ID | Цель и файл | Мутация | Код | Время | Убивший тест |
| --- | --- | --- | ---: | ---: | --- |
| M1 | JVM `KilnFetch.kt` | Убрать фильтрацию `set-cookie`/`set-cookie2` | 1 | 9,12 с | `KilnDataTest.fetchHidesSetCookieHeadersAndRejectsSecondBodyRead`, `LogicDifferentialTest` |
| M2 | Node `runtime-web/src/data.ts` | Убрать фильтрацию `set-cookie`/`set-cookie2` в `headers.get` | 1 | 3,28 с | `data.test.ts` (`kilnFetch hides set-cookie...`), `differential.test.ts` (`data_http`) |
| M3 | JVM `KilnFetch.kt` | Убрать проверку повторного чтения `consumed.compareAndSet` в `text()` | 1 | 7,77 с | `KilnDataTest.fetchHidesSetCookieHeadersAndRejectsSecondBodyRead`, `LogicDifferentialTest` |
| M4 | Node `runtime-web/src/data.ts` | Убрать проверку `if (consumed)` в `text()` | 1 | 3,27 с | `data.test.ts` (`kilnFetch hides set-cookie...`), `differential.test.ts` (`data_http`) |
| M5 | JVM `KilnQuery.kt` | Игнорировать `exact = true` в `matches()` | 1 | 9,30 с | `KilnDataTest.invalidateQueriesExactMatchesOnlyExactKey`, `LogicDifferentialTest` (`data_query_parity`) |
| M6 | JVM `KilnQuery.kt` | Сместить счётчик ретраев (`--remaining <= 0`) | 1 | 6,87 с | `KilnDataTest`, `LogicDifferentialTest` |
| M7 | Node `runtime-web/src/data.ts` | Убрать `kilnCheckAbort(null, signal)` после завершения обработчика `invoke` | 1 | 0,19 с | `data.test.ts` (`invoke rejects if signal aborts after handler resolves before resumption`) |
| M8 | Node `runtime-web/src/query.ts` | Убрать `await` перед `options.onSuccess?.(...)` в `kilnExecuteMutation` | 1 | 3,31 с | `data.test.ts` (`kilnExecuteMutation awaits async onSuccess...`), `differential.test.ts` (`data_query_parity`) |
| P1-M1 | JVM `KilnQuery.kt` (F1) | Убрать `entry.state.value.status != "error" &&` в `isFresh()` | 1 | 7,92 с | `KilnDataTest.disabledObserverKeepsCachedDataAndErrorStateKeepsItsPreviousValue`, `LogicDifferentialTest` (`data_query_parity`) |
| P1-M2 | JVM `KilnQuery.kt` (F2) | Убрать связывание `superseded.supersededBy = started` в `invalidateQueries()` | 1 | 7,42 с | `KilnDataTest.invalidateQueriesDuringObserverRefetchResolvesConcurrentFetchQuery` |
| P1-M3 | Compiler `analyzer.ts` (F3) | Убрать диагностику `KLOG0020` на неподдерживаемых методах `KilnFetchHeaders` | 1 | 3,15 с | `differential.test.ts` (`logic compiler negative profile fixtures`) |
| P2-M4 | Compose `KilnQueries.kt` (F5) | Заменить `flow.collectAsState(initial)` на `flow.collectAsState(KilnQueryState())` в `rememberQuery` | 1 | 11,75 с | `KilnQueriesTest.rememberQueryRendersCachedDataOnFirstFrameWithoutPendingFlash` |

## 3. Прогоны (финальное состояние)

Переменная окружения для Node/pnpm/Playwright: `PATH="$HOME/.local/share/fnm/node-versions/v26.15.0/installation/bin:$PATH"`.

| Команда | Код | Время | Ключевой вывод |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 0,02 с | Lockfile up to date |
| `pnpm typecheck` | 0 | 0,09 с | `tsrs -p tsconfig.json`, 0 ошибок |
| `pnpm test` | 0 | 7,43 с | `tests 73, pass 73, fail 0` |
| `pnpm --dir packages/logic run test:diff` | 0 | 25,19 с | 153 позитивных, 76 негативных, golden и карты (Node + JVM), `pass 6, fail 0` |
| `./gradlew -p packages/runtime-logic test --no-daemon` | 0 | 7,38 с | `DoubleFormatter Node parity: checked=2000 mismatches=0`, `BUILD SUCCESSFUL` |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 20,20 с | `BUILD SUCCESSFUL` (включая `KilnQueriesTest`) |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 2,13 с | Chromium contracts passed |
| `./gradlew -p fixtures/android-app assembleDebug --no-daemon` | 0 | 21,80 с | `BUILD SUCCESSFUL` |
| `pnpm --dir fixtures/web-app build` | 0 | 0,46 с | `vite build` (`dist/assets/index-*.js 35.90 kB`) |
| `python3 tools/check-spec.py` | 0 | 0,06 с | `spec: OK (96 CSS-свойств, 22 CSS-фикстур, 55 диагностик, 18 сценариев фокуса)` |
| `python3 tools/check-privacy.py` | 0 | <1 с | Запущен последним после финализации отчёта |

## 4. Что НЕ проверено и почему

- Физические ТВ-устройства — запрещены правилами без отдельного разрешения владельца.
- Повторный инструментальный smoke на эмуляторе `tv36x64` (`-port 5580`) — не запускался, так как транспортный код `KilnFetch`/`OkHttp` не изменялся, а все изменения затронули логику адаптера `KilnQuery`, Compose-рантайм `KilnQueries` и компилятор `packages/logic`, полностью покрытые JVM, Robolectric/Compose и `assembleDebug`.

## 5. Риски и вне объёма

- **Вне объёма:** существующие предупреждения компилятора Kotlin в `KilnFocusModifierTest.kt:101`, `ProcessDeathRestoreTest.kt:149` и `KilnLogicRuntime.kt:545`.
- **Риски:** в `KilnQuery.kt` используется публичный `QueryCache(capacity)` Soil с округлением `soilTtl` вверх до `≥ 1 s` и проверкой миллисекундного `expiresAt` в адаптере — при больших объёмах подсекундных записей они физически освобождаются из `QueryCache` либо при обращении, либо при `trimMemory(critical = false)`, либо через 1 с по внутреннему TTL Soil.

## 6. Инструменты и изменённые файлы

- **Инструменты:** Node `v26.15.0` (fnm), `pnpm 12.5.1`, `tsrs 7.1.0`, Gradle `9.9.1`, Kotlin `2.4.21`, Robolectric `4.16.1`.
- **Изменённые и добавленные файлы:**
  - `packages/runtime-logic/src/main/kotlin/app/kiln/logic/KilnQuery.kt`
  - `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnQueries.kt`
  - `packages/logic/src/analyzer.ts`
  - `packages/logic/src/emit-kotlin.ts`
  - `packages/logic/test/fixtures-negative.ts`
  - `packages/logic/test/fixtures-positive-07.ts`
  - `packages/logic/test/differential.test.ts`
  - `packages/runtime-logic/src/test/kotlin/app/kiln/logic/KilnDataTest.kt`
  - `packages/runtime-logic/src/test/kotlin/app/kiln/logic/LogicDifferentialTest.kt`
  - `packages/runtime-compose/src/test/kotlin/app/kiln/runtime/KilnQueriesTest.kt` (новый)
  - `packages/runtime-web/test/data.test.ts`
  - `docs/dev/data.md`
  - `docs/reviews/KILN-07-fix.md` (новый)
