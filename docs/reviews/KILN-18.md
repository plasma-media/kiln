# KILN-18 — развязка ядра и целей (контракт цели)

> **Цель:** ядро перестаёт знать о платформах, `cli` — печатать их код; новая цель добавляется папкой в `targets/` и строкой в реестре.
> **Статус:** действует
> **Обновлено:** 2026-12-23
> **Связанные:** [цели](../dev/targets.md), [сборка](../dev/build.md), [решения](../decisions.md)

## Пункты

1. **Контракт `core/target`** — `947b315`, сделано. `TargetInput`, `KilnTarget`, `SupportStatus`, полный `Record<Capability,…>` (список из `core/api/index.d.ts`), `collectUsage`, `checkTarget` с кодом `KTGT0001` в `spec/diagnostics.json`. Снимок идентичен базовому.
2. **Цели реализуют контракт** — `3ce066c`, сделано. `targets/{compose,web}/index.ts` экспортируют `KilnTarget` (id `compose`/`dom`); `generate()`, логика, routes/translations переехали в `targets/*/emit`. В `cli/src` — аргументы, ядро, реестр, manifest, запись; слов `kotlin`/`androidx`/`solid`/`.tsx` нет.
3. **Запреты Compose уходят из ядра** — `a9e5d80`, сделано. `KCSS0014–0018` + `KILN_FLEX_CONTAINER` в `targets/compose/check.ts` через `check()`; помощники ядра экспортированы, не скопированы. **Поведение меняется намеренно:** `dom` больше не выдаёт эти коды. Снимок: ровно одна разница — `KCSS0015` пропал из `kiln-plasma dom flexbox :log`.
4. **Каталог CSS** — `bac61c7`, сделано. `compose`-поле из `spec/css/catalog.json` в `targets/compose/css-support.json` (113 ключей). `check-spec.py` и тест сверяют ключи в обе стороны. Входы Gradle обновлены в 5 проектах; снимок без новых различий (`compilerInputs` — в манифесте, он не хешируется).
5. **Слова платформ в ядре** — `a3582ae` + фикс `f4f2707`, сделано. `safeIdentifier` в `core/ir` вместо трёх копий; `Kotlin*`-имена в `targets/compose/emit/source-map.ts`; `Target → string`; пути cli в `analyze(config, typeUrls)`; одна проверка `isKilnTypeFile`; комментарии без имён платформ. В `core/**/*.ts` вне тестов слов `kotlin`/`compose`/`androidx`/`gradle` нет (исключение — `lib.dom` в `core/logic/analyzer.ts`, имя стандартной библиотеки типов).
   **Отклонение:** точное сравнение realpath не узнаёт типы `@plasma-media/kiln` в скопированных проектах (TestKit плагина) — тест `gradle-plugin` падал с `KLOG0012`/`K128`. `isKilnTypeFile` = точный список + расположение пакета `node_modules/@plasma-media/kiln/` (единственное общее правило от прежних подстрочных проверок). Чужой `app/src/core/api/x.d.ts` по-прежнему не считается своим.
6. **`kiln check`** — `c8d74fd`, сделано. Ядро один раз, `checkTarget` для целей из поля `targets` конфига (необязательное, по умолчанию все из реестра), ничего не пишет, код возврата как у `build`. Описано в `docs/dev/build.md`.
7. **Цель `outline`** — `a5bb85f`, сделано. `conformance/targets/outline.ts` печатает дерево экрана текстом, поддерживает `Box`/`Text`/`Show`/`For`, остальное объявляет неподдержанным. Файлов `core` не меняет — доказательство контракта.
8. **Границы** — `18c1c7a`, сделано. `boundaries.test.ts`: пути/URL на `cli/` в ядре; строки `.tsx` в `cli`; слова платформ в `core/**/*.ts` вне тестов; зависимости `package.json` по направлению пакетов. Мутация на каждый вид + проверка отсутствия ложных срабатываний.

## Проверки (exit-код)

| Проверка | Exit |
| --- | --- |
| Снимок (446 записей, 0 ошибок сборки) | 0; 1 намеренная разница с базовым (п.3) |
| `pnpm install --frozen-lockfile` | 0 |
| `pnpm typecheck` | 0 |
| `pnpm test` (172 теста) | 0 |
| `conformance run test:diff` | 0 |
| `golden --check`, `variants --check`, `focus`, `contracts`, `ui`, `scenario` | 0 каждая |
| `fixtures/web-app build` | 0 |
| Gradle `test` runtime/ui, runtime/logic, gradle-plugin | 0 каждая |
| `assembleDebug` fixtures/android-app | 0 (с `-Xmx4g`) |
| `assembleRelease` kiln-home, kiln-plasma, kiln-flex | 0 каждая |
| `check-spec.py` | 0 (OK) |
| `check-privacy.py` | 0 |

## Находки и отклонения

- **Край пункта 3:** проект с ошибками парсинга + KCSS-ошибками теперь печатает только ошибки парсинга (ранний возврат до `target.check`); раньше `KCSS0018` выдавался обеим целям внутри `analyze`.
- **Отклонения пунктов 1/5:** `TargetInput` расширен полем `cssChecks` (помощники ядра для CSS-проверок цели) — необходимо для пункта 3; `safeIdentifier`/`countNodes` перенесены в `core/ir` раньше (п.5a) — веб-цель не должна зависеть от кодировки композа.
- **Фикс пункта 5:** гибридная `isKilnTypeFile` (см. выше) — вынужденное отклонение от чистого точного сравнения, чтобы тест плагина продолжал проходить.

## Поправки координатора (после первого worker_done)

1. **`capabilities` — литералы** (`c3867e5`). `targets/compose/index.ts`, `targets/web/index.ts`, `conformance/targets/outline.ts`: обычный литерал со всеми 27 ключами, без `Object.fromEntries`/`as`. **Мутация:** ключ `MUTATION_KEY` в `core/target/capabilities.ts` → `typecheck` упал у всех трёх целей: `error TS2741: Property 'MUTATION_KEY' is missing in type '{ Box: "implemented"; … }' but required in type 'Record<… "MUTATION_KEY" …>'`; вернул как было — `typecheck` чист.
2. **`cssSupport` читает каталог** (`324b5fa`). compose: свойства нет в `targets/compose/css-support.json` → `{ unsupported }`; web: свойства нет в `spec/css/catalog.json` → `{ unsupported }`. Тест `cli/test/css-support.test.ts`: несуществующее свойство → unsupported у обеих целей, `animation` → implemented.
3. **Форматирование каталога** (`5ac3ae7`). `spec/css/catalog.json` и `catalog.schema.json` — прежнее форматирование (indent 2) из версии `main`, удалены только ключи/блоки `compose` и их упоминания в `required`. Дифф с `main`: каталог — 113 строк `compose`, схема — 0 добавлений; `check-spec.py` — OK.
4. **Снимок и `kiln check`** (`5ac3ae7`+тест). Одно отличие снимка от базы — пропало предупреждение `KCSS0015` в дом-логе `bench/ui-proto/kiln-plasma` — **ожидаемо по пункту 3** (код ушёл в проверку цели compose). Тест `cli/test/check.test.ts`: `kiln check` для этого проекта печатает `KCSS0015`; `checkTarget(compose, …)` даёт код, `checkTarget(dom, …)` — нет.

## Среда (не влияет на код)

- `fixtures/android-app assembleDebug`: D8 `OutOfMemoryError` без увеличения кучи; с `-Dorg.gradle.jvmargs="-Xmx4g"` — exit 0. Тот же факт зафиксирован в KILN-17.
- Пробел-проба: правка `targets/compose/check.ts` и `core/target/index.ts` → `compileKilnDebug` пересобрался (UP-TO-DATE → SUCCESS), входы Gradle работают.

## Открытые вопросы

Нет.