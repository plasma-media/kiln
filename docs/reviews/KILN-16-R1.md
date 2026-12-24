# Ревью KILN-16-R1: переезд на «ядро и цели»

> **Цель:** найти то, что тесты и сборки не ловят в `main..HEAD`.
> **Статус:** действует
> **Обновлено:** 2026-12-23
> **Связанные:** [задание](../../.orchestration/queue/KILN-16.md), [отчёт KILN-16](KILN-16.md)

Тесты и сборки не повторял (по заданию). Проверял чтением диффа и `git show main:…`.

## Находки

1. **P1, ПОДТВЕРЖДЕНО.** `targets/compose/runtime/logic/build.gradle.kts`, `inputs.files(...)` задачи `generateLogicDiffSources` (строки ~27–36). `conformance/logic/generate-diff.ts` (строки 6–7) импортирует `targets/web/emit/logic.ts` и `targets/compose/emit/logic.ts`. На `main` эмиттеры лежали в `packages/logic/src` и входили через `fileTree("../logic/src")`. Сейчас в входах только `core/logic`, `core/ir`, `core/test/logic`, `conformance/logic`, `targets/web/runtime/src`. Правка эмиттера не пересоздаёт дифференциальные источники, задача остаётся up-to-date и тест даёт ложный зелёный. Исправление: добавить `fileTree("…/targets/compose/emit")`, `fileTree("…/targets/web/emit")` и их `package.json`.
2. **P2, ПОДТВЕРЖДЕНО.** `core/parse/index.ts:20-22`: `primitiveTypeUrls` ссылается на `../../cli/package.json`, `../../cli/types.d.ts`, `../../cli/prelude.d.ts`. Это скрытая зависимость `core → cli`. `conformance/boundaries.test.ts` её не видит: проверка путей (`PATH_BYPASS`) ищет только `cli/bin`, `cli/src`, `conformance/`, а проверка относительных импортов смотрит лишь на `import`/`export`, не на `new URL("../../cli/…")`. Правка нужна либо в списке, либо в тесте (добавить `cli/` целиком и `new URL`). Развязку кода не требую, но тест сейчас обещает больше, чем проверяет.
3. **P3.** `conformance/boundaries.test.ts`, `walk` (расширения `ts|mjs`): не сканирует `.tsx`, `.cts`-подобные и `.kts`. Сейчас `.tsx` в `core/targets/cli` нет, поэтому дыры нет, но она появится с первым `.tsx`. Регулярка `strip` режет `//…` внутри строк (`"http://…"`) до конца строки: импорт после такой строки на той же строке не ловится. Практического обхода сейчас нет. Граница по `package.json` (`dependencies`) не проверяется вовсе.
4. **P3, ВЕРОЯТНО.** `core/parse/ui.ts:118` и `core/parse/index.ts:589`: проверка «файл из Kiln». `"/core/api/"` примет любой чужой `.d.ts` по пути вида `app/src/core/api/x.d.ts`. На `main` было `/cli/types/` (тоже подстрока, но каталог `cli/types` у приложения встречается реже). В обратную сторону: при установке не через симлинк (реальный путь `node_modules/@plasma-media/kiln-core/api/…`) шим `cli/types.d.ts` разворачивается в файл, который не содержит ни `/core/api/`, ни `/node_modules/@plasma-media/kiln/` — стало быть, `usesAmbientAdapter`/`primitiveDeclaration` дадут ложное «чужой». В монорепозитории (симлинки pnpm, realpath в `core/api`) работает. Также `index.ts:589` не знает `/cli/types.d.ts`, а `ui.ts:118` знает — проверки рассогласованы; прежний случай (`/node_modules/@plasma-media/kiln/…`) сохранён и шире (весь пакет, не только `types/`).
5. **P3.** Живые документы: `docs/dev/logic.md:146` — `includeBuild("../runtime-logic")` (теперь `../logic`); `docs/dev/compose-emitter-v2.md:418` — `test-harness/variants.cases.mjs` (теперь `conformance/variants.cases.mjs`); `compose-emitter-v2.md:406,416` и `logic.md:134` называют `css-compiler`, `@plasma-media/kiln-logic` — пакетов больше нет (теперь `core/style`, `core/logic`). `README.md` и `AGENTS.md` старых путей не содержат.

## Проверено, замечаний нет

- Gradle `fixtures/android-app`, `bench/kiln-flex`, `bench/ui-proto/*`: `compilerInputs` = `core/{parse,ir,style,logic}`, `cli/src`, `targets/{compose,web}/emit` — полный прежний набор (`frontend`, `ir`, `css-compiler`, `logic`, `cli/src`, эмиттеры из `logic`/`cli`). `core/api` и `cli/*.d.ts` не входы, как и `cli/types` на `main`.
- `targets/compose/runtime/ui/build.gradle.kts`: глубина `../../../../`, входы `core/{ir,style,logic,parse,api/*.d.ts,package.json}`, `cli/{bin,src,types.d.ts,prelude.d.ts,package.json}`, эмиттеры и `package.json` целей — не меньше прежнего (`*/package.json` заменён поимённо). `gradle-plugin`: `kiln.root` `../../..` верно.
- Потерянные файлы: из `main..HEAD` удалены только `package.json` старых пакетов (заменены `core`, `cli`, `targets/*`, `conformance`), `packages/primitives/*` (→ `core/api`, шимы `cli/types.d.ts`, `cli/prelude.d.ts`) и `docs/evidence/tv-kiln-plasma-2026-12-23.md`. Последнее — не удаление: файл добавлен в `main` (bdc6774) после базы ветки; при слиянии сохранится. Голдены, фикстуры, `test:diff`, все скрипты `test-harness` перенесены (R100/R09x). Лицензий и полей `license`/`engines` в старых пакетах не было.
- Тестовый glob в `package.json` покрывает `core/test/*/`, `cli/test`, `conformance/{logic,compose}`, `targets/compose/test`, `targets/web/*/test`; тестов вне glob нет.
- `vite-plugin`: поиск `@plasma-media/kiln` через `createRequire(config)` с внятной ошибкой; `repoRoot = realpath(kilnPkg)/..` совпадает с `checkout` в `cli/src/index.ts:221` (`../../` от `cli/src`); список наблюдаемых — как на `main` (manifest + `compilerInputs`). Исходники компилятора по-прежнему не наблюдаются — наследие `main`.
- Импорты: регулярки `SPEC_RE` (многострочные `import {…} from`), `DYNAMIC_RE`, `META_RESOLVE_RE` корректны; `core`/цели не импортируют друг друга и `cli` по имени пакета.

## Вердикт

**Сливать после исправления находки 1** (P1: ложный up-to-date у дифференциального теста логики). Находки 2–5 — не блокируют, можно в следующую задачу.
