# Отчёт KILN-83: реэкспорт функции сохраняет необязательные параметры (Compose)

## 1. Что сделано

| Пункт приёмки | Статус | Место | Свидетельство |
| --- | --- | --- | --- |
| Определение `optional` и `rest` параметров в `fnSignature` реэкспорта по объявлению параметра (`questionToken`, `initializer`, `dotDotDotToken`), а не только по `SymbolFlags.Optional`; проверка прочих чтений `SymbolFlags.Optional` в `core/` | Выполнено | `core/logic/analyzer.ts:3742-3773`, `core/logic/ir.ts:233-239` | Аудит всех 14 чтений `SymbolFlags.Optional` в `core/`: единственное второе чтение у параметров (`core/logic/analyzer.ts:1936`, значения функционального типа) уже проверяет `questionToken` и `initializer`; остальные 12 — свойства объектов/пропсов. |
| Печать реэкспорта в Compose: `= null` с `ktNullableType` для необязательных/умолчательных параметров, `vararg` / `*rest` для `...rest`, проброс `import` + `export { }` (в том числе без переименования) с пакетным именем источника, `@Composable` / `@NonRestartableComposable` для реэкспортированных хуков | Выполнено | `targets/compose/emit/logic.ts:2584-2590`, `2653-2685`; `core/parse/index.ts:1059-1060`; `core/parse/ui.ts:613-633` | `ReLogic.kt` и `Hooks_reLogic.kt` порождают `fun opt(x: Double, y: Double? = null, z: Double? = null)`, `vararg nums: Double` → `*nums`, `@Composable fun useCounter(initial: Double? = null, step: Double? = null)` и `@Composable fun useArrowCounter(initial: Double? = null)`. |
| Передача реэкспортированной функции с необязательными параметрами как значения в `.ts` и в разметке `.tsx` | Выполнено | `targets/compose/emit/logic.ts:212`, `1244-1248`, `2795`; `targets/compose/emit/ui.ts:2847` | `needsAdapter` адаптирует расхождение арности в обе стороны (`fnArity(fn) !== target.params.length`); `ui.ts` передаёт `propType` в `writer.expression` для пропсов-функций. |
| Краевые случаи логики (`.ts`) на Compose и вебе: `y?`, умолчание (в т.ч. зависящее от предыдущего параметра), `y?: T \| null`, необязательная функция с необязательным результатом, `...rest`, прямой/переименованный реэкспорт, `import` + `export { }`, цепочка из двух файлов, стрелка `export const`, обобщённая и асинхронная функции, передача как значение, вызовы с пропущенным / `undefined` / заданным аргументом | Выполнено | `conformance/logic/fixtures-positive-83.ts`, `conformance/logic/fixtures-positive.ts` | 6 дифференциальных фикстур `83_*` прошли на обеих целях: Node/JS (`testdiff`, `nodetest`) и JVM Kotlin (`rt-logic`, 602 фикстуры). `export *` уже запрещён диалектом (`KLOG0014`, фикстура `50_star_reexport`); `export default` поддержан только для компонентов UI. |
| Экран Compose (`.tsx`) с вызовами реэкспортированных функций, передачей функции как значения в разметке и реэкспортом собственного хука (обычная функция, стрелка, переименование, `import` + `export { }`) | Выполнено | `conformance/kiln83-project/`, `targets/compose/runtime/ui/build.gradle.kts`, `targets/compose/runtime/ui/src/test/kotlin/app/kiln/runtime/CompiledKiln83Test.kt` (`DrainMainLooper` с `order = 0`), `tsconfig.json` | `rt-compose`: `CompiledKiln83Test` прошёл; сборка `conformance/kiln83-project` с `--target dom` завершилась с `exit 0`. |
| Снимок против `base83.json` | Выполнено | `.orchestration/snapshot.mjs` против `.orchestration/base83.json` | `478 записей; ошибок сборки: 0`, `Snapshot diffs: 0`. |
| Полный прогон `checks.sh` 21/21 на Node 26 и `check-privacy.py` = 0 | Выполнено | `.orchestration/checks.sh` | 21/21 `exit=0`, `python3 tools/check-privacy.py` → `exit 0`. |

## 2. Прогоны

### До правки (подтверждение падения тестов)
- `node --test conformance/logic/differential.test.ts` (Node v26.15.0): **exit 0** (12s) — все 6 фикстур `83_*` прошли на вебе до правки.
- `./gradlew -p targets/compose/runtime/logic test --tests '*LogicDifferentialTest*' --no-daemon`: **exit 1** (11s) — `compileTestKotlin` упал на всех 6 фикстурах `83_*` (`No value passed for parameter 'y'/'z'/'fallback'/'tag'/'val'/'cb'/'base'/'nums'`, `Null cannot be a value of a non-null type 'Double'`, `Unresolved reference 'tag'`, `Argument type mismatch: actual type is 'MutableList<Double>', but 'Double' was expected`, `Inapplicable candidate(s): fun opt(...)`).
- `./gradlew -p targets/compose/runtime/ui testDebugUnitTest --tests '*CompiledKiln83Test*' --no-daemon`: **exit 1** (36s) — `generateKiln83TestSources` прошёл с exit 0, `compileDebugUnitTestKotlin` упал на `Hooks_reLogic.kt` (`COMPOSABLE_EXPECTED`, `Return type mismatch`) и `Screen_Kiln83Main.kt` (`No value passed for parameter`, `Argument type mismatch`).

### После правки (адресные проверки и снимок)
- `pnpm typecheck`: **exit 0**.
- `node --test conformance/logic/differential.test.ts` (Node v26.15.0): **exit 0** (12s, 6/6).
- `./gradlew -p targets/compose/runtime/logic test --tests '*LogicDifferentialTest*' --no-daemon`: **exit 0** (602 фикстуры).
- `./gradlew -p targets/compose/runtime/ui testDebugUnitTest --tests '*CompiledKiln83Test*' --no-daemon`: **exit 0** (1m45s).
- `node cli/bin/kiln.mjs build --config conformance/kiln83-project/kiln.config.json --target dom --out /tmp/kiln83-dom-check`: **exit 0**.
- Снимок `node .orchestration/snapshot.mjs <root> <out>` против `.orchestration/base83.json`: **exit 0**, `478 записей; ошибок сборки: 0`, `Snapshot diffs: 0`.

### Полный прогон `checks.sh` (Node v26.15.0, 21/21)
Команда: `K=$PWD bash .orchestration/checks.sh` (общее время: 13m16s, **exit 0**):
- `install` exit=0 (0s)
- `typecheck` exit=0 (1s)
- `nodetest` exit=0 (213s)
- `h-golden` exit=0 (4s)
- `rt-logic` exit=0 (20s)
- `h-variants` exit=0 (89s)
- `h-focus` exit=0 (1s)
- `h-contracts` exit=0 (2s)
- `rt-compose` exit=0 (166s)
- `gplugin` exit=0 (211s)
- `androidapp` exit=0 (48s)
- `kilnhome` exit=0 (45s)
- `plasma` exit=0 (42s)
- `testdiff` exit=0 (31s)
- `h-ui` exit=0 (480s)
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
| M1 | `core/logic/analyzer.ts`: убрать `paramDecl.initializer` из проверки `optional` в `fnSignature.params` | `rt-logic` (`LogicDifferentialTest`) | Убита (exit 1) |
| M2 | `core/logic/analyzer.ts`: заменить `const isRest = Boolean(paramDecl?.dotDotDotToken)` на `const isRest = false` | `rt-logic` (`LogicDifferentialTest`) | Убита (exit 1) |
| M3 | `targets/compose/emit/logic.ts`: вернуть `if (!targetPkg && n.exported === n.local) continue;` в `emitExport` | `rt-logic` (`LogicDifferentialTest`) | Убита (exit 1) |
| M4 | `targets/compose/emit/logic.ts`: вернуть `fnArity(fn) < target.params.length` в `needsAdapter` | `rt-logic` (`LogicDifferentialTest`) | Убита (exit 1) |
| M5 | `targets/compose/emit/logic.ts`: отключить печать `@Composable` у реэкспортированного хука (`if (false && sig.composable)`) | `rt-compose` (`CompiledKiln83Test`) | Убита (exit 1) |

## 4. Что НЕ проверено
- Физический ТВ и Android-эмулятор не запускались: по контракту задача проверяется компиляцией и выполнением Kotlin на JVM (`rt-logic`) и Robolectric (`rt-compose`), а также веб-прогонами (`testdiff`, `nodetest`, `--target dom`).

## 5. Риски и вопросы
- Изменений публичного диалекта и новых запретов не потребовалось.
- Существующий сгенерированный код во всех проектах снимка (`base83.json`) не изменился (0 отличий).

## 6. Версии инструментов и изменённые файлы
- Инструменты: Node `v26.15.0`, pnpm `12.5.1`, OpenJDK `21.0.13.1`.
- Изменённые и добавленные файлы:
  - `core/logic/ir.ts`
  - `core/logic/analyzer.ts`
  - `core/parse/index.ts`
  - `core/parse/ui.ts`
  - `targets/compose/emit/logic.ts`
  - `targets/compose/emit/ui.ts`
  - `conformance/logic/fixtures-positive-83.ts`
  - `conformance/logic/fixtures-positive.ts`
  - `conformance/kiln83-project/kiln.config.json`
  - `conformance/kiln83-project/tsconfig.json`
  - `conformance/kiln83-project/src/logic/base.ts`
  - `conformance/kiln83-project/src/logic/re.ts`
  - `conformance/kiln83-project/src/logic/hooks-base.ts`
  - `conformance/kiln83-project/src/logic/hooks-re.ts`
  - `conformance/kiln83-project/src/screens/Main.module.css`
  - `conformance/kiln83-project/src/screens/Kiln83Main.tsx`
  - `targets/compose/runtime/ui/build.gradle.kts`
  - `targets/compose/runtime/ui/src/test/kotlin/app/kiln/runtime/CompiledKiln83Test.kt`
  - `tsconfig.json`
  - `docs/reviews/KILN-83.md`
