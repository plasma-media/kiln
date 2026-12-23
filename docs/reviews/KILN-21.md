# KILN-21 — `usePlatform`, `useTvMode`, `useWindowClass`

> **Цель:** отчёт исполнителя по задаче KILN-21.
> **Статус:** сдан на приёмку
> **Обновлено:** 2026-12-23
> **Связанные:** [решения](../decisions.md), [платформа и режимы](../dev/platform.md), [цели](../dev/targets.md)

## 1. Что сделано

| Пункт | Статус | Где | Чем подтверждено |
| --- | --- | --- | --- |
| §1. Имена платформ объявляют цели, `PlatformRegistry`, опечатка — ошибка типа | сделано | `core/api/index.d.ts:199`, `targets/compose/platforms.d.ts`, `targets/web/platforms.d.ts` | `cli/test/platform.test.ts:29`, `conformance/boundaries.test.ts` |
| §1. `KilnTarget.platforms`, первая по умолчанию | сделано | `core/target/index.ts:35`, `targets/compose/index.ts:37`, `targets/web/index.ts:20` | `core/test/target/` |
| §1. `--platform`, неизвестная платформа, `kiln check` по всем платформам без повторов | сделано | `cli/src/index.ts:216`, `:233`, `cli/bin/kiln.mjs:9` | `cli/test/platform.test.ts:38` |
| §1. Vite и Gradle передают платформу, кэш сборки её учитывает | сделано | `targets/web/vite-plugin/src/index.ts`, `KilnTask.kt` (`@Input platform`) | Vite — `conformance/targets/platform.test.ts:50`; Gradle — тесты плагина и сборки проектов, смена значения отдельным тестом не проверена |
| §1. Новые возможности объявлены обеими целями | сделано | `core/target/capabilities.ts` | `core/test/target/usage.test.ts` |
| §2. Свёртка до проверки и печати, IR без `usePlatform` не меняется | сделано | `core/target/platform.ts` | `conformance/targets/platform.test.ts`, `conformance/platform.mjs`, `CompiledPlatformTest` |
| §2. Проверка возможностей видит только живые ветки | сделано | `core/target/usage.ts` | `conformance/targets/platform.test.ts:86` |
| §2. Веб: мёртвые ветки убирает сборщик | сделано | `targets/web/emit/ui.ts` | собранный Vite-бандл на `web`, `tizen`, `webos` |
| §3. Compose: ТВ и класс окна | сделано | `KilnPlatform.kt`, `targets/compose/emit/ui.ts:112-140`, `:1511` | `CompiledWindowModesTest`: телефон, планшет, ТВ, leanback, 599.5/839.5 |
| §3. Веб: ТВ и класс окна через `matchMedia` | сделано | `targets/web/emit/ui.ts:607-625` | `conformance/platform.mjs`: 599, 600, 839, 840 |
| §3. `setTvMode` на всё приложение, не сохраняется | сделано | `KilnPlatform.kt`, `targets/web/emit/ui.ts:608` | оба набора выше; записано в `docs/dev/platform.md` |
| §4. Тесты от TSX, негативные случаи, мутации | сделано | разделы 2 и 3 | — |
| Документы | сделано | `docs/dev/platform.md`, `docs/dev/targets.md`, `docs/README.md` | — |

Формат IR, видимый целям, не менялся. `core/logic/js-catalog.ts`, `targets/*/emit/logic.ts`, `runtime/logic` не менялись.

Изменённые существующие тесты (только добавления): в трёх поддельных целях `core/test/target/target.test.ts` и в `conformance/targets/outline.ts` появилось поле `platforms`; в `usage.test.ts` добавлен экран с новыми хуками; обновлён golden `cli/test/golden/ui/ui-primitives.mjs` (+27 строк — четыре новые функции веб-рантайма).

## 2. Мутации

| Мутация | Кто ловит |
| --- | --- |
| `Show` не сворачивается | тесты Node и Vite-бандла. Robolectric и Chromium её не ловят: поведение то же |
| порог `> 600` в Kotlin | `CompiledWindowModesTest` |
| порог 601 в вебе | `conformance/platform.mjs` |
| проверка возможностей до свёртки | `conformance/targets/platform.test.ts` |
| свёртка по правому операнду `&&`/`\|\|` | тесты Node |
| мёртвые `case` остаются | тест Vite-бандла |
| Compose без `KilnScope` | `CompiledWindowModesTest` |
| нет `;` перед выражением в скобках | `conformance/platform.mjs` |

## 3. Проверки

Полный прогон после коммита `KILN-21/8`, все строки `exit=0`:

```sh
K=<worktree> bash <репозиторий>/.orchestration/checks.sh
```

| Шаг | exit, время |
| --- | --- |
| install, typecheck | 0, 0 с; 0, 0 с |
| nodetest | 0, 36 с |
| rt-logic, rt-compose, gplugin | 0, 35 с; 0, 105 с; 0, 6 с |
| h-golden, h-variants, h-focus | 0, 8 с; 0, 38 с; 0, 2 с |
| h-contracts, h-ui, h-scenario | 0, 4 с; 0, 39 с; 0, 5 с |
| webapp, androidapp, kilnhome, plasma-flexbox | 0, 1 с; 0, 39 с; 0, 16 с; 0, 24 с |
| testdiff, why-ts, why-lcss, spec, privacy | 0, 23 с; остальные 0 с |

`conformance/platform.mjs` (входит в `h-ui`): 162 проверки на `web`, `tizen`, `webos`.

Снимок вывода против `/tmp/k16/base19b.json`:

```sh
node <репозиторий>/.orchestration/snapshot.mjs . /tmp/kiln21/snap.json
```

446 записей, ошибок сборки 0, ключи те же, различий 6: только `dom/ui-primitives.tsx` цели `dom` (`fixtures/basic` в трёх конфигурациях, `kiln-home`, `kiln-plasma`, `kiln-flex`). Причина — новые `usePlatform`, `useTvMode`, `useWindowClass`, `setTvMode` в общем веб-рантайме.

## 4. Найдено при прогоне

- TypeScript, разрешая `./platforms`, читал `package.json` целей, и они попадали во `inputs` манифеста абсолютным по сути путём — сборка перестала быть воспроизводимой между каталогами. Исправлено: это `compilerInputs` (`cli/src/index.ts:26`).
- `fixtures/android-app` не задаёт `org.gradle.jvmargs`; с кучей 512 MiB `:ui:compileDebugKotlin` на пределе. В первом полном прогоне и в отдельном повторе демон остановился из-за сборки мусора; без `KilnPlatform.kt` сборка прошла один раз, с ним затем — два из двух. Связь с задачей не доказана и не исключена. Настройку фикстуры не менял.
- Провалы `h-focus` (снимок экрана Chromium) и `plasma-flexbox` (внутренний сбой lint) первого прогона при отдельном повторе не воспроизвелись.
- Не из этой задачи: логический модуль `.ts` принимает другие хуки (`useGoBack` и подобные) без `KLOG0023` и даёт нерабочий код. Для четырёх новых вызовов диагностика есть.

## 5. Ограничения

- Не сворачивается: значение через мемо, `let`, свойство компонента; `flag() && p === "web"` (сворачивается только по левой части).
- Мёртвые импорты, строки и CSS-классы не удаляются; проверки `KCSS` видят обе ветки.
- `{a && <X/>}` по-прежнему не поддержан.
- Дробная ширина проверена только в Robolectric.
- Поддержка `MediaQueryList.addEventListener` старыми Tizen/webOS не проверена.
- ТВ, эмулятор и физические устройства не использовались.
