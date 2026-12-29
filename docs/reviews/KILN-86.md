# Отчёт KILN-86: `keyed` по имени функции в `For` (Compose)

## 1. Что сделано

| Пункт приёмки | Статус | Место | Свидетельство |
| --- | --- | --- | --- |
| Единое определение режима `keyed` по значению/типу (а не по синтаксической форме) для фронтенда и эмиттера | Выполнено | `core/parse/ui.ts:146-168`, `core/parse/ui.ts:572-583`, `targets/compose/emit/ui.ts:10`, `2998-3011`, `4864-4870` | `forKeyMode(attr)` классифицирует `keyed` на `identity`, `positional`, `selector` (`expr.type.kind === "function"`), `unsupported`. Используется и в `lowerUi` (`core/parse/ui.ts`), и в генерации `For` / `VirtualList` (`targets/compose/emit/ui.ts`). |
| Адаптация селектора в `For` и `VirtualList` под ожидаемый тип `(T) -> Any?` | Выполнено | `targets/compose/emit/ui.ts:1737-1754`, `3002`, `4866-4868` | `evalExpr(expr, pad, listSelectorType(...))` пробрасывает ожидаемый функциональный тип в `writer.expression`, поэтому функции с 0 параметров (`() => "only"`) и с необязательным/умолчательным 2-м параметром (`(item, index?)`, `(item, prefix = "p:")`) адаптируются в лямбду с 1 параметром, а обычные 1-аргументные стрелки печатаются без изменений. |
| Все краевые формы `keyed` в `For` и `VirtualList`: функция модуля, локальная `const`-стрелка, `function` в теле, импорт из `.ts` и реэкспорт (прямой/алиас), проп-функция `props.keyOf`, `item => item.id` без типа, `(item, index?)`, 0-арг функция, `true`/`false`/без значения/отсутствует/`const K = false`/`const K = true`/`undefined`; ключ строка и число; индекс как аксессор; вложенный `For`; `fallback` (пустой список и дубликат ключа); `For` внутри `Show` и слота | Выполнено | `conformance/kiln86-project/`, `cli/test/kiln86-for-keyed.test.ts`, `conformance/kiln86.mjs`, `targets/compose/runtime/ui/src/test/kotlin/app/kiln/runtime/CompiledKiln86Test.kt` (`DrainMainLooper` с `order = 0`), `targets/compose/runtime/ui/build.gradle.kts`, `conformance/package.json`, `tsconfig.json` | Один исходник `Kiln86Main.tsx` выполнен в Robolectric (`rt-compose`: `CompiledKiln86Test`) и в Chromium (`h-ui`: `conformance/kiln86.mjs`). |
| Перестановка, вставка в начало и замена элемента с тем же ключом: сохранение экземпляра строки (сигнал + фокус) одинаково на обеих целях | Выполнено | `conformance/kiln86-project/src/screens/Kiln86Main.tsx`, `CompiledKiln86Test.kt`, `conformance/kiln86.mjs` | На обеих целях проверено: после кликов по строке и фокуса на `row-a`, перестановка `[b, a]`, вставка `[c, b, a]` и замена элемента `"a"` на `"A2"` сохраняют счётчик сигнала (`2`), обновляют текст и индекс (`A2:2@2`) и удерживают фокус на `row-a`. |
| Неподдерживаемые формы дают понятную ошибку сборки, а не некомпилируемый Kotlin | Выполнено | `core/parse/ui.ts:575-579`, `cli/test/kiln86-for-keyed.test.ts` | Функция с обязательным 2-м параметром `(item, index: number)` отклоняется проверкой перегрузок TypeScript (`TS2769`), динамический `boolean` — `TS2769`, неподдерживаемое значение `keyed` на уровне IR — `K127`. |
| Снимок против `.orchestration/base86.json` | Выполнено | `.orchestration/snapshot.mjs` против `.orchestration/base86.json` | `478 записей; ошибок сборки: 0`, `Diffs: 0` (существующий сгенерированный код не изменился). |
| `docs/guide` | Без изменений | `docs/guide/reference/control-flow.md`, `docs/guide/reference/lists.md` | Справочник уже описывает `keyed` как `(item: T) => string \| number` / `true` / `false` без ограничения на стрелку на месте. |
| Полный прогон `checks.sh` 21/21 (Node 26) и `check-privacy.py` = 0 | Выполнено | `.orchestration/checks.sh` | 21/21 `exit=0`, `python3 tools/check-privacy.py` → `exit 0`. |

## 2. Прогоны

### До правки (подтверждение падения тестов)
- `PLAYWRIGHT_BROWSERS_PATH=<browsers> fnm exec --using=26 node conformance/kiln86.mjs`: **exit 0** — веб уже проходит на том же исходнике.
- `fnm exec --using=26 ./gradlew -p targets/compose/runtime/ui testDebugUnitTest --tests 'app.kiln.runtime.CompiledKiln86Test' --no-daemon`: **exit 1** (1m05s) — `generateKiln86TestSources` завершился с exit 0, а `compileDebugUnitTestKotlin` упал на `Screen_Kiln86Main.kt` (`Unresolved reference 'u_item'`, `Argument type mismatch: actual type is '() -> Double', but 'Double' was expected` для `KEYED_FALSE`).

### После правки (адресные проверки и снимок)
- `fnm exec --using=26 pnpm typecheck`: **exit 0**.
- `fnm exec --using=26 node --test cli/test/kiln86-for-keyed.test.ts`: **exit 0** (1.7s, 2/2).
- `PLAYWRIGHT_BROWSERS_PATH=<browsers> fnm exec --using=26 node conformance/kiln86.mjs`: **exit 0** (19s, `kiln86 chromium: PASS`).
- `fnm exec --using=26 ./gradlew -p targets/compose/runtime/ui testDebugUnitTest --tests 'app.kiln.runtime.CompiledKiln86Test' --no-daemon`: **exit 0** (21s).
- Снимок `fnm exec --using=26 node .orchestration/snapshot.mjs . <out>` против `.orchestration/base86.json`: **exit 0** (17s), `478 записей; ошибок сборки: 0`, `Total keys: 478 Diffs: 0`.

### Полный прогон `checks.sh` (Node v26.15.0, 21/21)
Команда: `K=$PWD fnm exec --using=26 bash .orchestration/checks.sh` (общее время: 32m25s, **exit 0**):
- `install` exit=0 (0s)
- `typecheck` exit=0 (4s)
- `nodetest` exit=0 (336s)
- `h-golden` exit=0 (5s)
- `rt-logic` exit=0 (25s)
- `h-variants` exit=0 (90s)
- `h-focus` exit=0 (5s)
- `h-contracts` exit=0 (81s)
- `rt-compose` exit=0 (429s)
- `gplugin` exit=0 (27s)
- `androidapp` exit=0 (227s)
- `kilnhome` exit=0 (46s)
- `plasma` exit=0 (19s)
- `testdiff` exit=0 (39s)
- `h-ui` exit=0 (796s)
- `h-scenario` exit=0 (4s)
- `webapp` exit=0 (1s)
- `why-ts` exit=0 (0s)
- `why-lcss` exit=0 (0s)
- `spec` exit=0 (0s)
- `privacy` exit=0 (8s)

### Финальная проверка приватности (после записи отчёта)
- `python3 tools/check-privacy.py`: **exit 0**.

## 3. Мутации

| № | Мутация | Проверка | Результат |
| --- | --- | --- | --- |
| M1 | `core/parse/ui.ts`: в `forKeyMode` проверять `expr.kind === "arrowFn"` вместо `expr.type.kind === "function"` | `node --test cli/test/kiln86-for-keyed.test.ts` | Убита (exit 1) |
| M2 | `core/parse/ui.ts`: в `forKeyMode` отключить ветку `expr.type.kind === "literal"` для булевых констант | `node --test cli/test/kiln86-for-keyed.test.ts` | Убита (exit 1) |
| M3 | `targets/compose/emit/ui.ts`: убрать `listSelectorType` в `evalExpr` для `For` | `node --test cli/test/kiln86-for-keyed.test.ts` | Убита (exit 1) |
| M4 | `targets/compose/emit/ui.ts`: убрать `listSelectorType` в `evalExpr` для `VirtualList` | `node --test cli/test/kiln86-for-keyed.test.ts` | Первая версия теста пропустила мутацию (матчился `For` выше по файлу); добавлены проверки `doesNotMatch` на сырые `::u_impOpt` / `= u_zeroKey`, после чего мутация убита (exit 1) |
| M5 | `targets/compose/emit/ui.ts`: в `For` передавать `kilnUiIdentity(__item)` вместо `${selector}(__item)` при сохранённом `val u_item = __item` (Kotlin компилируется, ломается сохранение экземпляра строки) | `rt-compose` (`CompiledKiln86Test`) | Убита (exit 1, `ComparisonFailure` на строке замены элемента с тем же ключом) |

## 4. Что НЕ проверено
- Физический ТВ и Android-эмулятор не запускались: по контракту задача проверяется на Robolectric (`rt-compose`), Chromium (`h-ui`), модульных тестах (`nodetest`) и полном прогоне `checks.sh`.

## 5. Риски и вопросы
- Изменений публичного диалекта и новых запретов не потребовалось.
- Все 478 записей снимка (`base86.json`) совпали побайтово (`Diffs: 0`).

## 6. Версии инструментов и изменённые файлы
- Инструменты: Node `v26.15.0`, pnpm `12.5.1`, OpenJDK `21.0.13.1`.
- Изменённые и добавленные файлы:
  - `core/parse/ui.ts`
  - `targets/compose/emit/ui.ts`
  - `cli/test/kiln86-for-keyed.test.ts`
  - `conformance/kiln86-project/kiln.config.json`
  - `conformance/kiln86-project/tsconfig.json`
  - `conformance/kiln86-project/src/logic/kiln86Keys.ts`
  - `conformance/kiln86-project/src/logic/kiln86Re.ts`
  - `conformance/kiln86-project/src/screens/Kiln86Main.module.css`
  - `conformance/kiln86-project/src/screens/Kiln86Main.tsx`
  - `conformance/kiln86.mjs`
  - `conformance/package.json`
  - `targets/compose/runtime/ui/build.gradle.kts`
  - `targets/compose/runtime/ui/src/test/kotlin/app/kiln/runtime/CompiledKiln86Test.kt`
  - `tsconfig.json`
  - `docs/reviews/KILN-86.md`
