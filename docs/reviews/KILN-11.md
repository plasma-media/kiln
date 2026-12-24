# KILN-11 — обновление на Compose 1.13.1

> **Дата:** 2026-12-22
> **Решение:** `docs/decisions.md` (запись от 2026-12-22 об обновлении на Compose 1.13.1 и `compileSdk` 37.1)
> **Коммиты:** `7bffbe6` (обновление версий и правки устареваний), `84af0ee` (обход b/568935367 в `KilnFocusPivot`)

## 1. Версии до и после

| Компонент | До | После | Где обновлено |
| --- | --- | --- | --- |
| `androidx.compose:compose-bom` | `2026.09.00` | `2026.12.00` | `packages/runtime-compose`, `fixtures/android-app`, `bench/ui-proto/kiln-home`, `bench/ui-proto/reference-compose` |
| `androidx.compose.ui:ui-test-junit4` / `ui-test-manifest` | `1.12.1` | `1.13.1` | `packages/runtime-compose/build.gradle.kts` |
| `compileSdk` | `37` | `compileSdk { version = release(37) { minorApiLevel = 1 } }` | Все 4 Android-сборки + `packages/gradle-plugin/src/test/kotlin/app/kiln/gradle/KilnPluginTest.kt` |
| `minSdk` / `targetSdk` | `28` / без изменений | без изменений | — |
| Kotlin, AGP, Gradle, Coil, Navigation 3, `tv-material` | `2.4.21`, `9.5.1`, `9.9.1`, `3.6.3`, `1.2.1`, `1.1.0` | без изменений | — |

### Фактически разрешённые версии (`./gradlew dependencies`)

Проверено через `dependencies` по конфигурациям `debugRuntimeClasspath`, `debugUnitTestRuntimeClasspath` и `releaseRuntimeClasspath`:
- `packages/runtime-compose` (`debugRuntimeClasspath`): 29 координат `androidx.compose.*` — все `1.13.1` (`compose-bom:2026.12.00`).
- `packages/runtime-compose` (`debugUnitTestRuntimeClasspath`): 40 координат — все `1.13.1`, кроме `material3` / `material3-ripple` (`1.5.0` из BOM `2026.12.00`) и самого BOM.
- `fixtures/android-app` (`debugRuntimeClasspath`): 35 координат — все `1.13.1` (и `material3*` `1.5.0`).
- `bench/ui-proto/kiln-home` (`releaseRuntimeClasspath`): 29 координат — все `1.13.1`.
- `bench/ui-proto/reference-compose` (`releaseRuntimeClasspath`): 37 координат — все `1.13.1` (и `material3*` `1.5.0`, `material-icons-core` `1.7.8` транзитивно от `androidx.tv:tv-material:1.1.0`).

Синтаксис `compileSdk { version = release(37) { minorApiLevel = 1 } }` проверен по `gradle-api-9.5.1.jar` (`CommonExtension.compileSdk(CompileSdkSpec.() -> Unit)`), `checkDebugAarMetadata` и `checkReleaseAarMetadata` проходят без ошибок.

## 2. Правки и заметки для KILN-10

### Исправленные предупреждения об устаревании (коммит `7bffbe6`)
1. `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnText.kt:94-169`:
   - `TextMeasurer(...)` без `defaultLocaleList` и `ParagraphIntrinsics(...)` без `defaultLocaleList` устарели в Compose 1.13.1.
   - `LocaleList.current` также помечен `@Deprecated` в `@Composable` (рекомендуется `LocalLocaleList.current`).
   - В `KilnTextEnvironment` добавлено поле `localeList: LocaleList` из `LocalLocaleList.current` и передано в `TextMeasurer(...)` и `ParagraphIntrinsics(..., defaultLocaleList = env.localeList)`.
2. `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnUi.kt:469-498`:
   - `BasicTextField(value: String, onValueChange: (String) -> Unit, ...)` устарел в Compose 1.13.1.
   - Переведено на `BasicTextField(state: TextFieldState, ...)` с `rememberTextFieldState`, синхронизацией внешнего `value` и `snapshotFlow { textFieldState.text.toString() }`, `TextFieldLineLimits.SingleLine`, `onKeyboardAction` и `decorator`.

### Заметки для KILN-10 (не менялось в KILN-11)
- `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnVirtualList.kt:250,255`: предупреждения об устаревании `LazyListPrefetchStrategy(nestedPrefetchItemCount = ...)` и `rememberLazyListState(..., prefetchStrategy = ...)`.
- Проверено по `foundation-android-1.13.1` (`foundation.aar`, `javap`):
  - `LazyListStateKt.rememberLazyListState(cacheWindow: LazyLayoutCacheWindow, ...)` также устарел (`@Deprecated("`CacheWindow` is now specified via lazy list composable arguments as `CacheWindow`.")`).
  - `LazyListStateKt.rememberLazyListState(..., prefetchStrategy: LazyListPrefetchStrategy)` устарел (`@Deprecated("Providing `LazyLayoutCacheWindow` via `LazyColumn` or `LazyRow` composables should be preferred over using `LazyListPrefetchStrategy` here.")`).
  - В `LazyDslKt` у `LazyColumn` и `LazyRow` появились перегрузки с параметром `cacheWindow: LazyLayoutCacheWindow` напрямую.

### Обход b/568935367 в `KilnFocusScroll.kt` (коммит `84af0ee`)
- `KilnFocusPivot.calculateScrollDistance` возвращал ненулевой субпиксельный сдвиг (`|distance| <= 0.5f`), например при дробном `leadingPixels` или `offset`.
- Добавлен тест `packages/runtime-compose/src/test/kotlin/app/kiln/runtime/KilnFocusPivotTest.kt`: до правки оба тестовых метода падали (`exit=1`).
- В `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnFocusScroll.kt:31-34` возвращается `0f` при `abs(distance) <= 0.5f`; после правки тест проходит (`exit=0`).
- Мутации `KilnFocusPivot`: удаление проверки `<= 0.5f`, замена `<=` на `<` (проверяется границами `±0.5f`) и удаление `abs(...)` (проверяется отрицательным сдвигом `-0.51f`) — все 3 мутации ловятся `KilnFocusPivotTest`.

## 3. Скриншоты Roborazzi и паритет с Chromium

Сначала выполнен прогон `RoborazziVisualGoldenTest` на старых эталонах (`docs/evidence/kiln-08b/*.png`) без перезаписи. Пороги (`changeThreshold = 0.02f` и межплатформенный `<= 3%`) не менялись.

| Кейс | До (1.12.1): vs эталон / vs Chromium | После (1.13.1): vs эталон / vs Chromium | Причина / действие |
| --- | --- | --- | --- |
| `compose-home.png` | `0` px (0.00%) / `0.03%` | `0` px (0.00%) / `0.03%` | Идентично, эталон не перезаписывался |
| `compose-catalog.png` | `995` px (0.19%) / `0.93%` | `995` px (0.19%) / `0.93%` | Идентично, эталон не перезаписывался |
| `compose-details.png` | `0` px (0.00%) / `0.23%` | `0` px (0.00%) / `0.23%` | Идентично, эталон не перезаписывался |

Геометрия: `home` (1 box), `catalog` (14 boxes), `details` (3 boxes) и `Kiln08bParityTest` (94 cases, 267 boxes) — все в пределах `±4.0 dp`.

## 4. Размер release APK стенда

| APK | До (Compose 1.12.1) | После (Compose 1.13.1) | Дельта |
| --- | --- | --- | --- |
| `ui-proto-kiln-home-release.apk` | `3 587 101` Б (3.42 MiB) | `3 668 257` Б (3.50 MiB) | `+81 156` Б (`+2.26%`) |
| `ui-proto-reference-compose-release.apk` | `4 995 105` Б (4.76 MiB) | `5 070 751` Б (4.84 MiB) | `+75 646` Б (`+1.51%`) |

## 5. Прогон на эмуляторе `tv34` (`emulator-5582`)

Запуск фикстуры (`bench/ui-proto/fixture/gen.py`, `serve.py --delay 0 --port 8765`), проверка `adb devices` (пусто), запуск `emulator -avd tv34 -port 5582`, установка обоих release APK, сценарий: запуск (`--es baseUrl http://10.0.2.2:8765/`), ожидание `READY`, `5×RIGHT`, `2×DOWN`, `1×LEFT`, проверка `UIPROTO` и logcat, остановка `adb -s emulator-5582 emu kill`.

- **`kiln-home` (`app.plasmatv.proto.kiln`)**:
  - `UIPROTO`: `FOCUS r0i0` → `READY home` → `FOCUS r0i1` → `r0i2` → `r0i3` → `r0i4` → `r0i5` → `r1i0` → `r2i0` (1×LEFT переводит фокус на рельс).
  - Падений (`FATAL EXCEPTION`, `SIGSEGV`, `SIGABRT`) в logcat нет.
- **`reference-compose` (`app.plasmatv.proto.compose`)**:
  - `UIPROTO`: `DEBUG rows=8` → `FOCUS r0i0` → `READY home` → `FOCUS r0i1` → `r0i2` → `r0i3` → `r0i4` → `r0i5` → `r1i0` → `r2i0` (1×LEFT — рельс).
  - Падений в logcat нет; подтверждена совместимость `androidx.tv:tv-material:1.1.0` с Compose `1.13.1`.

## 6. Прогоны проверок

| Команда | Базовая линия (1.12.1) | Финал (1.13.1, коммит `84af0ee`) |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | exit `0`, `2.9s` | exit `0`, `0.4s` |
| `pnpm typecheck` | exit `0`, `1.3s` | exit `0`, `2.8s` |
| `pnpm test` | exit `0`, `5.6s` (91/91) | exit `0`, `5.4s` (91/91) |
| `./gradlew -p packages/runtime-logic test --no-daemon` | exit `0`, `22.5s` | exit `0`, `5.3s` |
| `./gradlew -p packages/runtime-compose test --no-daemon` | exit `0`, `66.9s` | exit `0`, `25.8s` |
| `./gradlew -p packages/gradle-plugin test --no-daemon` | exit `0`, `92.4s` | exit `0`, `4.4s` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | exit `0`, `5.3s` | exit `0`, `5.0s` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | exit `0`, `1.3s` | exit `0`, `1.1s` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | exit `0`, `4.0s` | exit `0`, `5.2s` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` | exit `0`, `1.9s` | exit `0`, `2.0s` |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness scenario` | exit `0`, `2.7s` | exit `0`, `2.5s` |
| `./gradlew -p fixtures/android-app assembleDebug --no-daemon` | exit `0`, `40.5s` | exit `0`, `13.1s` |
| `./gradlew -p bench/ui-proto/kiln-home assembleRelease --no-daemon` | exit `0`, `66.2s` | exit `0`, `8.9s` |
| `./gradlew -p bench/ui-proto/reference-compose assembleRelease --no-daemon` | exit `0`, `62.9s` | exit `0`, `6.0s` |
| `python3 tools/check-spec.py` | exit `0`, `0.1s` | exit `0`, `0.1s` |
| `python3 tools/check-privacy.py` | — | exit `0` (запускается последним после отчёта) |

## 7. Что не проверено
- **Физические ТВ** — не трогались по условиям задачи (аппаратные замеры не выполнялись).
- **Замена `LazyListPrefetchStrategy` → `LazyLayoutCacheWindow`** — по контракту оставлена задаче KILN-10.
- **Живое воспроизведение b/568935367 на устройстве** — поведение `KilnFocusPivot` доказано юнит-тестом `KilnFocusPivotTest`, без нагрузочного воспроизведения очереди `BringIntoViewSpec` на ТВ.

## 8. Доработка `Input` в `KilnUi.kt` (задержка эха `onInput`)
- Исправлен дефект синхронизации `BasicTextField(state: TextFieldState)` в ветке `"Input"` файла `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnUi.kt`: введена очередь ожидаемых эхо-значений (`pendingEchoes`) и `SideEffect` по изменению `externalText`. Задержанное эхо уже отправленного `onInput` больше не перезаписывает более свежий ввод; реальное внешнее изменение (программная очистка до `""`, подстановка или трансформация `uppercase`) заменяет текст без повторного `onInput`; неизменённый `value` после `onInput` сохраняет введённый текст, как в DOM (`packages/cli/src/ui-dom.ts`).
- Добавлен `packages/runtime-compose/src/test/kotlin/app/kiln/runtime/KilnInputTest.kt` (6 тестов: быстрый ввод с задержанным эхом падал на `3cba83a`, программная очистка, трансформация `uppercase`, `onSubmit` до эха, отсутствие `onInput` при программной смене, неизменённый `value` по паритету с DOM).
- Проверки после правки: `./gradlew -p packages/runtime-compose test --no-daemon` (exit `0`, `23.0s`), `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` (`0`, `2.0s`), `contracts` (`0`, `2.3s`), `scenario` (`0`, `2.5s`), `python3 tools/check-privacy.py` (`0`).
