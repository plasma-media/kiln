# KILN-17 — ускорение сгенерированных Compose-экранов

> **Цель:** зафиксировать результаты четырёх оптимизаций на стороне Compose-выхода (TSX/CSS не менялись).
> **Статус:** действует
> **Обновлено:** 2026-12-23
> **Связанные:** [эмиттер v2, раздел 10](../dev/compose-emitter-v2.md), [замеры на ТВ](../evidence/tv-kiln-plasma-2026-12-23.md)

## Пункты

1. **Пропы компонентов как функции чтения `() -> T`** — коммит `5e08aa2`.
   Вызов `Ui_X` получает выражения пропа в лямбдах, скоуп вызывающего не подписывается на сигнал; хендлеры (тип-функция) — значениями; выражения с composable-only вызовами и локациями композиции вычисляются до вызова. Внутри `Ui_X` пропы через `rememberUpdatedState` + стабильный геттер — memo/effect/handler видят свежее значение.
   **Мутация:** фикстура `prop-lazy` (20 карточек, сигнал читает только фокусированная): старый эмиттер — 20 перекомпонований на смену фокуса, новый — `[btn:c7]`; тест `LazyPropsTest` на старом эмиттере падает, то есть ловит регрессию.
   Тесты: `LazyPropsTest` (runtime/ui, Robolectric), ассерты в `conformance/compose/compose-layout.test.ts`, обновлённые golden `cli/test/golden/ui/` (только пункт 1).
2. **`CompositingStrategy.ModulateAlpha`** — коммит `b023ee6`.
   Ставится только у `Image`, если `graphicsLayer` начинается с `.graphicsLayer { `, других групп покраски нет, альфа присутствует и нет `visibility: hidden`. Тесты: `targets/compose/test/compose-styles.test.ts`.
3. **Аксиальный градиент полосой битмапа** — коммит `bfbe093`.
   `Modifier.kilnAxialGradient(listOf(...), horizontal, reverse)` в `targets/compose/runtime/ui/.../KilnAxialGradient.kt`: `drawWithCache` рендерит полос 1×H / W×1 один раз в точном размере элемента, `drawImage` растягивает строки один-в-один. SDK 37 не имеет 6-аргументного `LinearGradient` — используется 7-аргументный с явными позициями. Пропускаются скругления и дубли позиций (остаются на штатном `Brush`).
   Проверка: юнит-тесты эмиттера (`compose-styles.test.ts`), сборка `kiln-home` с 5 применениями (exit 0). Попиксельный паритет с шейдером и скорость на ТВ не измерялись — физического ТВ в задаче не было.
4. **`-webkit-line-clamp` → `TextOverflow.Ellipsis`** — коммит `f30273a`.
   В `resolveDeclarations` `ellipsis` при `resolvedMaxLines !== null`. Голый `overflow: hidden` остаётся `Clip` без многоточия.
   Тесты: юнит (`compose-styles.test.ts`) и сквозной (`compose-layout.test.ts`: кламп → `maxLines = 3` + `Ellipsis`; `overflow: hidden` → `Clip`, без `maxLines`).

## Находка вне области (не исправлялась)

`targets/compose/emit/styles/styles.ts:266`: `angle = Number.parseFloat(...) || 180` превращает `0deg` в 180 — вертикальный градиент вместо горизонтального. Баг парсера существовал до KILN-17; пункт 3 его не обходит (угол берётся как есть). Fix — отдельная задача.

## Среда (не влияет на код)

- `fixtures/android-app assembleDebug`: D8 `OutOfMemoryError` без `-Dorg.gradle.jvmargs="-Xmx6g"`; с флагом — exit 0.
- `kiln-plasma assembleRelease` (flexbox): первый прогон упал на `R-def.txt` (входная задача отсутствовала), повтор — exit 0. Транзиентный сбой, не связанный с изменениями.
- Conformance-скриптам нужен Chromium: установлен `playwright chromium-headless-shell v1208` в `~/.cache/ms-playwright`.

## Проверки (exit-коды)

| Команда | Exit |
| --- | --- |
| снапшот до/после (446 записей, 0 ошибок; DOM 59 ключей — 0 расхождений) | 0 |
| `pnpm install --frozen-lockfile` (пункт 1 менял локфайл) | 0 |
| `pnpm typecheck` | 0 |
| `pnpm test` (150/150) | 0 |
| `pnpm --dir conformance run test:diff` | 0 |
| `chromium.mjs --check` (108 кейсов) / `variants.mjs --check` | 0 / 0 |
| `focus/chromium.mjs`, `contracts.mjs`, `ui.mjs`, `scenario.mjs` | 0 × 4 |
| Gradle `test`: runtime/logic, runtime/ui, gradle-plugin | 0 × 3 |
| `assembleDebug` fixtures/android-app (`-Xmx6g`) | 0 |
| `assembleRelease` kiln-home: flexbox / kiln | 0 / 0 |
| `assembleRelease` kiln-plasma: flexbox (первый — сбой среды, повтор) / kiln | 0 / 0 |
| `tools/check-spec.py` | 0 |
| `tools/check-privacy.py` (последний шаг) | 0 |

DOM-выход побайтово идентичен: сравнение снапшотов до и после всех четырёх пунктов.