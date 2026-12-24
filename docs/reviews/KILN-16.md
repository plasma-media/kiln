# KILN-16. Структура «ядро и цели», шаг 1: переезд

> **Цель:** перенести репозиторий с `packages/` на `core/`, `targets/compose`, `targets/web`, `cli/`, `conformance/`; только переезд файлов + правки путей/импортов/экспортов, без развязки кода.
> **Статус:** действует
> **Обновлено:** 2026-12-23
> **Связанные:** [решения](../decisions.md), [правила](../../AGENTS.md)

## Главный критерий

Сгенерированный код совпадает с прежним байт-в-байт: `cmp /tmp/kiln16/before.json /tmp/kiln16/final.json` — **446 записей, 0 ошибок сборки, CMP_OK (exit 0)**.

## Таблица переезда (по факту, `git mv`, история сохранена — 203 R в `git status`)

| Было | Стало |
| --- | --- |
| `packages/ir/src` | `core/ir` |
| `packages/css-compiler/src` | `core/style` |
| `packages/logic/src/{analyzer,ir,project,source-map,kiln-logic-dts,index}.ts` | `core/logic` |
| `packages/frontend/src` | `core/parse` |
| `packages/cli/types/*.d.ts` | `core/api` |
| `packages/logic/src/emit-kotlin.ts` | `targets/compose/emit/logic.ts` |
| `packages/cli/src/ui-compose.ts` | `targets/compose/emit/ui.ts` |
| `packages/cli/src/compose-{styles,layout,motion,variants}.ts` | `targets/compose/emit/styles/…` |
| `packages/runtime-compose` | `targets/compose/runtime/ui` |
| `packages/runtime-logic` | `targets/compose/runtime/logic` |
| `packages/gradle-plugin` | `targets/compose/gradle-plugin` |
| `packages/logic/src/emit-js.ts` | `targets/web/emit/logic.ts` |
| `packages/cli/src/ui-dom.ts` | `targets/web/emit/ui.ts` |
| `packages/runtime-web` | `targets/web/runtime` |
| `packages/vite-plugin` | `targets/web/vite-plugin` |
| `packages/cli/{bin,src,package.json}` | `cli/` |
| `packages/test-harness` | `conformance` |
| `packages/{ir,css-compiler,frontend}/test` | `core/test/{ir,style,parse}` |
| `packages/logic/test/analyzer.test.ts` | `core/test/logic`; остальное → `conformance/logic` |
| `packages/cli/test`: `compose-*` → `conformance/compose` (см. ниже), прочее → `cli/test`, `golden` → `cli/test/golden` |
| `packages/primitives` | удалён (никто не импортировал; упоминания — строки диагностик устаревания) |

`git ls-files packages` — пусто; `git grep -nE "(^|[^a-z-])packages/"` (кроме `docs/reviews`, `docs/evidence`, `docs/research`, `docs/decisions.md`, `pnpm-lock.yaml`) — пусто (exit 1). `pnpm-lock.yaml`: только пути/имена, версии не менялись.

## Переносы и правки из-за правила направления / цикла симлинков

1. **`Manifest`/`Target`** тип: из `cli/src/index.ts` → `core/parse/index.ts` (vite-plugin = цель, не может импортировать cli); `cli` реэкспортирует `Target`.
2. **Шимы типов** `cli/types.d.ts`, `cli/prelude.d.ts` (`export * from "@plasma-media/kiln-core/api"`): Node не принимает `../` в `exports` (ERR_PACKAGE_PATH_NOT_EXPORTED), поэтому `@plasma-media/kiln` резолвится через шим в `cli`.
3. **Пути примитивов**: `primitiveDeclaration` (`core/parse/ui.ts`), проверки `/core/api/` в `core/parse/index.ts`, `primitiveTypeUrls` (+ `core/package.json`, шимы) — типы переехали из `cli/types/` в `core/api/`.
4. **`generate-compiled-parity.mjs` / `generate-compiled-variants.mjs`**: из `targets/compose/runtime/ui/scripts/` → `cli/scripts/` (цель↛cli). Затем `generate-compiled-variants.mjs` → `conformance/scripts/` — разрыв цикла `cli↔conformance` (`cli → kiln-layout-parity` + `conformance → cli`).
5. **Цикл `cli↔targets/compose` и конфликт задания §2/§3/§5**: тесты `targets/compose/test/compose-{layout,overflow,catalog-coverage}.test.ts` импортируют `build` из `@plasma-media/kiln/cli` — нарушает «цель↛cli» (границы-тест §5) и создаёт цикл симлинков `cli → kiln-target-compose → targets/compose → cli`, который ломает Gradle: `KilnPluginTest.copyRecursively` зацикливается (NoSuchFileException), `generateContractTestSources` падает с Java heap space (DirectorySnapshotter ходит по циклу). **Решение координатора (вариант c):** эти 3 теста перенесены в `conformance/compose` (conformance может зависеть от всех пакетов); `targets/compose → cli` убрано из `package.json`; импорты `../emit/styles/*` заменены на `@plasma-media/kiln-target-compose/emit/styles/*` (добавлены exports).
6. **vite-plugin↛kiln**: зависимости `kiln` у плагина нет. Плагин резолвит `@plasma-media/kiln/package.json` через `createRequire(<абсолютный путь конфига>)` — пакет ищется от приложения-владельца конфига, у которого `kiln` в зависимостях; рядом лежит `bin/kiln.mjs`, корень для `compilerInputs` — `dirname(realpath(package.json))/..`. Если пакет не найден — понятная ошибка «добавьте `@plasma-media/kiln` в зависимости приложения». Экспорт `./package.json` у `core` и целей убран (больше никому не нужен; у `cli` оставлен — он и есть цель резолва).
7. **`FocusScenarioTest.kt`**: `fixtureDir.resolve("../../spec/…")` → `"../spec/…"` (fixtureDir теперь `conformance`, а не `packages/test-harness`).
8. KILN-16 закоммичен **одним** коммитом `16eedb9` (координатор разрешил объединение; промежуточные состояния по пунктам (а)–(е) независимо не собирались из-за взаимозависимости `core↔logic↔cli↔targets`). Зелёное состояние — только на финальном дереве. FIX-доделки — отдельными коммитами по пунктам (`38adace`, `8dc8e1c`, `666d397`, `0de30c9`, `00da9ca`, …).

## Проверки (exit-код каждой)

| Проверка | Результат |
| --- | --- |
| `cmp` снимков до/после | 446 записей, 0 ошибок, **0** |
| `pnpm install --frozen-lockfile` | **0** |
| `pnpm typecheck` | **0** |
| `pnpm test` | **145/145** (144 базовых + `boundaries.test.ts`), **0** |
| conformance (`PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright`): `golden --check` (108), `variants --check`, `focus` (25), `contracts`, `ui`, `scenario` | все **0** |
| `pnpm --dir fixtures/web-app build` | **0** |
| Gradle `--no-daemon`: `test` в `targets/compose/runtime/{logic,ui}`, `targets/compose/gradle-plugin`; `assembleDebug` в `fixtures/android-app`; `assembleRelease` в `bench/kiln-flex`, `bench/ui-proto/kiln-{home,plasma}` | все **0** |
| Мутация `compilerInputs`: пробел в `core/style/index.ts` и `targets/compose/emit/ui.ts` → `compileKilnDebug` выполняется (не UP-TO-DATE); пробелы возвращены | подтверждено |
| Мутация границ: запрещённый импорт `@plasma-media/kiln/cli` в `core/style/index.ts` → `boundaries.test.ts` падает; возвращён → проходит | подтверждено |
| `git ls-files packages` / `git grep packages/` | пусто |
| `python3 tools/check-spec.py` | **0** (97 CSS-свойств, 24 фикстур, 67 диагностик, 25 сценариев фокуса) |
| `python3 tools/check-privacy.py` | см. ниже (последний шаг) |

## Не проверено / оговорки

- Физические ТВ, эмулятор, `adb`, `./gradlew --stop` — не использовались (запрет задания).
- `test:diff` существует и восстановлен: `conformance/package.json` → `"test:diff": "KILN_DIFF_JVM=1 node --test logic/differential.test.ts"` (на `main` был в `packages/logic/package.json`; без `KILN_DIFF_JVM=1` JVM-сравнение пропускается, поэтому `pnpm test` его не заменяет). Запуск `pnpm --dir conformance run test:diff`: **exit 0, 6 тестов, 0 fail, 0 skipped** (JVM-сравнение Node↔JVM отработало через `./gradlew -p targets/compose/runtime/logic`).
- `boundaries.test.ts` проверяет статические `import`/`export` на строках начала, динамические `import("…")` и `import.meta.resolve("…")` (в том числе в типах), а также обход по пути: в исходниках `core` и `targets` (кроме папок `test`) нет строк с путём в `cli/bin`, `cli/src`, `conformance/`. Регулярки `strip()` (шаблонные строки `(?:[^`\\]|\\.)*`, блочные комментарии `\/\*[\s\S]*?\*\/`) исправлены; мутации по каждому новому виду подтверждены (тест падает → возврат).