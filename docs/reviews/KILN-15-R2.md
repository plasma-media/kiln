# KILN-15-R2 — повторное ревью правок по R1

**Вердикт: сливать.** Замечания P1-1…P1-3, P2-1, P2-2, P2-4 закрыты; новых дефектов уровня P1/P2 нет. Ниже — три мелких наблюдения (P3), не блокирующие слияние.

## Закрытие замечаний (коммиты после `KILN-15-R1`)
| Замечание | Итог | Свидетельство |
|---|---|---|
| P1-1 `setInterval(…,0)` | закрыто (JVM) | `setInterval` в `KilnLogicRuntime.kt`: `delay(max(ms,4))` каждую итерацию; тест `zeroIntervalDoesNotStarveDispatcher` на однопоточном диспетчере; DOM — родной `setInterval` |
| P1-2 первый герой сразу | закрыто | `Home.tsx`: `untrack(heroId)` пуст → `setHeroId(id)` сразу, иначе таймер 700 мс с очисткой |
| P1-3 Infinity / >2³¹−1 | закрыто, обе цели | `kilnTimerMillis` и `kilnTimerMs`: не конечное, <0, >2147483647 → 0; тесты на обе |
| P2-1 реестр | закрыто, обе цели | JVM: LAZY-старт, `jobs.remove` до колбэка; DOM: `handles.delete` до колбэка; тест «1000 таймеров → реестр пуст» |
| P2-2 id | закрыто, обе цели | общий `AtomicLong` / переменная модуля; тест «чужой clear — no-op» |
| P2-4 KLOG0022 | закрыто | `isPromiseLikeType` обходит юнион; `onFocus={ref}` ловится; объявление без вызова не срабатывает |

## Новые гонки (по коду, `KilnTimers`)
- LAZY-старт + `jobs.remove`: `jobs[id]` записан до `start()`, колбэк стартует позже записи; remove идёт до `runCallback`, так что `clear(id)` изнутри колбэка — no-op, повторного снятия нет. Гонки нет.
- `clear`/`clearAll` между записью и стартом: отмена LAZY-задания до `start()` — тело не выполняется, `start()` после отмены — no-op. Корректно.
- Интервал, снятый из колбэка: `clear` отменяет задание, после `runCallback` проверка `isActive` → выход. Корректно.
- P3-a: у отменённой области (`scope` cancelled, `clearAll` не вызван) запись остаётся в `jobs` (нет `invokeOnCompletion`); у отменённого интервала так же. На практике `clearAll` вызывается при размонтировании, `sharedKilnTimers` не отменяется — утечка гипотетическая.

## Голый `return` → `null`
- Проба эмиттера (вне репозитория): внутри apply вложенная локальная функция, стрелка с `while`, лямбда с `for` → `return@kilnFn_N` без `null`; `while`/`for` прямо в apply → `return@kilnFn_1 null`; обычная функция вне эффекта → `return`. Метка не утекает.
- Тесты: `packages/logic` (4 × `null`, вложенные без) и фикстура `effect-return` компилируется в `runtime-compose`.
- P3-b: срабатывание определяется по имени `createEffect`/`kilnUi_createEffect`; пользовательская `createEffect` с `apply: () => void` в `.ts` получила бы `null` при ожидаемом `Unit`. Реального вызывающего нет.

## KLOG0022
Пробы CLI (временный тест, откатён): синхронная функция `string|undefined` в `onFocus` — нет KLOG0022; ссылка на `number|string`-функцию — нет; `onClick={asyncRef}` — нет; `createEffect` с синхронным apply и `number|undefined` — нет. `onClick` async и query-функции не затронуты (тест CLI).

## Проверки и мутация
- `pnpm typecheck` ok, `pnpm test` 144/144, `./gradlew -p packages/runtime-logic test --no-daemon` ok (9 с), `runtime-compose test` ok (1 мин 3 с).
- Мутация: `coerceAtLeast(4L)` убрано → `KilnTimersTest > zeroIntervalDoesNotStarveDispatcher FAILED`, сборка 15 с, без зависания. Код возвращён (`git status` чист).

## Вне объёма
P2-3 (`.ts`-таймеры без владельца) и P2-5 не менялись правками и не пересматривались.
