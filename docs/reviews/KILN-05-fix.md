# KILN-05-fix — правки ревью KILN-05-R1 и восстановление после смерти процесса

> **Связанные:** [ревью KILN-05-R1](KILN-05-R1.md), [отчёт KILN-05](KILN-05.md), [маршруты](../dev/routes.md), [переводы](../dev/i18n.md), [решения](../decisions.md).

## 1. Находки ревью → изменения → тесты

| # | Важность | Находка (`KILN-05-R1`) | Изменение | Тест |
| --- | --- | --- | --- | --- |
| 1 | **P1** | `replace: true` на записи `history: false` при наличии forward-истории расходился между `KilnRouter` и `createBrowserRouter` | В `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnRouter.kt` модель `State` унифицирована с браузерным History API (`timeline` + `index` без отдельного поля `transient`, `replace` и переход с временной записи заменяют текущий слот с сохранением forward-истории, `back()`/`forward()` пропускают временные записи); в `packages/runtime-web/src/router.ts` `back()` пропускает временные слоты и вызывает `onExit()` при отсутствии истории до текущего слота. | Общий сценарий `Home → Settings → Search → back → navigate("/player", replace = true) → back → forward (Search) → back` и обычный `navigate` с заменённого `/player` в `packages/runtime-compose/src/test/kotlin/app/kiln/runtime/ContractsTest.kt` и `packages/test-harness/contracts.mjs`. |
| 2 | **P1** | Порядок вложенных `useBackHandler` не проверялся одновременно активными обработчиками в Robolectric (M5 выжила) | Добавлена одновременная активация внешнего (`depth = 0`) и вложенного (`depth = 1`) обработчиков на одной записи с проверкой порядка доставки Back на обеих целях. | `ContractsTest.kt` (проверка `inner` → `rail`, убивает M5) и `packages/test-harness/contracts.mjs` (проверка `#inner` при активном внешнем `#rail`, убивает M5-web). |
| 3 | **P2** | Невалидные числа в search на вебе (`?page=NaN`, `Infinity`, пустое значение) не проверялись тестами (M4 выжила) | Добавлены unit-тесты веб-роутера на `matchRoute`, `routeHref` и `createBrowserRouter` с невалидными числами (`NaN`, `Infinity`, `-Infinity`, `1e309`, пустое, пробелы), невалидным boolean, дубликатом search и невалидным прямым URL. | `packages/runtime-web/test/router.test.ts` (убивает M4). |
| 4 | **P2** | `KI18N0008` пропускал конкатенацию `+` со строковым литералом в JSX | В `packages/frontend/src/index.ts` `checkLiteral` обрабатывает `ast.SyntaxKind.PlusToken` (рекурсивно проверяя `left` и `right`, позиция указывает на сам литерал) и вложенные выражения шаблонных строк без внешнего литерального текста. | `packages/cli/test/contracts.test.ts` (`KI18N0008 flags string concatenation and template literals in JSX at the literal position`: проверяет строку и колонку литерала для `"Привет " + props.name`, `props.name + " готово"`, `` `Привет ${props.name}` `` и допустимость пробельного разделителя `" "`). |
| 5 | **P2** | Буквальный `+` в сегменте пути на Android не проверялся (M7 выжила) | Добавлена проверка декодирования буквального `+` (`/title/a+b` → `"a+b"`) и паритета `+`, `%`, пробела, кириллицы и `/` в пути и query на обеих целях. | `ContractsTest.matchRouteHandlesPlusEncodingHexAndEmptyPath` (убивает M7) и `packages/runtime-web/test/router.test.ts`. |
| 6 | **P3** | Расхождение `matchRoute` на hex-числах (`?page=0x10`) и пустом `rawPath` (`https://example.com`) | В `packages/runtime-web/src/router.ts` и `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnRouter.kt` добавлена общая проверка десятичного/экспоненциального числа `DECIMAL_NUMBER`, а в `KilnRouter.kt` пустой `uri.rawPath` нормализуется в `"/"`. | `packages/runtime-web/test/router.test.ts` и `ContractsTest.matchRouteHandlesPlusEncodingHexAndEmptyPath`. |

## 2. Восстановление после смерти процесса Android

Реализовано решение владельца от 2026-12-21 (`docs/decisions.md`):

- **Механизм:** в `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnRouter.kt` добавлены `saveState(): Bundle`, `KilnRouter.restore(...)`, `KilnRouter.saver(...)` и `@Composable fun rememberKilnRouter(...)` поверх стандартного `rememberSaveable`.
- **Что сохраняется:** версия формата (`1`), счётчик `sequence` (исключает коллизии ID после восстановления), текущий `index` и список записей `timeline` (ID, маршрут `to`, флаг `history`, `params`, типизированный `search`, а также контекст `scrollAnchor` и `focusKey` для каждой записи).
- **Что не сохраняется:** текст в полях ввода (`PageContext.input`) и открытые слои (`layers` — диалоги, шторки). При повреждённых данных или удалённом маршруте `restore` безопасно откатывается на `initial`.
- **Фокус и прокрутка:** после восстановления экран вызывает `router.restoreFocus(entry, focus) { ... }`, что переводит фокус через штатный `KilnFocus.pending` и `placed(pending)` после монтирования цели.
- **Ограничение размера и замер:** установлены лимиты `MAX_SAVED_ENTRIES = 50` и `MAX_SAVED_BYTES = 32 KiB` (при превышении отбрасываются наиболее старые записи, затем самые дальние forward-записи, текущая запись сохраняется). Замер в `ProcessDeathRestoreTest`:
  - 3 записи с параметрами, search, `scrollAnchor` и `focusKey`: **241 байт (~80,3 байта на запись)**;
  - 80 переходов с контекстом (обрезано до `MAX_SAVED_ENTRIES = 50`): **4 416 байт** (≈ 88,3 байта на запись, существенно ниже лимита 32 KiB).
- **Тесты (Robolectric):** `packages/runtime-compose/src/test/kotlin/app/kiln/runtime/ProcessDeathRestoreTest.kt`:
  - `activityRecreateRestoresHistoryFocusScrollAndDropsInputAndLayers` (`ActivityScenario.recreate()` с `rememberKilnRouter` + `AppNavigation`, проверка сохранения записи, `pending` → `placed()` → `assertIsFocused()`, `ScrollState.value`, пустого `input`, отсутствия восстановленного слоя и Back к восстановленной Главной);
  - `parcelBundleRoundTripSimulatesProcessDeathAndEnforcesSizeLimit` (маршалинг `Bundle` через `Parcel.marshall()`/`unmarshall()`, проверка Back/Forward истории, непересекающихся новых ID, лимитов и отката на битом `Bundle`).
- **Веб:** поведение не менялось (перезагрузка документа открывает чистую запись).

## 3. Прогоны (чистый shell `bash --noprofile --norc`)

| Команда | Exit | Время | Ключевой вывод |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 0.02 с | `Scope: all 10 workspace projects`, `Lockfile is up to date` |
| `pnpm typecheck` | 0 | 0.08 с | `tsrs -p tsconfig.json` |
| `pnpm test` | 0 | 2.61 с | `tests 52, pass 52, fail 0` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 2.13 с | `Chromium: four plural rules, reactive locale, direct URL, replace, player exclusion, browser history, Back, and entry context` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | 0 | 4.22 с | `Verified 108 cases with Chromium 145.0.7632.6` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 0 | 0.91 с | `Leaving hit-test: click passes through leaving overlay to underlying control` |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 21.26 с | `BUILD SUCCESSFUL` (`ContractsTest`, `ProcessDeathRestoreTest`, `FocusScenarioTest`, `LayoutParityTest`, `KilnFocusModifierTest`) |
| `./gradlew -p packages/gradle-plugin test --no-daemon` | 0 | 68.16 с | `BUILD SUCCESSFUL` |
| `./gradlew -p fixtures/android-app assembleDebug --no-daemon` | 0 | 22.45 с | `BUILD SUCCESSFUL` |
| `pnpm --dir fixtures/web-app build` | 0 | 0.47 с | `built in 269ms` |
| `python3 tools/check-spec.py` | 0 | 0.06 с | `spec: OK (96 CSS-свойств, 22 CSS-фикстур, 34 диагностик, 18 сценариев фокуса)` |
| `pnpm -r why typescript` | 0 | 0.02 с | Пустой вывод |
| `pnpm -r why lightningcss` | 0 | 0.02 с | Пустой вывод |
| `python3 tools/check-privacy.py` | 0 | 0.1 с | `privacy: 0 hits` (запущено последним) |

## 4. Мутации

Каждая мутация вносилась по одной и откатывалась через `git checkout -- <файл>`. Проверены обе цели (JS/DOM и Kotlin/Compose).

| # | Цель и команда | Мутация | Exit | Время | Что поймало |
| --- | --- | --- | ---: | ---: | --- |
| M4 | `pnpm test` (`packages/runtime-web/src/router.ts:37`) | Убрать `Number.isFinite(value)` в `validField` | 1 | 2.61 с | Упали 3 теста в `packages/runtime-web/test/router.test.ts` |
| M5 | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.runtime.ContractsTest --no-daemon` (`KilnRouter.kt`) | Заменить `sortedByDescending(Screen::depth)` на `sortedBy(Screen::depth)` | 1 | 16.78 с | `ContractsTest.kt:212` (`ComparisonFailure`) |
| M5-web | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` (`router.ts`) | Заменить `b.depth - a.depth` на `a.depth - b.depth` | 1 | 11.14 с | `TimeoutError` в `contracts.mjs` (внешний обработчик перехватил Back раньше `#inner`) |
| M7 | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.runtime.ContractsTest --no-daemon` (`KilnRouter.kt`) | Убрать `.replace("+", "%2B")` в `decode()` | 1 | 15.61 с | `ContractsTest.kt:263` (`ComparisonFailure`) |
| M-P1-replace | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.runtime.ContractsTest --no-daemon` (`KilnRouter.kt`) | Отбрасывать forward-историю при `replace` (`state.timeline.take(state.index + 1)`) | 1 | 16.15 с | `ContractsTest.kt:234` (`AssertionError`) |
| M-P2-jsx | `pnpm test` (`packages/frontend/src/index.ts`) | Убрать `ast.SyntaxKind.PlusToken` из `checkLiteral` | 1 | 2.63 с | `packages/cli/test/contracts.test.ts` (`KI18N0008 flags string concatenation...`) |
| M-restore | `./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.runtime.ProcessDeathRestoreTest --no-daemon` (`KilnRouter.kt`) | Не восстанавливать `scrollAnchor`/`focusKey` из `Bundle` | 1 | 15.66 с | `ProcessDeathRestoreTest.kt:131,198` (`AssertionError`) |

## 5. Ограничения и что не проверено

- Эмулятор Android и физические ТВ не использовались (запрещено заданием); восстановление после смерти процесса проверено под Robolectric (`ActivityScenario.recreate()` и `Parcel.marshall()`/`unmarshall()`).
- Новые зависимости не добавлялись (`rememberSaveable`/`Saver` входят в уже подключённый `compose-bom`, `Bundle`/`Parcel` — стандартный Android SDK).
- Инструменты среды: Node.js `v24.15.0`, pnpm `12.5.1`, Gradle `9.9.1`, Chromium `145.0.7632.6`.
