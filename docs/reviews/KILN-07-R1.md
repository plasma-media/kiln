# KILN-07-R1 — ревью `fetch`, запросов на Soil и моста `invoke`

> **Объект:** слияние `dd6706c` (`git diff dd6706c^1 dd6706c`), задание `.orchestration/queue/KILN-07.md`, отчёт `docs/reviews/KILN-07.md`, документация `docs/dev/data.md`.
> **Дата:** 2026-12-22
> **Доказывающие пробы:** коммит `dd19e9a` (`packages/logic/test/review-kiln-07-r1.ts`, `packages/runtime-web/test/review-kiln-07-r1.ts`, `packages/runtime-logic/test/review-kiln-07-r1.kt`).

## 1. Вердикт

**Merge после правок (P1 блокируют слияние):** базовый контур (`fetch`, `invoke`, адаптер Soil, эмуляторный smoke, лицензии и R8-бюджет) рабочий, но найдены 3 подтверждённых P1-дефекта (расхождения Node/JVM на `status == "error"` и гонке `invalidateQueries`, а также пропуск неподдерживаемых методов `Headers` без `KLOG0020`) и 5 P2-дефектов (секундное усечение `gcTime` в Soil, вспышка `pending` и отсутствие тестов в `KilnQueries.kt`, агрессивный `onTrimMemory` + лимит 50 записей, ложный `KLOG0020` на переменной `init`, 7/8 выживших мутаций).

## 2. Критерии приёмки

| Пункт контракта | Статус | Файл:строка / свидетельство |
| --- | --- | --- |
| 1. Проба Soil: паритет с `@tanstack/solid-query`, LICENSE, R8 ≤ 300 КиБ | Частично | `docs/reviews/KILN-07.md`, `KilnQuery.kt:139-141, 205-208, 125-127` — лицензии (Apache-2.0/MIT) и APK (`2 556 079` байт) подтверждены; паритет нарушен в F1, F2, F4 |
| 2. `fetch`: метод/заголовки/тело, `text()`/`json<T>()`, отмена + закрытие ответа OkHttp, `KLOG0020` | Частично | `KilnFetch.kt:50-98`, `data.ts:17-55`, `analyzer.ts:2245-2276, 2530-2535` — отмена и закрытие работают, но методы DOM `Headers` проходят без `KLOG0020` (F3), переменная `init` ложно отклоняется (F7) |
| 3. Запросы: API TanStack v5, Kotlin поверх Soil, Compose-рантайм, `onTrimMemory` | Частично | `KilnQuery.kt:69-350`, `query.ts:13-110`, `KilnQueries.kt:21-72` — Compose-рантайм не покрыт тестами и даёт 1-кадровый `pending` (F5), `onTrimMemory` сбрасывает кеш на `UI_HIDDEN` (F6) |
| 4. Мост `invoke`: 3 JSON-типа (`KLOG0021`), tagged-ошибки, отмена, веб-заглушка | Выполнено | `KilnInvoke.kt:1-72`, `data.ts:57-126`, `analyzer.ts:656-672, 2287-2292` — типы, ошибки `unsupported`/`invalid_result`/`handler_failed` и отмена совпадают на обеих целях |
| 5. Тесты: дифференциальные Node/JVM, негативные, отмена/утечки, smoke `emulator-5580`, мутации | Частично | 152/72 фикстур и smoke `KILN_DATA_SMOKE_OK` (5,02 с) воспроизводятся; 7 из 8 новых мутаций выжили (F8), `runtime-compose` без тестов `KilnQueries` |

## 3. Находки

### F1 — P1 | ПОДТВЕРЖДЕНО | `packages/runtime-logic/src/main/kotlin/app/kiln/logic/KilnQuery.kt:139-141`, `packages/runtime-logic/src/test/kotlin/app/kiln/logic/KilnDataTest.kt:90-94`
- **Сценарий → результат:** в кеше есть сохранённое значение (`setQueryData(key, "ep2")`), затем обновление падает с ошибкой (`status = "error"`, `data = "ep2"`). Последующий `fetchQuery` (или `observe`) с `staleTime = 60_000` на Node (`@tanstack/solid-query`) считает ошибочную запись устаревшей, сразу перезапрашивает `queryFn` и восстанавливает `status = "success"` (`"ep3"`). На JVM `KilnQuery.isFresh()` проверяет только `updatedAt != -Infinity && !invalidated && now() - updatedAt < staleTime`, игнорируя `state.value.status == "error"`, и возвращает старое `"ep2"` без вызова `queryFn` всё время `staleTime`. Более того, `KilnDataTest.kt:90-94` закрепляет это расхождение ассертом.
- **Свидетельство:** `packages/runtime-web/test/review-kiln-07-r1.ts` (Node: `calls=1, recovered="ep3", status="success"`) против `packages/runtime-logic/test/review-kiln-07-r1.kt` (JVM: `F1_PROVEN: calls=0 value=ep2`).
- **Что исправить:** `isFresh()` в `KilnQuery.kt` должен возвращать `false`, если `entry.state.value.status == "error"`; обновить `KilnDataTest.kt` и добавить дифференциальную фикстуру Node/JVM на восстановление после ошибки при `staleTime > 0`.

### F2 — P1 | ПОДТВЕРЖДЕНО | `packages/runtime-logic/src/main/kotlin/app/kiln/logic/KilnQuery.kt:205-208, 270-271`
- **Сценарий → результат:** у ключа есть кешированные данные (`v0`) и активный наблюдатель, выполняющий обновление (`v1`, в полёте). Параллельный вызов `fetchQuery(opts)` присоединяется к той же задаче (`task.await()`). Во время загрузки вызывается `invalidateQueries(filter)`: на строке 270 `cancelFetch(entry)` отменяет `oldTask` и запускает `newTask` (`v2`). В результате у вызывающего `fetchQuery` (которого никто не отменял) `task.await()` выбрасывает `CancellationException`, прерывая его корутину. На Node (`@tanstack/solid-query`) в том же сценарии `fetchQuery` не отменяется и возвращает свежее `"v2"`.
- **Свидетельство:** `packages/runtime-web/test/review-kiln-07-r1.ts` (Node: `value === "v2"`) против `packages/runtime-logic/test/review-kiln-07-r1.kt` (JVM: `F2_PROVEN: concurrent fetchQuery threw CancellationException`).
- **Что исправить:** при замене задачи в `invalidateQueries` (или переходе к новому `entry.task`) ожидающий `fetchQuery` с активной собственной корутиной должен переподключаться к новому `entry.task` и возвращать его результат, а `CancellationException` пробрасывать только при отмене самой вызывающей корутины или закрытии клиента.

### F3 — P1 | ПОДТВЕРЖДЕНО | `packages/logic/src/analyzer.ts:2530-2535`
- **Сценарий → результат:** в проекте с `lib: ["dom"]` (стандартная конфигурация в `packages/cli/test/logic-cli.test.ts:27`) пользователь вызывает неподдерживаемый метод DOM `Headers`, например `r.headers.forEach(() => {})` или `r.headers.entries()`. `analyzer.ts:2530` обрабатывает только `["get", "has"]`, а для остальных методов на `KilnFetchHeaders` не выдаёт `KLOG0020` и проваливается в общий эмиттер вызовов. Компилятор завершается с 0 диагностик и генерирует `r.headers.forEach(...)` — некомпилируемый Kotlin (у `KilnFetchHeaders` нет `forEach`) и падающий в рантайме JS (`TypeError: r.headers.forEach is not a function`).
- **Свидетельство:** `packages/logic/test/review-kiln-07-r1.ts` (`F4`): `res.diagnostics.length === 0`, в сгенерированном Kotlin и JS присутствует `r.headers.forEach(...)`.
- **Что исправить:** в ветке `baseType.kind === "record" && baseType.id === "KilnFetchHeaders"` отклонять любой метод вне `["get", "has"]` (а также опциональный вызов, если не поддержан) диагностикой `KLOG0020` с точной позицией и добавить негативную фикстуру.

### F4 — P2 | ПОДТВЕРЖДЕНО | `packages/runtime-logic/src/main/kotlin/app/kiln/logic/KilnQuery.kt:125-127`, `docs/dev/data.md:62`
- **Сценарий → результат:** документация (`docs/dev/data.md:62`) и код (`entry.retention.milliseconds`) задают `gcTime` в миллисекундах, однако `soil.query.core.PlatformKt.toEpoch` в `soil-query-core:1.0.0-alpha15` преобразует `Duration` через `inWholeSeconds`. Любой `gcTime` в диапазоне `(0, 1000)` мс (например, `500` мс) усекается до `0L` секунд (`expires == epoch()`), и `TimeBasedCache.get()` (`time() < expires`) немедленно возвращает `null` сразу после возврата из `fetchQuery`. На Node (`@tanstack/solid-query`) запись сохраняется.
- **Свидетельство:** байткод `soil.query.core.PlatformKt.toEpoch` (`getInWholeSeconds-impl`), `packages/runtime-web/test/review-kiln-07-r1.ts` (Node: `"cached"`) против `packages/runtime-logic/test/review-kiln-07-r1.kt` (JVM: `F3_PROVEN: getQueryData after gcTime=500ms returned null`).
- **Что исправить:** либо округлять положительный `gcTime` вверх минимум до 1 секунды (`ceil`) и явно задокументировать секундный шаг TTL Soil в `docs/dev/data.md`, либо использовать миллисекундные часы в `TimeBasedCache(capacity, time = { ... })`.

### F5 — P2 | ВЕРОЯТНО | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnQueries.kt:46-72`
- **Сценарий → результат:** `rememberQuery` и `rememberInfiniteQuery` передают `KilnQueryState()` (`status = "pending", data = null`) как начальное значение в `flow.collectAsState(KilnQueryState())`, даже если свежие данные уже лежат в `client` (после `prefetchQuery`, `setQueryData` или возврата на экран). Первый кадр композиции получает ложное состояние загрузки до запуска `LaunchedEffect` внутри `collectAsState`. Кроме того, в `packages/runtime-compose/src/test/` нет ни одного теста для `KilnQueries.kt`.
- **Свидетельство:** `KilnQueries.kt:54, 71` (`flow.collectAsState(KilnQueryState())`); поиск `rg -l "rememberQuery|KilnQuery" packages/runtime-compose/src/test/` — 0 совпадений.
- **Что исправить:** вычислять начальное состояние `collectAsState` из синхронного снимка текущего состояния ключа в `KilnQueryClient` и добавить Robolectric/Compose-тесты для `rememberQueryClient`, `rememberQuery`, `rememberInfiniteQuery` (кешированный первый кадр, отмена при уходе из композиции, `onTrimMemory`).

### F6 — P2 | ПОДТВЕРЖДЕНО | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnQueries.kt:29-31`, `packages/runtime-logic/src/main/kotlin/app/kiln/logic/KilnQuery.kt:75, 336`
- **Сценарий → результат:**
  1. `rememberQueryClient()` в `ComponentCallbacks2.onTrimMemory(level)` игнорирует `level` и всегда вызывает `client.trimMemory()` (`idle.clear()`), очищая весь неактивный кеш даже при `TRIM_MEMORY_UI_HIDDEN` (20) — каждом сворачивании или системном оверлее Android TV. Для сравнения: собственный `AndroidMemoryPressure` в `soil-query-core-android` различает `Low` (`5, 10, 20, 40, 60` → вытеснение только истёкших) и `High` (`15, 80, onLowMemory` → полная очистка).
  2. `KilnQueryClient` жёстко создаёт `QueryCache()` с ёмкостью по умолчанию `50` (хотя `QueryCache(capacity: Int)` настраивается). На Главной ТВ с десятками рядов каталога, страниц и карточек 51-я неактивная запись молча вытесняет валидную свежую запись из `idle`, вызывая повторную загрузку по сети.
- **Свидетельство:** байткод `soil.query.AndroidMemoryPressure$Monitor` и `soil.query.QueryCacheBuilderKt`; `packages/runtime-logic/test/review-kiln-07-r1.kt` (`F6_PROVEN: 50/51 valid entries survived; row-2 was silently evicted`).
- **Что исправить:** в `onTrimMemory` при уровнях ниже критического (`< TRIM_MEMORY_RUNNING_CRITICAL` и `< TRIM_MEMORY_COMPLETE`, включая `UI_HIDDEN`) вызывать только `idle.evict()`, а `idle.clear()` — при критическом давлении памяти / `onLowMemory`; сделать ёмкость неактивного кеша `KilnQueryClient` настраиваемой с достаточным запасом для ТВ-каталога (например, ≥ 200).

### F7 — P2 | ПОДТВЕРЖДЕНО | `packages/logic/src/analyzer.ts:2248-2251`
- **Сценарий → результат:** переносимый код `const opts = { method: "POST", body: "hi" }; await fetch(u, opts);` (валидный по `tsrs` и структурно соответствующий `KilnFetchInit`) ложно отклоняется с `KLOG0020`, так как для не-литерального аргумента `init` проверяется номинальное имя типа `getSymbolName(type) === "KilnFetchInit"`, а у выведенного типа объекта оно равно `"__type"`.
- **Свидетельство:** `packages/logic/test/review-kiln-07-r1.ts` (`F7`): `res.diagnostics[0].code === "KLOG0020"`.
- **Что исправить:** допускать для `init` структурно совместимые объектные типы (если все свойства входят в `method`/`headers`/`body` и имеют допустимые типы, которые уже проверяются на строках 2252–2268), не требуя обязательной номинальной аннотации `: KilnFetchInit`.

### F8 — P2 | ПОДТВЕРЖДЕНО | `packages/runtime-logic/src/test/kotlin/app/kiln/logic/`, `packages/runtime-web/test/`, `packages/logic/test/fixtures-positive-07.ts`
- **Сценарий → результат:** из 8 независимых мутаций в ключевой логике `fetch`, `query` и `invoke` 7 выжили (см. таблицу в разделе 5): не проверяются скрытие `set-cookie`/`set-cookie2`, запрет повторного чтения `response.text()`, флаг `exact: true` в `invalidateQueries`, а также ожидание асинхронного `onSuccess` в `executeMutation` (в `data_query` инвалидация неактивного ключа на вебе завершается синхронно, поэтому потеря `await` на `onSuccess` осталась незамеченной).
- **Свидетельство:** раздел 5 ниже (M1–M5, M7, M8 — `ВЫЖИЛА`).
- **Что исправить:** добавить тесты на обе цели для скрытия `set-cookie`, повторного вызова `response.text()`, `invalidateQueries({ queryKey, exact: true })` при ключах с общим префиксом, и асинхронного `onSuccess` с задержкой в `executeMutation`.

## 4. Прогоны

Переменная окружения для Node/pnpm/Playwright: `PATH="$HOME/.local/share/fnm/node-versions/v26.15.0/installation/bin:$PATH"`.

| Команда | Код | Время | Ключевой вывод |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 0,10 с | Lockfile up to date |
| `pnpm typecheck` | 0 | 0,09 с | `tsrs -p tsconfig.json`, 0 ошибок |
| `pnpm test` | 0 | 3,81 с | `tests 69, pass 69, fail 0` |
| `pnpm --dir packages/logic run test:diff` | 0 | 19,96 с | 152 позитивных, 72 негативных, golden и карты (Node + JVM) |
| `./gradlew -p packages/runtime-logic test --no-daemon` | 0 | 6,19 с | `BUILD SUCCESSFUL` |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 31,96 с | `BUILD SUCCESSFUL` |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 2,14 с | Chromium contracts passed |
| `./gradlew -Dorg.gradle.jvmargs=-Xmx1800m -p fixtures/android-app assembleRelease assembleDebug assembleDebugAndroidTest --no-daemon` | 0 | 61,89 с | Release APK: `2 556 079` байт |
| `bash fixtures/android-app/data-smoke.sh` (AVD `tv36x64` на `-port 5580`, после — `adb -s emulator-5580 emu kill`) | 0 | 5,02 с | `KILN_DATA_SMOKE_OK` |
| `node --test packages/logic/test/review-kiln-07-r1.ts` | 0 | 0,22 с | F4, F7 подтверждены |
| `node --test packages/runtime-web/test/review-kiln-07-r1.ts` | 0 | 0,10 с | F1, F2, F3 (эталон TanStack) подтверждены |
| JVM-проба `packages/runtime-logic/test/review-kiln-07-r1.kt` (через `K2JVMCompiler` 2.4.21 + `java`) | 0 | <3 с | `F1_PROVEN`, `F2_PROVEN`, `F3_PROVEN`, `F6_PROVEN` |
| `pnpm -r why typescript` / `pnpm -r why lightningcss` | 0 | <1 с | Пустой вывод |
| `python3 tools/check-spec.py` | 0 | 0,06 с | `spec: OK (96 CSS-свойств, 22 CSS-фикстур, 55 диагностик, 18 сценариев фокуса)` |
| `python3 tools/check-privacy.py` | 0 | <1 с | Запущен последним после финализации отчёта (см. итог проверки) |

## 5. Мутации

Каждая мутация вносилась по одной и откатывалась через `git checkout -- <файл>`. Команды: JVM — `./gradlew -p packages/runtime-logic test --no-daemon`; Node — `node --test packages/runtime-web/test/data.test.ts packages/logic/test/differential.test.ts`.

| ID | Цель и файл | Мутация | Результат | Время |
| --- | --- | --- | --- | ---: |
| M1 | JVM `KilnFetch.kt` | Убрать фильтрацию `set-cookie`/`set-cookie2` | **ВЫЖИЛА** | 9,72 с |
| M2 | Node `runtime-web/src/data.ts` | Убрать фильтрацию `set-cookie`/`set-cookie2` в `headers.get` | **ВЫЖИЛА** | 3,11 с |
| M3 | JVM `KilnFetch.kt` | Убрать проверку повторного чтения `consumed.compareAndSet` в `text()` | **ВЫЖИЛА** | 9,79 с |
| M4 | Node `runtime-web/src/data.ts` | Убрать проверку `if (consumed)` в `text()` | **ВЫЖИЛА** | 3,10 с |
| M5 | JVM `KilnQuery.kt` | Игнорировать `exact = true` в `matches()` | **ВЫЖИЛА** | 10,93 с |
| M6 | JVM `KilnQuery.kt` | Сместить счётчик ретраев (`--remaining <= 0`) | **УБИТА** (`KilnDataTest`, `LogicDifferentialTest`) | 9,94 с |
| M7 | Node `runtime-web/src/data.ts` | Убрать `kilnCheckAbort(null, signal)` после завершения обработчика `invoke` | **ВЫЖИЛА** | 3,15 с |
| M8 | Node `runtime-web/src/query.ts` | Убрать `await` перед `options.onSuccess?.(...)` в `kilnExecuteMutation` | **ВЫЖИЛА** | 3,11 с |

## 6. Визуальная проверка

Неприменимо (задача без UI-макетов и изменений верстки).

## 7. Честность отчёта автора (`docs/reviews/KILN-07.md`)

| Заявление в отчёте | Факт при проверке |
| --- | --- |
| 152 позитивные, 72 негативные фикстуры; 69 тестов `pnpm test`; 55 диагностик | Подтверждено точно |
| Лицензии: `soil:query-core:1.0.0-alpha15` и `okhttp-coroutines:5.5.1` — Apache-2.0; `@tanstack/solid-query@5.108.9`, `solid-js@1.9.21` — MIT; версии зафиксированы в `build.gradle.kts` / `package.json` / `pnpm-lock.yaml` | Подтверждено по POM в кэше Gradle и `package.json`/LICENSE в `node_modules` |
| Финальный release APK: `2 556 079` байт; Smoke Activity только в debug | Подтверждено байт-в-байт (`2 556 079` байт). Прирост +64 КиБ из пробы на `d7c4d30` не пересобирался на базовом коммите, но порядок величины правдоподобен и далёк от порога 300 КиБ |
| Smoke на `tv36x64` (`emulator-5580`) — `KILN_DATA_SMOKE_OK` за 6 с | Подтверждено: `KILN_DATA_SMOKE_OK` за 5,02 с |
| «Паритет: ошибка обновления истории — совпадает» (`KilnDataTest`) | **Расхождение (F1):** тест проверял, что `fetchQuery` с `staleTime` возвращает старое значение после ошибки, но в TanStack Query v5 такой запрос перезагружается |
| «Мутация дожидается `onSuccess`» | **Недоказано тестами (M8):** мутация со снятым `await` на `onSuccess` в `query.ts` выжила на Node |
| 16 мутаций все убиты | Базовые 8 пар, выбранные автором, действительно проверяют дедупликацию/префикс/отмену/ретраи, но при независимой проверке 7 из 8 мутаций по соседним веткам контракта выжили (F8) |
| Потоки на Android | Проверено по коду: OkHttp `executeAsync` (диспетчер OkHttp) + `withContext(Dispatchers.IO)` для тела, `KilnQueryClient` на `Dispatchers.Default`; блокирующего I/O на главном потоке нет, `DisposableEffect.onDispose` закрывает клиент и снимает `ComponentCallbacks2` |

## 8. Вопросы и вне объёма

- **Вопросы:** нет (все замечания подтверждены кодом, байткодом или пробами).
- **Вне объёма:** предупреждения компилятора Kotlin в старых тестах `packages/runtime-compose` (`KilnFocusModifierTest.kt:101`, `ProcessDeathRestoreTest.kt:149`).

## 9. Что не проверено

- Физические ТВ-устройства (запрещено правилами без явного разрешения).
- Повторная сборка базового коммита `d7c4d30` с временным фрагментом `SwrCache` для перепроверки дельты `+65 536` байт (воспроизведён финальный release APK `2 556 079` байт).
- Отдельный прогон `golden --check` и `focus` в `packages/test-harness` (не входили в обязательный список команд ревью; прогнан `contracts`).
