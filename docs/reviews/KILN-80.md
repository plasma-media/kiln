# KILN-80: позиции из одного слова и `scale(0)` на Compose

## 1. Что сделано

| Пункт | Статус | Файл / строки | Свидетельство |
| --- | --- | --- | --- |
| `parsePosition`: одно значение → вторая ось `center` (`50%`); `top`/`bottom` → `x = 50%`, `y = 0%/100%`; `left`/`right`/`center`/`10px`/`25%`/`0` → `x = <val>`, `y = 50%` | выполнено | `targets/compose/emit/styles/styles.ts:274-292` | `conformance/compose/position-scale.test.ts` (5/5), `CompiledPositionScaleTest` (4/4) |
| Покрытие всех трёх потребителей `parsePosition`: `background-position` (включая слои через запятую и сокращение `background`), центр `radial-gradient(… at …)`, `transform-origin` (`scale` и `rotate`) | выполнено | `conformance/scripts/position-scale-project.mjs`, `conformance/position-scale.mjs`, `targets/compose/runtime/ui/src/test/kotlin/app/kiln/runtime/CompiledPositionScaleTest.kt` | 21/21 пиксельных блоков и 15/15 `transform-origin` блоков совпали с Chromium |
| `parseTransform`: сохранение `0` (`-0`, `0.0`, `.0`) в `scale`, `scaleX`, `scaleY` (оба аргумента `scale(x, y)`) и `rotate` без `\|\| 1` | выполнено | `targets/compose/emit/styles/styles.ts:414-449` | `conformance/compose/position-scale.test.ts`, `CompiledPositionScaleTest` (статически, в классе, `transition` в обе стороны, `@keyframes`, `:leaving`, рядом с `translate`/`rotate`) |
| Публичный диалект и грамматика не расширены (`top left`, `center left`, `bottom right` по-прежнему дают `KCSS0002`) | выполнено | `conformance/compose/position-scale.test.ts:85-100` | Проверено `compileCss` на `background-position`, `transform-origin`, `radial-gradient` |
| Аудит `layout.ts`, `motion.ts`, `variants.ts`, `paint-cover.ts` на трактовку `scale(0)` как отсутствия преобразования | выполнено | См. раздел 2 | Нигде ноль не трактуется как «нет преобразования» |
| Аудит всех `\|\| <число>` в `targets/compose/emit/styles/` | выполнено | См. раздел 2 | Исправлены 4 места в `parseTransform`; остальные безопасны |
| Сравнение снимка против `.orchestration/base80.json` | выполнено | См. раздел 4 | 478 записей, 0 отличий |
| Журнал `docs/dev/compose-differences.md`: закрыты строки об исправленном | выполнено | `docs/dev/compose-differences.md:5,432-433` | Обе строки сняты из «не исправлялось», остальное не тронуто |
| Новый тестовый класс с `DrainMainLooper` (`order = 0`) | выполнено | `targets/compose/runtime/ui/src/test/kotlin/app/kiln/runtime/CompiledPositionScaleTest.kt:37` | `@get:Rule(order = 0) val drain = DrainMainLooper()` |

## 2. Аудит генератора и `|| <число>` в `targets/compose/emit/styles/`

### Проверка `scale(0)` в генераторе
- `targets/compose/emit/styles/layout.ts:654`: использует `op.sx ?? 1` и `value !== 1`, поэтому `0` эмитирует `this.scaleX = 0f` / `this.scaleY = 0f`.
- `targets/compose/emit/styles/motion.ts:153,245,321`: использует `o.sx ?? 1`, сравнивает строковые литералы (`"0f"` против `"1f"`), корректно анимирует переходы и `@keyframes` с `scale(0)` в обе стороны.
- `targets/compose/emit/styles/variants.ts:688`: `paintsAbove` проверяет `s.transform.length > 0` (`scale(0)` даёт длину 1, создаёт stacking context как в CSS).
- `targets/compose/emit/paint-cover.ts:69`: `shapeProblem` проверяет `s.transform.length` (`scale(0)` отклоняет элемент из paint-cover).

### Все `|| <число>` в `targets/compose/emit/styles/`
- `styles.ts:424,425,428,430` (`scale`, `scaleX`, `scaleY`): `Number.parseFloat(...) || 1` — **дефект** (`0` законное значение CSS), **исправлено** на `Number.isFinite(n) ? (n === 0 ? 0 : n) : 1`.
- `styles.ts:432` (`rotate`): `Number.parseFloat(...) || 0` — fallback равен `0`, так что `0` оставался `0`; приведено к единому виду с `Number.isFinite(n) ? (n === 0 ? 0 : n) : 0`.
- `styles.ts:538` (`font-weight`): `Number.parseInt(raw["font-weight"] ?? "400", 10) || 400` — в CSS-диалекте `font-weight` принимает только целые `100..900` (`font-weight-number`), `0` отклоняется грамматикой (`KCSS0002`). Оставлено без изменений.
- `motion.ts:186` (`peakOf`): `Math.max(0, ...values.map(value => Number.parseFloat(value ?? "0") || 0))` — fallback `0` и `Math.max(0, ...)`; используется только для оценки наличия ненулевой константы (`grow`, `shrink`, `gap`). Оставлено без изменений.

## 3. Кнопка с `scale(0)`: фокус и нажатие

- **Chromium** (`conformance/position-scale.mjs`): `sc_btn` (`transform: scale(0)`) принимает программный фокус (`document.activeElement.id === "sc_btn"`), `Enter` вызывает `onClick` (`statusAfterEnter = "11"`), DOM `.click()` вызывает `onClick` (`statusAfterDomClick = "21"`).
- **Compose** (`CompiledPositionScaleTest.scaleZeroButtonFocusAndClickBehaviour`): `SemanticsActions.RequestFocus` ставит фокус (`afterFocus = "1"`), `performKeyInput { pressKey(Key.Enter) }` вызывает `onClick` (`afterEnter = "11"`), `SemanticsActions.OnClick` вызывает `onClick` (`afterClick = "21"`).
- **Итог:** поведение совпадает с Chromium, расхождения для `compose-differences.md` нет.
- Примечание по `boundsInRoot`: при вырожденной матрице `graphicsLayer` (`scaleX == 0f` или `scaleY == 0f`) Compose возвращает `Rect.Zero` (`[0, 0, 0, 0]`), а `positionInRoot` переносит начало координат в точку схлопывания, совпадающую с `(x, y)` из `getBoundingClientRect()` Chromium; при рисовании на `Canvas` элемент не рисует ни одного пикселя.

## 4. Снимок против `.orchestration/base80.json`

- Команда: `node .orchestration/snapshot.mjs . /tmp/kiln-snap-after80.json` + сравнение всех ключей с `.orchestration/base80.json`.
- Результат: **478 записей, 0 ошибок сборки, 0 отличий**. Ни один существующий фикстурный экран или эталон не изменил раскладку и сгенерированный код.

## 5. Прогоны

### Воспроизведение до правки `styles.ts`
- `PLAYWRIGHT_BROWSERS_PATH=<playwright-cache> node conformance/position-scale.mjs` → exit 0 (`21 position boxes, 36 scale boxes (3 states)`).
- `node --test conformance/compose/position-scale.test.ts` → exit 1 (4/4 целевых теста упали: `background-position: left` дал `y: 0%`, `radial-gradient at top` дал `x: 0%`, `parseTransform("scale(0)")` дал `sx: 1, sy: 1`, эмиттер отбросил `scale(0)`).
- `./gradlew -p targets/compose/runtime/ui testDebugUnitTest --tests 'app.kiln.runtime.CompiledPositionScaleTest' --no-daemon` → exit 1, 2m50s (3/3 упали: 16/21 пиксельных расхождений по всем однословным `background-position` и `radial-gradient`, 87 расхождений границ по `transform-origin` и `scale(0)`, `sc_trans_to0` остался 80.0 вместо ~40).

### После правки `styles.ts` и слияния `main` (`a124287`)
- `pnpm typecheck` → exit 0.
- `node --test conformance/compose/position-scale.test.ts` → exit 0 (5/5 pass).
- `./gradlew -p targets/compose/runtime/ui testDebugUnitTest --tests 'app.kiln.runtime.CompiledPositionScaleTest' --no-daemon` → exit 0, 30s (4/4 pass).
- Полный прогон `K=$PWD bash .orchestration/checks.sh` (16m28s):
  - `install` exit=0 (0s)
  - `typecheck` exit=0 (0s)
  - `nodetest` exit=0 (237s)
  - `h-golden` exit=0 (7s)
  - `rt-logic` exit=0 (23s)
  - `h-variants` exit=0 (116s)
  - `h-focus` exit=0 (2s)
  - `h-contracts` exit=0 (5s)
  - `rt-compose` exit=0 (286s)
  - `h-ui` exit=1 (441s) — падение `kiln52.mjs --check` под параллельной нагрузкой с Gradle
  - `h-scenario` exit=0 (8s)
  - `webapp` exit=0 (2s)
  - `gplugin` exit=0 (276s)
  - `androidapp` exit=0 (42s)
  - `kilnhome` exit=0 (44s)
  - `plasma` exit=0 (41s)
  - `testdiff` exit=0 (31s)
  - `why-ts` exit=0 (0s)
  - `why-lcss` exit=0 (0s)
  - `spec` exit=0 (0s)
  - `privacy` exit=0 (8s)
- Повторный отдельный прогон `h-ui`: `PLAYWRIGHT_BROWSERS_PATH=<playwright-cache> pnpm --dir conformance ui` → **exit 0** (7m31s; все скрипты включая `kiln52.mjs --check` и `position-scale.mjs --check` прошли).
- Финальная проверка приватности после написания отчёта: `python3 tools/check-privacy.py` → exit 0.

## 6. Мутации (`targets/compose/emit/styles/styles.ts`)

| Мутация | Node (`position-scale.test.ts`) | Compose (`CompiledPositionScaleTest`) |
| --- | --- | --- |
| M1: убрать ветку `parts[0] === "bottom"` в `parsePosition` | убита (exit 1) | убита (exit 1) |
| M2: вернуть повтор единственного значения на Y в `parsePosition` | убита (exit 1) | — |
| M3: вернуть `n \|\| 1` в `parseTransform` (`scale`) | убита (exit 1) | убита (exit 1) |
| M4: вернуть `n \|\| 1` в `parseTransform` (`scaleX`) | убита (exit 1) | — |
| M5: вернуть `n \|\| 1` в `parseTransform` (`scaleY`) | убита (exit 1) | — |

Все 5 мутаций убиты, `styles.ts` восстановлен.

## 7. Что НЕ проверено, риски и инструменты

- Физические ТВ и Android-эмулятор не использовались (по условию задачи).
- В `h-ui` скрипт `kiln52.mjs --check` чувствителен к параллельной нагрузке CPU с Gradle (упал в параллельном прогоне, прошёл при отдельном запуске).
- Инструменты: Node `v24.15.0`, pnpm `12.5.1`, OpenJDK `21.0.13.1`.
- Изменённые/добавленные файлы:
  - `targets/compose/emit/styles/styles.ts`
  - `targets/compose/runtime/ui/build.gradle.kts`
  - `targets/compose/runtime/ui/src/test/kotlin/app/kiln/runtime/CompiledPositionScaleTest.kt`
  - `conformance/package.json`
  - `conformance/position-scale.mjs`
  - `conformance/position-scale.golden.json`
  - `conformance/scripts/position-scale-project.mjs`
  - `conformance/scripts/position-scale-project.d.mts`
  - `conformance/scripts/generate-compiled-position-scale.mjs`
  - `conformance/compose/position-scale.test.ts`
  - `docs/dev/compose-differences.md`
  - `docs/reviews/KILN-80.md`
