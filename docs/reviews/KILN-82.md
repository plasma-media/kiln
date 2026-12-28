# Отчёт KILN-82: необязательная функция с необязательным результатом (Compose)

## 1. Что сделано

| Пункт приёмки | Статус | Место | Свидетельство |
| --- | --- | --- | --- |
| Единая функция «сделать тип Kotlin допускающим null» на весь генератор, решает по `LogicType` или по строке с учётом скобок `(...)` и `<...>` | Выполнено | `targets/compose/emit/logic.ts:66-107` (`hasTopLevelArrow`, `ktNullableType`) | `targets/compose/test/nullable-type.test.ts` (2/2, покрывает `((A) -> B?)?`, `(A) -> B?`, `() -> (() -> C?)?`, `suspend () -> String?`, `@Composable () -> String?`, `Map<String, () -> String?>`, `MutableList<() -> String?>`, `Pair<() -> String?, () -> Int?>`, ветки `LogicType`, отсутствие лишних скобок и `??`) |
| Все места генератора Compose переведены на `ktNullableType` | Выполнено | `targets/compose/emit/logic.ts:680` (`nullable` в `emitType`), `1137` (`lambdaParams` с умолчанием), `2660` (реэкспорт функции), `2707` (поле записи `emitRecord`), `2740` и `2746` (параметры `emitFunction`); `targets/compose/emit/ui.ts:4937, 4940` (`paramList` для `Ui_*` и `Screen_*`) | Поиск `endsWith("?")` / `includes("->")` / `+ "?"` в `targets/compose/emit/` — ни одного обходного места не осталось |
| Краевые случаи логики и веба (параметры с `?`, `| null`, `= default`, лямбда с `= default`, кросс-модульный импорт, поля интерфейса, массив и `Record` с функциями и допускающие `null`, возвращаемая функция, вложенная функция, функция высшего порядка, `void`, `async`/`Promise<string \| undefined>`, замыкаемая изменяемая ссылка) | Выполнено | `conformance/logic/fixtures-positive-82.ts`, `conformance/logic/fixtures-positive.ts` | 8 новых дифференциальных фикстур `82_*` прошли на обеих целях: Node/JS (`testdiff`, `nodetest`) и JVM Kotlin (`rt-logic`, 596 фикстур) |
| Краевые случаи Compose UI, включая пример Plasma (`Main` → `Outer` → `Inner`, переданная/пропущенная/возвращающая `undefined` функция, `?.()`, `!== undefined`, `?? ""`), `createSignal`, `createMemo`, `createContext`/`useContext`, собственный хук, `ref`, `async`, вложенная функция, `Record` | Выполнено | `conformance/kiln82-project/`, `targets/compose/runtime/ui/build.gradle.kts`, `targets/compose/runtime/ui/src/test/kotlin/app/kiln/runtime/CompiledKiln82Test.kt` (`DrainMainLooper` с `order = 0`) | `rt-compose`: `CompiledKiln82Test` (5/5), включая прямую проверку примера Plasma (`Screen_Outer` и `Screen_Inner` порождают `(() -> String?)? = null`) и сборку `--target dom` (exit 0) |
| Снимок против `base82.json`: существующий Kotlin не меняется | Выполнено | `.orchestration/snapshot.mjs` против `.orchestration/base82.json` | 478 записей, ошибок сборки: 0, отличий от `base82.json`: **0** |
| Полный прогон `checks.sh` 21/21 на Node 26 и `check-privacy.py` = 0 | Выполнено | `checks.sh` | 21/21 `exit=0`, `python3 tools/check-privacy.py` → 0 |

## 2. Прогоны

### До правки (подтверждение падения тестов)
- `node --test conformance/logic/differential.test.ts` (Node v26.15.0): **exit 0** (12s) — все 8 фикстур `82_*` прошли на веб-цели до правки.
- `./gradlew -p targets/compose/runtime/logic test --tests '*LogicDifferentialTest*' --no-daemon`: **exit 1** — `compileTestKotlin` упал на всех фикстурах `82_*` (`Null cannot be a value of a non-null type '() -> String?'`, `Null cannot be a value of a non-null type 'suspend () -> String?'`, `Return type mismatch: expected '() -> String?', actual '(() -> String?)?'`).
- `./gradlew -p targets/compose/runtime/ui testDebugUnitTest --tests '*CompiledKiln82Test*' --no-daemon`: **exit 1** (36s) — `compileDebugUnitTestKotlin` упал на `Screen_Inner.kt`, `Screen_Outer.kt`, `Screen_Kiln82Rich.kt` (`Null cannot be a value of a non-null type '() -> String?'`, `'() -> () -> String?'`, `'suspend () -> String?'`, `Initializer type mismatch: expected 'KilnContext<() -> String?>'`).

### После правки (адресные проверки и снимок)
- `node --test targets/compose/test/nullable-type.test.ts` (Node v26.15.0): **exit 0** (164ms, 2/2).
- Проверка копии примера Plasma (`optional-function-prop`, `--target compose --platform android`): **exit 0**; в `Screen_Outer.kt` и `Screen_Inner.kt` сгенерировано `group: (() -> String?)? = null` и `u_group: (() -> String?)? = null`.
- Сборка `conformance/kiln82-project` для веба (`--target dom`): **exit 0**.
- `./gradlew -p targets/compose/runtime/logic test --tests '*LogicDifferentialTest*' --no-daemon`: **exit 0** (596 фикстур).
- `./gradlew -p targets/compose/runtime/ui testDebugUnitTest --tests '*CompiledKiln82Test*' --no-daemon`: **exit 0** (15s, 5/5).
- Снимок `node .orchestration/snapshot.mjs <root> <out>` против `.orchestration/base82.json`: **exit 0**, `478 записей; ошибок сборки: 0`, `Snapshot diffs: 0`.

### Полный прогон `checks.sh` (Node v26.15.0, после слияния с `main`, 21/21)
Команда: `K=$PWD bash .orchestration/checks.sh` (общее время: 13m22s, **exit 0**):
- `install` exit=0 (0s)
- `typecheck` exit=0 (2s)
- `nodetest` exit=0 (212s)
- `h-golden` exit=0 (5s)
- `rt-logic` exit=0 (20s)
- `h-variants` exit=0 (89s)
- `h-focus` exit=0 (2s)
- `h-contracts` exit=0 (3s)
- `rt-compose` exit=0 (170s)
- `gplugin` exit=0 (223s)
- `androidapp` exit=0 (50s)
- `kilnhome` exit=0 (45s)
- `plasma` exit=0 (43s)
- `h-ui` exit=0 (483s)
- `testdiff` exit=0 (32s)
- `h-scenario` exit=0 (3s)
- `webapp` exit=0 (1s)
- `why-ts` exit=0 (0s)
- `why-lcss` exit=0 (0s)
- `spec` exit=0 (0s)
- `privacy` exit=0 (2s)

### Финальная проверка приватности (после записи отчёта)
- `python3 tools/check-privacy.py`: **exit 0**.

## 3. Мутации

| № | Мутация | Проверка | Результат |
| --- | --- | --- | --- |
| M1 | `targets/compose/emit/logic.ts` (`hasTopLevelArrow`): убрать `i++` при пропуске `->` внутри `<...>` / `(...)` | `node --test targets/compose/test/nullable-type.test.ts` | Убита (exit 1) |
| M2 | `targets/compose/emit/logic.ts` (`ktNullableType`, ветка `function`): вернуть проверку `trimmed.endsWith("?") ? trimmed : \`(${trimmed})?\`` | `nullable-type.test.ts` и `rt-compose` (`CompiledKiln82Test`) | Убита на обоих (exit 1 и exit 1) |
| M3 | `targets/compose/emit/logic.ts` (`emitFunction`, параметр с умолчанием): вернуть `ty.endsWith("?") ? ty : \`${ty}?\`` | `rt-logic` (`LogicDifferentialTest`) | Убита (exit 1) |
| M4 | `targets/compose/emit/logic.ts` (`lambdaParams`, параметр с умолчанием): вернуть `type.endsWith("?") ? type : \`${type}?\`` | `rt-logic` (`LogicDifferentialTest`) | Убита (exit 1) |

## 4. Что НЕ проверено
- Физический ТВ и Android-эмулятор не запускались: по контракту задача проверяется компиляцией и исполнением Kotlin на JVM (`rt-logic`) и Robolectric (`rt-compose`), а также веб-прогонами (`testdiff`, `nodetest`).

## 5. Риски, вопросы и дефекты вне объёма
- **Дефект вне объёма (`core/logic/analyzer.ts:3748`):** при построении `fnSignature` для реэкспорта функции (`export { f } from "./mod"`) признак `optional` у параметра берётся только из `Boolean(p.flags & SymbolFlags.Optional)`, тогда как у параметров функций с `?` или значением по умолчанию этот флаг не всегда выставлен на символе сигнатуры — из-за этого реэкспортированная обёртка в Kotlin теряет `= null`. В рамках KILN-82 не правилось (вне объёма); в `emitExport` (`targets/compose/emit/logic.ts:2660`) тип параметра с `p.optional` переведён на `ktNullableType`.

## 6. Версии инструментов и изменённые файлы
- Инструменты: Node `v26.15.0`, pnpm `12.5.1`, OpenJDK `21.0.13.1`.
- Изменённые и добавленные файлы:
  - `targets/compose/emit/logic.ts`
  - `targets/compose/emit/ui.ts`
  - `targets/compose/test/nullable-type.test.ts`
  - `targets/compose/runtime/ui/build.gradle.kts`
  - `targets/compose/runtime/ui/src/test/kotlin/app/kiln/runtime/CompiledKiln82Test.kt`
  - `conformance/logic/fixtures-positive-82.ts`
  - `conformance/logic/fixtures-positive.ts`
  - `conformance/kiln82-project/kiln.config.json`
  - `conformance/kiln82-project/tsconfig.json`
  - `conformance/kiln82-project/src/screens/Main.module.css`
  - `conformance/kiln82-project/src/screens/Inner.tsx`
  - `conformance/kiln82-project/src/screens/Outer.tsx`
  - `conformance/kiln82-project/src/screens/Kiln82Main.tsx`
  - `conformance/kiln82-project/src/screens/Kiln82Rich.tsx`
  - `docs/reviews/KILN-82.md`
