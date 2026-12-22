# KILN-15-R1 — ревью таймеров (исполнитель Qwen)

База: `git merge-base main HEAD`. Проверки: пробы в `.orchestration/` (не коммитятся), Kotlin-пробы компилятором 2.4.21 и JUnit; эмулятор, ТВ, adb не использовались.

**Вердикт: не сливать до исправления P1-1 и P1-2** (P1-3 — по решению оркестратора).

## P1

**P1-1. `setInterval(cb, 0)` на JVM вешает диспетчер** — `KilnLogicRuntime.kt` `KilnTimers.setInterval` (цикл `while (isActive)`): при `millis == 0` нет ни `delay`, ни `yield`. Проба (однопоточный диспетчер, `setInterval(…, 0)`, затем задача в тот же поток): за 500 мс 70 224 324 вызова, посторонняя задача не выполнилась (`otherTaskRan=false`). На Main это замораживает UI, `clearInterval` из UI-потока не выполнится. Также `ex.shutdownNow()` не останавливает цикл — процесс тестов завис. В JS `setInterval(f, 0)` ≈ 1–4 мс. ПОДТВЕРЖДЕНО. Тесты нулевой интервал не проверяют.

**P1-2. Первый герой в баннере теперь тоже через 700 мс** — `Home.tsx:147-155`. Задание §5: если `heroId()` пуст, `selectHero(id)` сразу. Реализация ставит таймер всегда, `selectHero` и ветка «первый герой» удалены; в отчёте исполнителя это не названо. Начальный `heroId` = `""` (стр. 99) → 700 мс без героя после старта. ПОДТВЕРЖДЕНО по коду. Возврат на прежнюю карточку до 700 мс и быстрые смены корректны (effect снимает предыдущий таймер; тест `effectRestartCleanupCancelsPreviousTimer`). Размонтирование: `clearAll` в `DisposableEffect`.

**P1-3. Бесконечная/огромная задержка расходится JS/JVM** — `kilnTimerMillis` (`ms.toLong()`), `kilnTimerMs`. `setTimeout(f, Infinity)`: Node срабатывает через 1 мс (проверено, `TimeoutOverflowWarning`), браузер — 0; JVM: `Long.MAX_VALUE`, не срабатывает никогда (проба `fired=false`). То же для `> 2^31-1`. Задание требовало 0/NaN/отрицательное/дробное/Infinity; в тестах Infinity нет. ПОДТВЕРЖДЕНО.

## `createEffect`: какие формы `apply` не собираются в Kotlin (по заданию оркестратора)

Эмиттер даёт `kilnFn_1@{ v -> … return@kilnFn_1 … }` для `apply: (T) -> Any?`. Компилятор Kotlin 2.4.21 (прямая проба):
Ломается **только голый `return;`** — «return type mismatch: expected 'Any?', actual 'Unit'»:
1. смешанный: `v => { if (v === 0) return; const t = setTimeout(…); return () => clearTimeout(t); }`
2. ранний выход без очистки: `v => { if (!v) return; untrack(() => v); }` (самая частая форма, не связана с таймерами)
3. ранний `return;` внутри цикла: `v => { for (const x of xs) { if (x === v) return; } untrack(() => v); }`
4. `return;` в конце блока: `v => { sync(); return; }`
5. ранний `return;` и последний оператор — присваивание `g = v` (всё равно ошибка).

Собираются (проверено): `return undefined` / `return null` (эмитится как `return@l null`); блок без `return` с последним выражением, `if` без `else`, `for`, `while`, `when`, `try`, `val`, присваиванием или пустой; всегда `return () => …` (лямбда); тернарник `v ? undefined : () => {}`; `onCleanup` внутри эффекта. Ошибка при `return null` с типом `(() => void) | null` — от TS (`KFR0001`: сигнатура Solid не принимает `null`). Исправление: эмитить голый `return` в лямбдах с ожидаемым `Any?` как `return@l Unit`/`null`. Исполнитель отнёс это к «ограничению эмиттера» — верно, но обход в `Home.tsx` (`return () => {}`) допустим.

## P2

- **P2-1. Сработавшие таймеры остаются в реестре**: `KilnTimers.jobs` (JVM) и `handles` (DOM) чистятся только `clear`/`clearAll`. Проба: 1000 отработавших `setTimeout` → `jobs.size == 1000`. Утечка до размонтирования; для долгоживущего `.ts`-модуля (`sharedKilnTimers`) — навсегда. ПОДТВЕРЖДЕНО (JVM), DOM по коду.
- **P2-2. Id не уникальны между экземплярами**: у каждого `KilnTimers` свой счётчик (проба: `a=1.0 b=1.0`; DOM то же). Свой/чужой — `clearTimeout(id)` другого экземпляра, переданный через props, снимет свой таймер с тем же id. Заявлено в задании как «уникальны между компонентами». ПОДТВЕРЖДЕНО.
- **P2-3. Таймеры из `.ts`-хелпера не принадлежат компоненту**: `kilnSetTimeout` → `sharedKilnTimers` (никогда не снимается при уходе с экрана; нужен ручной clear). По коду; в доках не оговорено.
- **P2-4. `KLOG0022` пропуски/ложные**: проба — `onFocus={ref}` (ссылка на async-функцию) и вызов с типом `Promise<T> | undefined` не диагностируются (`getSymbol` у union пуст); `onFocus={() => { const f = async () => {}; }}` (только объявление) даёт ложное срабатывание. Вызов `load()`, вложенный в `setTimeout`, ловится — пропусков через вложенную функцию нет. Ложных срабатываний на `queryFn`/`mutationFn`/`useQuery` не найдено (проверяются только `onFocus/onBlur/onLoad/onError` и аргументы `createEffect`); `onClick` с async в моих пробах дал `KFR0001` из-за `Box` — полагаюсь на тест исполнителя.
- **P2-5. Тест размонтирования DOM слабый**: `clearAll` проверяется только по тексту эмиссии (регэксп); поведенческого теста компонента на DOM нет, ни `For`/`VirtualList` с двумя экземплярами ни в JVM, ни в DOM. JVM `clearAll` избыточен (отмена scope), признано исполнителем.

## Проверено без замечаний

Не синхронный callback при 0; порядок 20/0/10; `setInterval`, снятый из своего callback (`isActive` + `clear`); `clearAll` через `toList()`; исключение в callback не отменяет остальные (JVM через `onError`, DOM нативно); компонент без таймеров не получил строк (`componentUsesTimers`/`usesTimers`); `rememberKilnTimers` не держит экран (общий экземпляр — только `.ts`); callback в Compose видит актуальные сигналы (читает через сигнал/`rememberUpdatedState` в `kilnUi_createEffect`; `apply` обновляется до перезапуска); порядок `onDispose`: `clearAll` в собственном `DisposableEffect`, таймер после ухода не срабатывает (scope отменяется).

## Мутации (повторены 2 из отчёта, код возвращён, `git status` чист)

| Мутация | Результат |
| --- | --- |
| DOM `clear()` не отменяет handle | упали 3 теста `timers.test.ts` (в т.ч. `clear cancels an interval`) |
| убрать `onCleanup(() => __kiln_timers.clearAll())` из эмиссии `frontend/ui.ts` | упал CLI-тест `timer component emits clearAll-on-unmount…` (только текстовый) |

JVM-мутации не повторялись (Gradle долго; один Gradle-прогон завис из-за P1-1).
