# Отчёт KILN-02b — недостающие токены и сценарии фокуса главной ТВ

> **Цель:** закрыть пробел №5 (базовые цветовые токены палитры главной Plasma в `spec/css/tokens-v2.json`) и пробел №7 п. (a)–(g) (сценарии фокуса главной ТВ) из сверки [KILN-02a](../research/home-mockups-2026-12.md).
> **Статус:** готово к приёмке
> **Обновлено:** 2026-12-22
> **Связанные:** [сверка KILN-02a](../research/home-mockups-2026-12.md), [токены v2](../../spec/css/tokens-v2.json), [контракт фокуса](../../spec/focus/contract.md), [дизайн-система Plasma](../design/plasma-design-system.md)

## 1. Что сделано

| Пункт приёмки | Статус | Файлы | Свидетельство |
| --- | --- | --- | --- |
| 1. Добавить недостающие цветовые токены палитры (пробел №5) в `spec/css/tokens-v2.json` и проверить разрешение `var(--…)` компилятором | выполнено | `spec/css/tokens-v2.json`, `packages/css-compiler/test/compiler.test.ts` | `python3 tools/check-spec.py` (exit 0), `pnpm test` (31/31 в `compiler.test.ts`, тест `defaultTheme exposes Plasma home palette tokens for var(--...) checks`) |
| 2. Добавить 7 сценариев фокуса (a)–(g) в `spec/focus/scenarios/` и прогнать на Chromium и Compose; минимально дописать недостающие механизмы контроллера | выполнено | `spec/focus/scenarios/home-*.json`, `spec/focus/scenarios/touch-scroll-cancel.json`, `spec/focus/scenario.schema.json`, `packages/runtime-web/src/focus.ts`, `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnFocus.kt`, `packages/test-harness/focus/scenario.mjs`, `packages/runtime-compose/src/test/kotlin/app/kiln/runtime/FocusScenarioTest.kt` | Chromium `focus` (25/25 сценариев, exit 0) и Compose `FocusScenarioTest` (25/25 сценариев, exit 0) |
| 3. Не трогать ожидающее владельца (Q1, Q2, Q4) | выполнено | `spec/focus/scenarios/root-back.json` и `spec/css/catalog.json` не изменялись | `git diff` содержит только токены, сценарии (a)–(g) и механизмы контроллера |
| 4. Мутации: ≥3 (по одной на новый механизм) на обеих целях | выполнено | `runtime-web` (`focus.ts`, `dom-focus.ts`) и `runtime-compose` (`KilnFocus.kt`, `KilnFocusModifier.kt`) | 6/6 мутаций (3 web + 3 Compose) убиты целевыми сценариями |

## 2. Добавленные цветовые токены (`spec/css/tokens-v2.json`)

Все значения взяты строго из дизайн-системы Plasma (`docs/design/plasma-design-system.md`, копия `plasma-tv:docs/design/18-design-system.md`) и сверены с ТВ-макетами главной (`home.html`, `home-menu-open.html`, `state-home-offline.html`, `sync-indicator-home.html`). `defaultTheme` в `packages/css-compiler/src/spec.ts` подхватывает их автоматически, поэтому проверка `var(--…)` компилятором видит все новые токены без правок компилятора.

| Ключ | CSS-переменная | Значение | Источник |
| --- | --- | --- | --- |
| `surface1` | `--surface1` | `#121219` | ДС §3 (`plasma-design-system.md#3-цвет-только-тёмная-тема`) |
| `surface2` | `--surface2` | `#1A1A23` | ДС §3 |
| `stroke` | `--stroke` | `#34343F` | ДС §3 |
| `strokeStrong` | `--stroke-strong` | `#66637A` | ДС §3 |
| `textSecondary` | `--text-secondary` | `#B9B7C6` | ДС §3 |
| `textTertiary` | `--text-tertiary` | `#8A889C` | ДС §3 |
| `warning` | `--warning` | `#FFB547` | ДС §3 |
| `danger` | `--danger` | `#FF6B6B` | ДС §3 |
| `imdbBg` | `--imdb-bg` | `#F5C518` | ДС §7.5 (`plasma-design-system.md#75-рейтинг-и-метаданные`) |
| `imdbText` | `--imdb-text` | `#000000` | ДС §7.5 |
| `tmdbBg` | `--tmdb-bg` | `#01B4E4` | ДС §7.5 |
| `tmdbText` | `--tmdb-text` | `#04121A` | ДС §7.5 |
| `ratingBadgeBg` | `--rating-badge-bg` | `#FFFFFF1F` | ДС §7.5 (подложка числа оценки) |
| `progressTrack` | `--progress-track` | `#FFFFFF40` | ДС §7.3a (`#FFFFFF` 25 %, `home.html`) |
| `badgeBackdrop` | `--badge-backdrop` | `#0A0A0FD9` | ДС §7.3a (`bg` 85 %, `home.html`) |
| `scrimStrong` | `--scrim-strong` | `rgba(10, 10, 15, 0.88)` | ДС §3 (левый scrim 88 %) |
| `scrimMedium` | `--scrim-medium` | `rgba(10, 10, 15, 0.55)` | ДС §7.1 (виньетка свёрнутого rail 55 %) |
| `scrimSoft` | `--scrim-soft` | `rgba(10, 10, 15, 0.4)` | ДС §7.1 (затемнение раскрытого rail 40 %) |
| `scrimClear` | `--scrim-clear` | `rgba(10, 10, 15, 0)` | ДС §3 (прозрачный край scrim 0 %) |
| `scrimRailExpanded` | `--scrim-rail-expanded` | `rgba(10, 10, 15, 0.95)` | ДС §7.1 (раскрытый rail 95 %) |
| `scrimRailMid` | `--scrim-rail-mid` | `rgba(10, 10, 15, 0.7)` | ДС §7.1 (раскрытый rail 70 %) |

## 3. Сценарии фокуса (a)–(g) и механизмы контроллера

### 3.1 Реализованные минимальные механизмы (`runtime-web` + `runtime-compose`)
- **Неактивируемые фокусируемые цели (`activatable: false`)** — добавлено необязательное поле `activatable` (по умолчанию `true`, в Kotlin — в конце конструктора `FocusTarget`) в `FocusTarget` (`focus.ts`, `KilnFocus.kt`) и в `spec/focus/scenario.schema.json`. В `press()` цели с `activatable === false` не начинают нажатие и не доставляют `activate` (нужно для блока «Обновляем данные…», ДС §7.8).
- **Переход со служебного `anchor` на первую карточку при публикации снимка** — в `publish()` (`focus.ts`, `KilnFocus.kt`) при `!loading` и текущем фокусе на зоне `kind === "anchor"` фокус переводится на первый доступный контентный элемент (`firstContent()`, исключая `anchor` и `rail`).
- **Пропуск пустых зон по цепочке рёбер** — в `navigateFrom()` (`focus.ts`, `KilnFocus.kt`) переход по `edges[direction]` обходит пустые зоны с защитой от циклов.
- **Событие `touchCancel`** — добавлено в `spec/focus/scenario.schema.json`, в `packages/test-harness/focus/scenario.mjs` (`PointerEvent("pointercancel")`) и в `FocusScenarioTest.kt` (`MotionEvent.ACTION_CANCEL`) для проверки отмены touch-press при захвате скроллом.

### 3.2 Таблица сценариев (обе цели: Chromium и Compose)

| Пункт | Файл сценария | Состояний | Chromium `focus` | Compose `FocusScenarioTest` |
| --- | --- | ---: | --- | --- |
| (a) Обход 7 пунктов rail, `profile`, пропуск `sync`, возврат в контент (без `Back` — ждёт Q4) | `spec/focus/scenarios/home-rail-traversal.json` | 14 | pass | pass |
| (b) `RowRetryTile` → OK → фокус на первую новую карточку после снимка | `spec/focus/scenarios/home-row-retry-tile.json` | 9 | pass | pass |
| (c) Упор `Right` в 3 нефокусируемых скелета хвоста, переход после догрузки | `spec/focus/scenarios/home-row-loading-tail.json` | 5 | pass | pass |
| (d) Фокусируемый блок «Обновляем данные…» (`OK` no-op) и передача фокуса на 1-ю карточку | `spec/focus/scenarios/home-updating-placeholder.json` | 10 | pass | pass |
| (e) Баннер оффлайна над рядами (`Up` → «Повторить», `OK`, `Left` → rail) + пустой ряд ниже | `spec/focus/scenarios/home-offline-banner.json` | 9 | pass | pass |
| (f) Стартовый экран скелета (`anchor` без `focusVisible` и `OK` → 1-я карточка при снимке) | `spec/focus/scenarios/home-loading-anchor.json` | 8 | pass | pass |
| (g) Отмена touch-press при захвате скроллом (`touchCancel` → `touchUp` без активации, затем чистый тап) | `spec/focus/scenarios/touch-scroll-cancel.json` | 6 | pass | pass |

## 4. Мутации (обе цели)

Каждая мутация вносилась по одной, прогонялась на целевом наборе и откатывалась до чистого состояния.

| # | Цель | Мутация | Итог | Упавший тест |
| --- | --- | --- | --- | --- |
| M1-web | Web (`runtime-web/src/focus.ts`) | Удалена проверка `&& this.targets.get(id)?.activatable !== false` в `press()` | убита (exit 1) | `home-updating-placeholder step 3` |
| M1-compose | Compose (`runtime-compose/.../KilnFocus.kt`) | Удалена проверка `&& targets[it]?.activatable != false` в `press()` | убита (exit 1) | `FocusScenarioTest.scenariosUseComposeFocusCallbacks` (`AssertionError`) |
| M2-web | Web (`runtime-web/src/focus.ts`) | Отключена ветка `else if (anchored && !loading)` в `publish()` | убита (exit 1) | `home-loading-anchor step 4` |
| M2-compose | Compose (`runtime-compose/.../KilnFocus.kt`) | Отключена ветка `else if (anchored && !loading)` в `publish()` | убита (exit 1) | `FocusScenarioTest.scenariosUseComposeFocusCallbacks` (`ComparisonFailure`) |
| M3-web | Web (`runtime-web/src/dom-focus.ts`) | Отключён обработчик `pointercancel` | убита (exit 1) | `touch-scroll-cancel step 2` |
| M3-compose | Compose (`runtime-compose/.../KilnFocusModifier.kt`) | В `pointerInput` передан `id` безусловно вместо `id.takeIf { up != null }` | убита (exit 1) | `FocusScenarioTest.scenariosUseComposeFocusCallbacks` (`AssertionError`) |

## 5. Прогоны проверок

| Команда | Код выхода | Время | Ключевой вывод |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 0.05 s | `Lockfile is up to date` |
| `pnpm typecheck` | 0 | 0.09 s | `tsrs -p tsconfig.json` (без ошибок) |
| `pnpm test` | 0 | 4.74 s | `node --test packages/*/test/*.test.ts` (0 fail, 0 skipped) |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 24.41 s | `BUILD SUCCESSFUL in 24s` (25 сценариев в `FocusScenarioTest`) |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | 0 | 4.16 s | `Verified 108 cases with Chromium 145.0.7632.6` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 0 | 1.07 s | `Verified 25 focus scenarios with Chromium 145.0.7632.6` + paint + leaving hit-test |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 2.28 s | `Chromium: four plural rules, reactive locale, direct URL, replace, player exclusion, browser history, Back, and entry context` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` | 0 | 1.41 s | `UI trace: DOM equals shared fixture` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness scenario` | 0 | 2.45 s | `Scenario DOM: Catalog + InfiniteQuery + Translations + Details + Back Focus + Cancel + Home + 0 STRICT_READ_UNTRACKED OK` |
| `python3 tools/check-spec.py` | 0 | 0.06 s | `spec: OK (96 CSS-свойств, 22 CSS-фикстур, 60 диагностик, 25 сценариев фокуса)` |
| `python3 tools/check-privacy.py` | 0 | < 1 s | `privacy: 0 hits` (запущено последним после финализации отчёта) |

## 6. Что ждёт владельца (не тронуто)

- **Q1** — макеты главной для телефона, раскладушки и планшета в репозитории Plasma.
- **Q2** — способ выражения левой альфа-маски `MediaRow` (`mask-image` в каталоге CSS vs опция `VirtualList`).
- **Q4** — поведение `Back` в раскрытом rail на Главной (текущий контракт `spec/focus/contract.md` и `root-back.json` оставлены без изменений).

## 7. Версии инструментов и изменённые файлы

- Node `v24.15.0`, pnpm `12.5.1`, Python `3.14.10`, Chromium `145.0.7632.6`.
- Изменены:
  - `spec/css/tokens-v2.json`
  - `packages/css-compiler/test/compiler.test.ts`
  - `spec/focus/scenario.schema.json`
  - `packages/runtime-web/src/focus.ts`
  - `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnFocus.kt`
  - `packages/test-harness/focus/scenario.mjs`
  - `packages/runtime-compose/src/test/kotlin/app/kiln/runtime/FocusScenarioTest.kt`
- Добавлены:
  - `spec/focus/scenarios/home-rail-traversal.json`
  - `spec/focus/scenarios/home-row-retry-tile.json`
  - `spec/focus/scenarios/home-row-loading-tail.json`
  - `spec/focus/scenarios/home-updating-placeholder.json`
  - `spec/focus/scenarios/home-offline-banner.json`
  - `spec/focus/scenarios/home-loading-anchor.json`
  - `spec/focus/scenarios/touch-scroll-cancel.json`
  - `docs/reviews/KILN-02b.md`
