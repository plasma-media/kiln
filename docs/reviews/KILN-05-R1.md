# KILN-05-R1 — независимое ревью переводов и маршрутов

> **Объект ревью:** слияние KILN-05 (`579d39d`, дифф `579d39d^1..579d39d`, 45 файлов).
> **Связанные:** [отчёт автора](KILN-05.md), [переводы](../dev/i18n.md), [маршруты](../dev/routes.md), [архитектура](../architecture.md), [решения](../decisions.md).

## 1. Вердикт

**Merge после правок (2 P1, 3 P2, 1 P3):** базовая реализация переводов, диагностики и роутеров работает и проходит все проверки, но найдено расхождение семантики истории между `KilnRouter` и `createBrowserRouter` при `replace: true` на `history: false`, а три из семи независимых мутаций выжили (включая ключевую проверку приоритета вложенного `useBackHandler` в Robolectric).

## 2. Критерии приёмки

| Пункт контракта / фокуса | Статус | Ссылки (`file:line`) |
| --- | --- | --- |
| 1. Плюрализация CLDR (`ru/en/uk/kk`, дроби, `_zero`, `Intl.PluralRules` / Android ICU, обязательные формы в диагностике) | Выполнено (с пробелом покрытия чисел `11/21/111`) | `packages/frontend/src/translations.ts:105-126`, `packages/cli/src/translations.ts:38-41,66`, `packages/test-harness/contracts.mjs:31-45`, `packages/runtime-compose/src/test/kotlin/app/kiln/runtime/ContractsTest.kt:53-67` |
| 2. Диагностика переводов и маршрутов (`spec/diagnostics.json`, позиции JSON/TSX с кириллицей, emoji, CRLF, литералы в JSX) | Частично (`KI18N0008` пропускает `+` в JSX) | `spec/diagnostics.json:277-456`, `packages/frontend/src/translations.ts:31-85`, `packages/frontend/src/index.ts:183-273`, `packages/frontend/src/routes.ts:45-164` |
| 3. Типобезопасность маршрутов (неизвестный маршрут, параметры/search, экранирование `/`, `%`, пробел, кириллица, числа/булевы, невалидный прямой URL) | Частично (выжившие мутации M4 и M7; мелкие расхождения `matchRoute`) | `packages/frontend/src/routes.ts:124-160`, `packages/runtime-web/src/router.ts:35-100`, `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnRouter.kt:41-82` |
| 4. Одинаковая семантика истории Navigation 3 и веб-адаптера (ID, контекст, `replace`, `history: false`, Back/Forward, прямой вход, закрытие слоёв) | Частично (расхождение при `replace: true` на `history: false` с forward-историей) | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnRouter.kt:124-166`, `packages/runtime-web/src/router.ts:153-240` |
| 5. `useBackHandler` (порядок системный ввод → слой → вложенный экран → история, снятие при уходе, без утечек) | Частично (логика верна, но порядок вложенности не проверяется в Robolectric — M5 выжила) | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnRouter.kt:167-207`, `packages/runtime-web/src/router.ts:165-174,241-257`, `packages/cli/src/routes.ts:26-34` |
| 6. Тесты доказывают поведение (независимые ожидания, мутации на обеих целях) | Частично (ожидания независимы, но 3 из 7 новых мутаций выжили: M4, M5, M7) | `packages/test-harness/contracts.mjs`, `packages/runtime-compose/src/test/kotlin/app/kiln/runtime/ContractsTest.kt`, `packages/cli/test/contracts.test.ts` |
| 7. Детерминизм golden и лицензии (Apache-2.0, нет `typescript` 5.x, `lightningcss`, `i18next`) | Выполнено | `packages/cli/test/golden/contracts/*`, `packages/runtime-compose/build.gradle.kts:24-33` |
| 8. Готовность модели к восстановлению истории и контекста после смерти процесса (решение от 2026-12-21, ещё не реализовано) | Не мешает | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnRouter.kt:30-40,94-117` (см. раздел 8) |

## 3. Находки

| Важность | Вердикт | Место | Сценарий → результат | Свидетельство | Критерий исправления |
| --- | --- | --- | --- | --- | --- |
| **P1** | `ПОДТВЕРЖДЕНО` | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnRouter.kt:145-152`<br>`packages/runtime-web/src/router.ts:229-240` | `Home (0)` → `Settings (1)` → `Search (2)` → `back()` (на `Settings`, в forward лежит `Search`) → `navigate("/player", replace = true)` (где `/player` имеет `history: false`) → `back()` (на `Home`) → `forward()`. На Android `KilnRouter` отбрасывает `Search` (`history == false` не попадает в ветку `if (replace && state.transient == null && history)` на строке 145), и `forward()` возвращает `false`. На вебе `router.ts` вызывает `history.replaceState` в слот 1, сохраняя `entries[2] = Search` и `upper = 2`; `history.forward()` перепрыгивает `/player` и открывает `Search` (и при обычном `navigate` с такого `/player` forward-запись `Search` тоже не сбрасывается). | Воспроизведено скриптом на `createBrowserRouter`: `Before replace-player: /settings` → `At player: /player` → `After back from player: /` → `After forward on Web: /search`. В `KilnRouter.kt:145-152` `keep = prefix.dropLast(1)` = `[Home]`, `State([Home], 0, Player)` — `Search` удалён, `forward()` возвращает `false`. | Привести поведение `navigate(transientRoute, replace = true)` и последующего `forward()` / `navigate()` к единой семантике на обеих платформах и покрыть одинаковым тестом в Chromium и Robolectric. |
| **P1** | `ПОДТВЕРЖДЕНО` | `packages/runtime-compose/src/test/kotlin/app/kiln/runtime/ContractsTest.kt:101-155,206-212` | Мутация M5: в `KilnRouter.kt:176` заменено `.sortedByDescending(Screen::depth)` на `.sortedBy(Screen::depth)` (внешний экран получает Back раньше вложенного). Тесты Robolectric проходят без ошибок, потому что в строках 146–153 (`inner = true`) внешний обработчик выключен (`screenOwnsBack == false`), а в строках 206–212 (`screenOwnsBack = true`) выключен вложенный (`inner == false`) — два уровня никогда не активны одновременно. | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.runtime.ContractsTest --no-daemon` при инвертированном порядке `depth`: `EXIT=0`, `16.136s`, `BUILD SUCCESSFUL`. | В `ContractsTest` держать одновременно активными внешний (`depth = 0`) и вложенный (`depth = 1`) `useBackHandler` и проверять, что первый Back уходит вложенному, а следующий — внешнему; мутация M5 должна падать. |
| **P2** | `ПОДТВЕРЖДЕНО` | `packages/test-harness/contracts.mjs`<br>`packages/runtime-web/src/router.ts:36` | Мутация M4: в `validField` (`router.ts:36`) удалена проверка `Number.isFinite(value)` — URL с `?page=NaN` и `?page=Infinity` начинают приниматься как валидные числа. Все тесты JS/Chromium остаются зелёными, поскольку веб-набор не проверяет отказ `matchRoute`/`createBrowserRouter` на невалидных URL и search-параметрах (в отличие от `ContractsTest.kt:204`). | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts && pnpm test` при удалённом `Number.isFinite(value)`: `EXIT=0`, `4.346s`. | Добавить тесты веб-роутера на невалидный прямой URL, `?page=NaN`, `?page=Infinity`, неверный boolean и дубликат search-параметра; мутация M4 должна падать. |
| **P2** | `ПОДТВЕРЖДЕНО` | `packages/frontend/src/index.ts:221-236` | В JSX-выражении написана конкатенация со строковым литералом: `<Text>{"Привет " + props.name}</Text>`. `checkLiteral` проверяет `||`, `??`, `&&` и тернарный оператор `?:`, но не обрабатывает `PlusToken`, поэтому `KI18N0008` не выдаётся, хотя эквивалентный шаблон `` <Text>{`Привет ${props.name}`}</Text> `` диагностируется. | Проба `analyze()` на фикстуре `contracts` с `return <Text>{"Привет " + props.name}</Text>;` не вернула `KI18N0008` (диагностики выдались только для соседних намеренных ошибок `KROUTE0002` и `KI18N0002`). | Обрабатывать `ast.SyntaxKind.PlusToken` в `checkLiteral` (рекурсивно проверять `left` и `right`) и добавить регрессионный тест в `contracts.test.ts`. |
| **P2** | `ПОДТВЕРЖДЕНО` | `packages/runtime-compose/src/test/kotlin/app/kiln/runtime/ContractsTest.kt:199` | Мутация M7: в `KilnRouter.kt:50` удалена замена `.replace("+", "%2B")` для сегментов пути, из-за чего неэкранированный `+` в пути deep-link (`/title/a+b`) декодируется как пробел. `ContractsTest` проходит, так как в строке 199 передан уже экранированный `%2B`. | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.runtime.ContractsTest --no-daemon` при `URLDecoder.decode(value, "UTF-8")`: `EXIT=0`, `15.334s`. | Добавить в `ContractsTest` проверку `matchRoute`/`openDirect` с буквальным `+` в сегменте пути (`/title/a+b` → `params["id"] == "a+b"`), чтобы мутация M7 падала. |
| **P3** | `ПОДТВЕРЖДЕНО` | `packages/runtime-web/src/router.ts:94`<br>`packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnRouter.kt:54,76` | Два мелких расхождения парсинга URL в `matchRoute`: (1) `?page=0x10` на вебе парсится как `16` (`Number("0x10")`), в Kotlin отклоняется (`"0x10".toDoubleOrNull() == null`); (2) URL корня без завершающего слэша (`https://example.com`) на вебе нормализуется `URL.pathname` в `"/"` и матчится, а в Kotlin `URI.rawPath` равен `""`, что не совпадает с `"/".split('/')` и возвращает `null`. | Проверка в Node: `matchRoute(..., new URL("http://x/title/a?page=0x10"))` → `search: { page: 16 }`, `matchRoute(..., new URL("http://x"))` → `to: "/"`. В `KilnRouter.kt:54,76` используются `uri.rawPath` без нормализации пустого пути в `"/"` и `toDoubleOrNull()`. | В `router.ts` ограничить парсинг чисел десятичным/экспоненциальным форматом (совпадающим с Kotlin `toDoubleOrNull()`), а в `KilnRouter.kt` нормализовать пустой `rawPath` в `"/"`. |

## 4. Прогоны

| Команда | Exit | Время | Ключевой вывод |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 1.914 с | `Scope: all 10 workspace projects`, `Lockfile is up to date` |
| `pnpm typecheck` | 0 | 0.076 с | `tsrs -p tsconfig.json` |
| `pnpm test` | 0 | 2.663 с | `tests 42, pass 42, fail 0` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 1.832 с | `Chromium: four plural rules, reactive locale, direct URL, replace, player exclusion, browser history, Back, and entry context` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | 0 | 4.304 с | `Verified 108 cases with Chromium 145.0.7632.6` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 0 | 1.042 с | `Verified 17 focus scenarios with Chromium 145.0.7632.6` |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 36.445 с | `BUILD SUCCESSFUL in 36s` (`FocusScenarioTest`, `LayoutParityTest`, `ContractsTest`) |
| `python3 tools/check-spec.py` | 0 | 0.060 с | `spec: OK (96 CSS-свойств, 20 CSS-фикстур, 34 диагностик, 17 сценариев фокуса)` |
| `pnpm -r why typescript` | 0 | 0.033 с | Пустой вывод |
| `pnpm -r why lightningcss` | 0 | 0.021 с | Пустой вывод |
| `pnpm -r why i18next` | 0 | 0.029 с | Пустой вывод |
| `python3 tools/check-privacy.py` | 0 | 0.209 с | `privacy: 0 hits` |

Лицензии новых Gradle-зависимостей проверены в локальном кэше Gradle: `ui-test-junit4:1.12.1` и `ui-test-manifest:1.12.1` (POM `<license>`), `navigation3-runtime-android:1.2.1`, `navigation3-ui-android:1.2.1` и `material3-android:1.4.0` (`META-INF/.../LICENSE.txt` внутри `.aar`) — все **Apache License, Version 2.0**.

## 5. Мутации

Все 7 мутаций отличны от 6 мутаций из отчёта автора. Каждая вносилась по одной и откатывалась через `git checkout -- <файл>`.

| # | Цель и команда | Мутация | Exit | Время | Результат |
| --- | --- | --- | ---: | ---: | --- |
| M1 | `pnpm test` (`packages/frontend/src/translations.ts:114`) | Отключить выдачу `KI18N0004` при пропущенной обязательной форме CLDR | 1 | 2.611 с | Убита: `contracts.test.ts:75` (пропал `KI18N0004`) |
| M2 | `contracts` (`packages/runtime-web/src/router.ts:199`) | Отключить фазу `review` в `onPop` (браузерный Back обходит `handleBack`) | 1 | 6.208 с | Убита: `contracts.mjs:56` (`TimeoutError` на `#system`) |
| M3 | `contracts` (`packages/runtime-web/src/router.ts:38`) | Убрать `encodeURIComponent(value)` в `encodeSegment` | 1 | 6.063 с | Убита: `contracts.mjs:51` (`TimeoutError` на переходе `/title/$id`) |
| M4 | `contracts && pnpm test` (`packages/runtime-web/src/router.ts:36`) | Убрать `Number.isFinite(value)` в `validField` | **0** | 4.346 с | **ВЫЖИЛА** (см. находку P2) |
| M5 | `ContractsTest` (`packages/runtime-compose/.../KilnRouter.kt:176`) | Заменить `sortedByDescending(Screen::depth)` на `sortedBy(Screen::depth)` | **0** | 16.136 с | **ВЫЖИЛА** (см. находку P1) |
| M6 | `ContractsTest` (`packages/runtime-compose/.../KilnRouter.kt:125`) | Не закрывать слои (`layers`) в `switch()` | 1 | 15.848 с | Убита: `ContractsTest.kt:203` (`ComparisonFailure`) |
| M7 | `ContractsTest` (`packages/runtime-compose/.../KilnRouter.kt:50`) | Убрать `.replace("+", "%2B")` при декодировании пути | **0** | 15.334 с | **ВЫЖИЛА** (см. находку P2) |

## 6. Визуальная проверка

Не применима: задача KILN-05 не меняет UI-макеты и рендеринг; регрессии существующих эталонов раскладки и фокуса проверены через `golden --check` (108 кейсов) и `focus` (17 сценариев).

## 7. Честность отчёта автора

| Заявление в `docs/reviews/KILN-05.md` | Факт проверки |
| --- | --- |
| `pnpm install`, `typecheck`, `test` (42 теста), `golden --check` (108), `focus` (17), `contracts`, `runtime-compose test`, `check-spec.py` (34/17/96), `why typescript/lightningcss` — exit 0 | Подтверждено всеми прогонами раздела 4. |
| Лицензии Navigation 3 1.2.1, `ui-test-junit4`/`manifest` 1.12.1, Material 3 1.4.0 — Apache-2.0; `i18next` в зависимостях отсутствует | Подтверждено проверкой POM/AAR в кэше Gradle и `pnpm -r why i18next`. |
| «Команды запускались в `fnm exec --using=26.15.0`» | Незначительная опечатка версии Node: в среде установлен `Node.js v24.15.0`. |

## 8. Вопросы, готовность к восстановлению процесса и вне объёма

- **Готовность к восстановлению после смерти процесса Android (решение 2026-12-21, не реализовано в KILN-05):** текущая модель `KilnRouter` (`timeline: List<RouteEntry>`, `index: Int`, `contexts: Map<String, PageContext>` с уже разделёнными `scrollAnchor`/`focusKey` и `input`, плюс `RouteEntry.id` как `contentKey` в `NavDisplay`) **не мешает** добавить персистентность. Потребуются лишь точечные расширения: фабрика/конструктор восстановления `KilnRouter` (принимающий `timeline`, `index`, `sequence` и `contexts` без поля `input`, при этом `transient` и `layers` не восстанавливаются) и нормализация чисел в `Destination.search` (например, `Number` → `Double` или `sealed SearchValue`) для однозначной сериализации в `SavedState`.
- **Вопрос (без дефекта):** в `KilnNavDisplay` (`KilnRouter.kt:211`) `BackHandler(enabled = stack.size == 1) { router.back() }` всегда перехватывает Back на корневом экране и отбрасывает `Boolean`-результат `router.back()` / `onExit()`. Для выхода из Activity хосту нужно явно вызывать `finish()` внутри `onExit`; стоит зафиксировать это в `docs/dev/routes.md`.
- **Вопрос по покрытию:** тесты плюрализации проверяют `1, 2, 5, 1.5, 0`, но не включают `11, 21, 111` (хотя обе цели делегируют CLDR в `Intl.PluralRules` и Android ICU, где `11/111 → many`, `21 → one` для `ru/uk`); также в `contracts.test.ts` нет явных кейсов для `KI18N0009` и `KROUTE0001`.
- **Вне объёма:** KILN-04-fix (CSS, отрисовка, фокус) в соседней ветке; интеграционная проверка аппаратной клавиатуры, реального IME и predictive Back на эмуляторе/ТВ; восстановление после смерти процесса (следующая задача).

## 9. Что не проверено

- Gradle TestKit (`./gradlew -p packages/gradle-plugin test`) и полная сборка APK (`fixtures/android-app assembleDebug`) — не входили в список обязательных проверок задания ревью.
- Физический ТВ и эмулятор Android — запрещены заданием.
