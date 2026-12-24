# KILN-08a-R1 — ревью эмиттеров UI

> **Объект:** слияние `c7ba1f8` (`git diff c7ba1f8^1 c7ba1f8`), задание `.orchestration/queue/KILN-08a.md`, отчёт `docs/reviews/KILN-08a.md`, `docs/dev/ui.md`.
> **Доказывающие пробы:** `packages/cli/test/review-kiln-08a-r1.ts` (коммит `2b7ef60`).

## 1. Вердикт

**Merge после правок** — 6 подтверждённых P1-дефектов: расхождения реактивности Compose/DOM (`createEffect` подавляет повтор при равном результате, порядок и условный `onCleanup`), ошибочный поиск многострочных диапазонов в Kotlin sidecar и `KilnDiagnostics` (без юнит-тестов), нарушение решения 2026-12-22 по `merge` для nullable-полей, пропуск статического `K201` для `<For>` без selector и отсутствие рантайм-тестов дублей ключей на обеих целях.

## 2. Критерии приёмки

| Пункт контракта | Статус | Свидетельство (`file:line`) |
| --- | --- | --- |
| 1. Пакет типов примитивов (`@plasma-media/kiln-primitives`) | частично | `packages/primitives/index.d.ts:1-67`, `prelude.d.ts:1-10`; типы разрешают формы, отвергаемые или игнорируемые эмиттером (F7) |
| 2. Компоненты, props, children, `omit`/`merge`, импорты | частично | `packages/frontend/src/ui.ts:242-270`, `packages/cli/src/ui-compose.ts:80-95`; `merge` на nullable расходится с DOM и решением 2026-12-22 (F5), вызов компонента того же файла как функции обходит `K128` (F8) |
| 3. Реактивность по §6 (`createSignal`, `createMemo`, `untrack`, `flush`, `createEffect`, `onCleanup`) | частично | `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnUiReactive.kt:44-164`; `Trace.tsx` совпадает побайтно, но `EffectRead.equals` ломает повтор `createEffect` (F1), `onCleanup` расходится по порядку/контекстам и падает в `if` (F2), `flush()` расходится и на одиночной записи (F3) |
| 4. Ветвления (`Show`, `Show keyed`, `Switch`/`Match`) | выполнено | `packages/cli/src/ui-compose.ts:108-134`, `packages/cli/src/ui-dom.ts:147-164` (`Switch`/`Match` и non-keyed `Show` покрыты golden, но не рантайм-трассой) |
| 5. Малые списки (`For keyed`, `keyed={false}`, `K201`, fallback) | частично | `packages/frontend/src/ui.ts:198-211`, `KilnUiReactive.kt:187-204`, `ui-dom.ts:147-164`; `<For each={[1,1]}>` без selector не даёт `K201`, рантайм-дубли не проверены тестами ни на одной цели (F6) |
| 6. CSS Modules, ввод и фокус | частично | `KilnUi.kt:80-197`, `KilnUiStyle.kt:1-181`, `fixtures/web-app/src/ui.tsx:1-29`; постер 299×168 и журнал фокуса двух кнопок совпадают, но `onFocus`/`onBlur`/`ref.focus()` имеют пробелы на `Input` и нефокусируемых примитивах (F7) |
| 7. Логика `.ts` и отмена async по владельцу | выполнено | `KilnUiReactive.kt:166-184`, `ui-dom.ts:105-128`, `UiTraceTest.kt:91-103`, `ui.mjs:59-65` |
| 8. Карты исходников (Kotlin sidecar + Gradle, Source Map v3 + Vite) | частично | `packages/logic/src/emit-kotlin.ts:221-263`, `source-map.ts:85-98`, `KilnDiagnostics.kt:10-44`, `ui-dom.ts:52-79`, `vite-plugin/src/index.ts:81-86`; матрица однострочных выражений работает, но многострочные вложенные диапазоны в Kotlin и `KilnDiagnostics` маппятся неверно (F4), production-бандл Vite дублирует `screens/screens/` (F9) |
| 9. Диагностика `K1xx–K4xx` в `spec/diagnostics.json`, UTF-16 | выполнено (с оговорками F6, F8) | `spec/diagnostics.json:4-58`, `packages/cli/test/ui.test.ts:62-79`, `tools/check-spec.py` (60 диагностик) |
| 10. Интеграция Gradle/Vite и smoke APK на `tv36x64` | выполнено | `fixtures/android-app`, `fixtures/web-app`, `packages/cli/test/golden/ui/*`; `assembleDebug`, `vite build` и smoke на `emulator-5580` подтверждены |

## 3. Находки

### F1 — `createEffect(compute, apply)` в Compose подавляет повторное выполнение при равном результате `compute`

- **Важность / вердикт:** `P1` | `ПОДТВЕРЖДЕНО`
- **Место:** `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnUiReactive.kt:129-132, 146-159`
- **Сценарий → результат:** Эффект `createEffect(() => { dep(); return 42; }, v => { log("apply", v); return () => log("cleanup", v); })` (или самый частый паттерн без возвращаемого значения `createEffect(() => { dep(); }, () => { ... })`, возвращающий `undefined`/`Unit`). При изменении `dep`:
  - **DOM (Solid 2.0.6):** повторно вызывает cleanup и `apply` (`[["apply", 42], ["cleanup", 42], ["apply", 42], ["cleanup", 42]]`).
  - **Compose:** `EffectRead.equals` сравнивает `equal(value, other.value)` (`42 == 42` / `Unit == Unit` → `true`), поэтому `snapshotFlow` дедуплицирует и отбрасывает новое значение. Ни cleanup, ни `apply` больше не вызываются; зарегистрированные в `compute` колбэки `onCleanup` тихо теряются.
- **Свидетельство:** Проба `F1` в `packages/cli/test/review-kiln-08a-r1.ts:29-46` (`node --test packages/cli/test/review-kiln-08a-r1.ts`, exit 0) и код `EffectRead.equals` в `KilnUiReactive.kt:129-132`.
- **Что исправить:** Убрать дедупликацию по значению в `EffectRead` (использовать ссылочную уникальность экземпляра `EffectRead` или счётчик поколений), чтобы каждый пересчёт `compute` при изменении зависимостей запускал cleanup и `apply`, как в Solid 2.0; добавить дифференциальный тест с `createEffect(() => { dep(); }, ...)` на обеих целях.

### F2 — Расхождение `onCleanup`: порядок FIFO вместо LIFO, краш условного `onCleanup` в Compose и `onCleanup` внутри `apply`

- **Важность / вердикт:** `P1` | `ПОДТВЕРЖДЕНО`
- **Место:** `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnUiReactive.kt:94-100, 134-140, 152-158`; `packages/cli/src/ui-compose.ts:49-57`
- **Сценарий → результат:**
  1. **Два `onCleanup` в одном компоненте:** `onCleanup(() => log("first")); onCleanup(() => log("second"));`. При уходе владельца Solid 2.0.6 вызывает их в порядке LIFO (`["second", "first"]`), а `KilnUiOwner.dispose()` (`KilnUiReactive.kt:99`: `callbacks.forEach { it() }`) — в FIFO (`["first", "second"]`).
  2. **Условный `onCleanup` в теле компонента:** `if (props.active) { onCleanup(() => {}); }`. В DOM работает штатно. В Compose `setup()` (`ui-compose.ts:50`) поднимает в `owner.cleanup(...)` только верхнеуровневые операторы; вложенный вызов эмитится как `kilnUi_onCleanup(...)`, который в рантайме бросает `IllegalStateException("onCleanup requires a UI owner")`.
  3. **`onCleanup` внутри `apply` эффекта:** в Solid 2.0.6 `apply` выполняется вне владельца — `onCleanup` внутри `apply` не регистрируется (выполняется только возвращённая функция cleanup). В Compose `KilnUiReactive.kt:153` привязывает `effectCleanup.set(registered)` на время `apply`, поэтому `onCleanup` внутри `apply` срабатывает в Compose и молчит в DOM.
- **Свидетельство:** Проба `F2` в `packages/cli/test/review-kiln-08a-r1.ts:48-84` и выжившая мутация `M-C2`.
- **Что исправить:** В `KilnUiOwner.dispose()` и `EffectLifetime.dispose()` выполнять колбэки в обратном порядке (LIFO); передавать активный владелец композиции (или запретить условный `onCleanup` диагностикой диалекта, если он вне профиля) вместо неперехватываемого падения в рантайме; убрать `effectCleanup.set` вокруг `latestApply.value(...)` (или запретить `onCleanup` в `apply` статически).

### F4 — Ошибочный поиск многострочных вложенных диапазонов в Kotlin sidecar (`lookupKotlinLocation` и `KilnDiagnostics`) + нулевое покрытие `KilnDiagnostics`

- **Важность / вердикт:** `P1` | `ПОДТВЕРЖДЕНО`
- **Место:** `packages/gradle-plugin/src/main/kotlin/app/kiln/gradle/KilnDiagnostics.kt:30-38`; `packages/logic/src/source-map.ts:90-97`; `packages/gradle-plugin/src/test/kotlin/app/kiln/gradle/KilnPluginTest.kt`
- **Сценарий → результат:** При ошибке Kotlin в выражении внутри многострочной лямбды, если `kotlinColumn` внутреннего выражения меньше начальной колонки внешней лямбды — например, `pending(signal)` в `fixtures/basic/src/screens/Trace.tsx:46` (`Screen_Trace.kt:123:28`, внутри `onClick` с началом на `120:50`):
  - Оба алгоритма выбирают максимум только по `kotlinColumn` (`50 > 28`), игнорируя `kotlinLine` и длину диапазона.
  - В результате ошибка в `pending(signal)` (строка 46) переводится на начало стрелочной функции `onClick` (строка 43).
  - Кроме того, `KilnDiagnostics` не имеет ни одного автотеста в `packages/gradle-plugin` (подтверждено выжившей мутацией `M-C6`).
- **Свидетельство:** Проба `F4` в `packages/cli/test/review-kiln-08a-r1.ts:104-118` на реальной фикстуре `Trace.tsx` (`mapped.line === 43` вместо `46`); мутация `M-C6` (отключение `KilnDiagnostics.translate`, `./gradlew -p packages/gradle-plugin test --no-daemon` → exit 0).
- **Что исправить:** В `lookupKotlinLocation` и `KilnDiagnostics.translate` выбирать самый узкий содержащий диапазон (лексикографический максимум `(kotlinLine, kotlinColumn)`, при равенстве — минимум `(kotlinEndLine, kotlinEndColumn)`). Добавить юнит-тесты `KilnDiagnostics` (включая многострочные лямбды, несопоставленную обвязку и инъекцию ошибки `compileDebugKotlin`) в `packages/gradle-plugin`.

### F5 — `merge` с умолчаниями на nullable-пропах нарушает решение 2026-12-22 и тихо расходится между целями

- **Важность / вердикт:** `P1` | `ПОДТВЕРЖДЕНО`
- **Место:** `packages/frontend/src/ui.ts:255-268`; `docs/decisions.md:17`; `docs/dev/ui.md:49-50`
- **Сценарий → результат:** Компонент с `props: { label?: string | null }` вызывает `const m = merge({ label: "fallback" }, props)` и получает `{ label: null }`.
  - **DOM (Solid 2.0):** `m.label === null` (`merge` подставляет умолчание только для `undefined`).
  - **Compose:** `ui.ts:264-266` понижает `merge` в `{ kind: "nullish", ... }` → `(__kiln_prop_label() ?: "fallback")`, возвращая `"fallback"`.
  - Компилятор не выдаёт никакой диагностики, нарушая решение владельца от 2026-12-22 («Умолчания при деструктуризации и `null`», `KLOG0019`).
- **Свидетельство:** Проба `F5` в `packages/cli/test/review-kiln-08a-r1.ts:120-132` (0 диагностик, эмитится `__kiln_prop_label() ?: "fallback"`).
- **Предлагаемое согласованное правило:** Распространить правило решения 2026-12-22 на `merge`:
  1. Если тип поля в `props` допускает `null` (`string | null`, `T | null | undefined`), передача умолчания для этого ключа в `merge({ k: def }, props)` — **ошибка компиляции** (с кодом `KLOG0019` или UI-диагностикой и подсказкой `?? def`).
  2. Для опциональных полей без `null` (`label?: string`) `merge` разрешён: в Kotlin `null` однозначно кодирует отсутствующий аргумент (`undefined`), и поведение `?:` в Compose полностью совпадает с `merge` в Solid 2.0 без расхождений.
- **Что исправить:** Проверять в `projectProps` (`packages/frontend/src/ui.ts:256-267`), допускает ли исходный тип пропа `null`, и отклонять `merge`-умолчание диагностикой; добавить негативный тест и обновить `docs/dev/ui.md`.

### F6 — Пропущен статический `K201` для `<For>` без selector и отсутствуют рантайм-тесты дублей ключей на обеих целях

- **Важность / вердикт:** `P1` | `ПОДТВЕРЖДЕНО`
- **Место:** `packages/frontend/src/ui.ts:198-211`; `packages/runtime-compose/src/test/kotlin/app/kiln/runtime/UiTraceTest.kt`; `packages/test-harness/ui.mjs`
- **Сценарий → результат:**
  1. `<For each={[1, 1]}>{item => <Text>{item}</Text>}</For>` и `<For each={[1, 1]} keyed={true}>` не вызывают `checkStaticKeys` (`ui.ts:200` требует `keyed.expression.kind === "arrowFn"`) и компилируются без `K201`.
  2. Отключение рантайм-проверки дублей ключей в `kilnUiFor` (`M-C1`) и в DOM-обёртке `For` (`M-D1`) не ломает ни `UiTraceTest`, ни `packages/test-harness ui`. При этом в таблице приёмки `docs/reviews/KILN-08a.md` п. 5 указано «дубль данных показывает fallback».
- **Свидетельство:** Проба `F6` в `packages/cli/test/review-kiln-08a-r1.ts:134-144`; выжившие мутации `M-C1` (Compose, exit 0) и `M-D1` (DOM, exit 0).
- **Что исправить:** Запускать `checkStaticKeys` для статического массива в `<For>` также при отсутствующем `keyed` и `keyed={true}` (проверка равенства элементов). Добавить рантайм-тест динамического дубля ключей (проверка fallback и диагностики рантайма) в `UiTraceTest.kt` и `packages/test-harness/ui.mjs`.

### F3 — Расхождение `flush()` шире заявленного «совмещённая запись эффект+ветка»; оценка устранимости

- **Важность / вердикт:** `P2` | `ПОДТВЕРЖДЕНО`
- **Место:** `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnUiReactive.kt:44-57, 146-164`; `docs/reviews/KILN-08a.md:19-24`; `docs/dev/ui.md:45-48`
- **Сценарий → результат:** Даже при записи в **один** сигнал с последующим кодом после `flush()` (`setEffect(1); flush(); log("afterFlush", 1)`):
  - **DOM (Solid 2.0.6):** `flush()` синхронно вызывает `cleanup(0)` и `apply(1)` до `log("afterFlush", 1)`.
  - **Compose:** `kilnUi_flush()` лишь коммитит `Snapshot.withMutableSnapshot`; `log("afterFlush", 1)` выполняется до `cleanup(0)` и `apply(1)`, так как `LaunchedEffect`/`snapshotFlow` отрабатывает асинхронно после возврата из обработчика. В `Trace.tsx` это скрыто, потому что кнопки `effect` и `branch` ничего не логируют после `flush()`.
- **Оценка устранимости заявленного расхождения:**
  - Полностью устранить синхронный запуск **веток** (`Show`/`For` mount и `DisposableEffect` cleanup) внутри `flush()` в Compose **невозможно**: Compose `Recomposer` не позволяет синхронно рекомпозировать дерево изнутри обработчика клика.
  - Однако расхождение **взаимного порядка** между `createEffect` и ветками при совмещённой записи (когда `snapshotFlow` пробуждается сразу при коммите снапшота и обгоняет или конкурирует с рекомпозицией веток) **устранимо**: вместо независимого `snapshotFlow` запускать проверку/применение `createEffect` в фазе коммита композиции (например, вычисление через `derivedStateOf`/композицию + отложенное применение в `SideEffect`/координаторе после commit, чтобы очистка веток и эффектов шла в детерминированном порядке Solid: сначала ветки, затем эффекты). Документация должна честно указывать, что `flush()` в Compose синхронно публикует только значения сигналов и memo, а не эффекты.
- **Свидетельство:** Проба `F3` в `packages/cli/test/review-kiln-08a-r1.ts:86-102`.
- **Что исправить:** Уточнить `docs/dev/ui.md` (расхождение касается любого кода после `flush()`, не только совмещённой записи) и при желании выровнять фазовый порядок `branch` → `effect` через commit-координатор.

### F7 — Расхождение пакета типов `@plasma-media/kiln-primitives` с возможностями эмиттеров и рантайма Compose

- **Важность / вердикт:** `P2` | `ПОДТВЕРЖДЕНО`
- **Место:** `packages/primitives/index.d.ts:3, 5-12, 52`; `packages/frontend/src/ui.ts:17-22, 110-125, 189-192`; `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnUi.kt:59-61, 144-150`; `packages/cli/src/ui-compose.ts:141`
- **Сценарий → результат:**
  1. `Class` в `index.d.ts:3` разрешает `false | null | undefined` (`class={[styles.root, false]}` проходит `tsrs`), но `ui.ts:110-125` отклоняет его с `K127`.
  2. `Common` и `Show`/`Switch`/`Match`/`For` разрешают явный атрибут `children={...}`, но `ui.ts:189-192` отклоняет его с `K127`.
  3. `For.each` в `index.d.ts:52` разрешает `false`, но `ui-compose.ts:141` эмитит `if (__kiln_value_N.isNullOrEmpty())` на `Boolean`, что не компилируется в Kotlin.
  4. `Common` разрешает `onFocus`/`onBlur` на `Box`, `Text`, `Image`, `Scroll`, `Overlay`, `FocusGroup`, но `KilnUi.kt:144` вешает `onFocusChanged` только при `tag == "Button" || tag == "Input" || ref != null` (иначе колбэки тихо игнорируются). Для `Input` `BasicTextField` рендерится дочерним узлом, поэтому `it.isFocused` на родительском `LayoutNode` (`KilnUi.kt:146`) остаётся `false` (нужно `it.hasFocus`).
  5. `KilnElementRef.focus()` (`KilnUi.kt:60`) вызывает `requester.requestFocus()` без `runCatching` (нарушение `executor.md §7`); на нефокусируемом примитиве с `ref` это бросает `IllegalStateException`.
- **Свидетельство:** Проба `F7` в `packages/cli/test/review-kiln-08a-r1.ts:146-170` и инспекция `KilnUi.kt:59-61, 144-150`.
- **Что исправить:** Сузить типы `Class` и `For.each` (или поддержать `false`/`null`/`undefined` в эмиттере), убрать или поддержать `onFocus`/`onBlur`/`ref` согласованно между `index.d.ts` и `KilnUi.kt` (использовать `hasFocus` для `Input` и `runCatching` в `KilnElementRef.focus()`).

### F8 — Вызов компонента из того же `.tsx`-файла как обычной функции обходит `K128` и генерирует невалидный Kotlin

- **Важность / вердикт:** `P2` | `ПОДТВЕРЖДЕНО`
- **Место:** `packages/frontend/src/ui.ts:292-298`
- **Сценарий → результат:** Если внутри `Home.tsx` объявить `function Sub(props: { label: string }) { return <Box title={props.label} />; }` и вызвать `Sub({ label: "x" })` как обычную функцию в `Home()`, условие `target.fileName !== absoluteFile` (`ui.ts:294`) пропускает проверку. Диагностика `K128` не выдаётся, а Compose-эмиттер печатает вызов `Sub(...)` при том, что в файле объявлена только `internal fun Ui_Sub(...)`.
- **Свидетельство:** Проба `F8` в `packages/cli/test/review-kiln-08a-r1.ts:172-186`.
- **Что исправить:** Проверять вызовы любых локальных объявлений из `declarations` (не только чужих `.tsx`-файлов) и выдавать `K128`.

### F9 — Карта production-бандла Vite дублирует сегмент пути `screens/screens/`

- **Важность / вердикт:** `P3` | `ПОДТВЕРЖДЕНО`
- **Место:** `packages/cli/src/ui-dom.ts:43`
- **Сценарий → результат:** При `pnpm --dir fixtures/web-app build` файл `dom/ui/screens/Home.tsx.map` содержит `sources: ["screens/Home.tsx"]`, и Rollup/Vite разрешает его относительно каталога `dom/ui/screens/`, записывая в итоговую карту бандла `../../build/kiln/dom/dom/ui/screens/screens/Home.tsx`.
- **Свидетельство:** Проба `F9` в `packages/cli/test/review-kiln-08a-r1.ts:188-194`.
- **Что исправить:** Записывать в `dom/ui/.../*.map` путь источника относительно каталога самой карты (или корректный `sourceRoot`) и проверить композицию карты на production-бандле `vite build`.

## 4. Прогоны

Выполнено в окружении: Node `v24.15.0`, pnpm `12.5.1`, JDK `21.0.13.1`, Gradle `9.9.1`, Chromium `145.0.7632.6`.

| Команда | Exit | Время | Ключевой вывод |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 0.1s | Lockfile up to date |
| `pnpm typecheck` | 0 | 0.1s | `tsrs -p tsconfig.json` |
| `pnpm test` | 0 | 4.6s | `tests 77, pass 77, fail 0` |
| `pnpm --dir packages/logic run test:diff` | 0 | 20.7s | `KILN_DIFF_JVM=1`, `tests 6, suites 4, pass 6, fail 0` |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 36.3s | `BUILD SUCCESSFUL` (включая `UiTraceTest`, 18 focus, layout) |
| `./gradlew -p packages/gradle-plugin test --no-daemon` | 0 | 67.3s | `BUILD SUCCESSFUL` |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | 0 | 4.2s | 108 cases |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 0 | 0.9s | 18 focus scenarios + paint + leaving hit-test |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 2.2s | locales, router, history, Back |
| `env PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` | 0 | 1.1s | `UI trace: DOM equals shared fixture` |
| `./gradlew -p fixtures/android-app assembleDebug` | 0 | 22.7s | `BUILD SUCCESSFUL` |
| `pnpm --dir fixtures/web-app build` | 0 | 0.6s | `dist/assets/index-*.js` + `.map` |
| `pnpm -r why typescript` | 0 | <0.1s | пустой вывод |
| `pnpm -r why lightningcss` | 0 | <0.1s | пустой вывод |
| `python3 tools/check-spec.py` | 0 | 0.1s | `96 CSS-свойств, 22 CSS-фикстур, 60 диагностик, 18 сценариев фокуса` |
| Smoke APK на `tv36x64` (`-port 5580`, `-s emulator-5580`, `install`, `am start -W`, `uiautomator dump`, `emu kill`) | 0 | 43s | `Status: ok`, `content-desc="Kiln"` найден, эмулятор остановлен |
| `node --test packages/cli/test/review-kiln-08a-r1.ts` | 0 | 1.1s | 9/9 доказывающих проб подтвердили F1–F9 |
| `python3 tools/check-privacy.py` | 0 | <0.1s | `privacy: 0 hits` |

## 5. Мутации

14 собственных мутаций (7 Compose + 7 DOM), по одной с откатом исходного файла после каждого прогона.

| ID | Цель | Мутация | Проверка | Exit | Время | Итог |
| --- | --- | --- | --- | ---: | ---: | --- |
| M-C1 | compose | `KilnUiReactive.kt`: отключить проверку дублей ключей в `kilnUiFor` (`if (false)`) | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*UiTraceTest'` | 0 | 11.6s | **ВЫЖИЛА** (F6) |
| M-C2 | compose | `KilnUiReactive.kt`: инвертировать порядок `onCleanup` в `KilnUiOwner.dispose` | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*UiTraceTest'` | 0 | 11.6s | **ВЫЖИЛА** (F2) |
| M-C3 | compose | `KilnUiReactive.kt`: убрать `life::dispose` из `DisposableEffect(life)` | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*UiTraceTest'` | 1 | 11.6s | убита |
| M-C4 | compose | `KilnUiReactive.kt`: убрать `active.forEach { it.abort() }` в `kilnUiAsyncHandler` | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*UiTraceTest'` | 0 | 11.6s | **ВЫЖИЛА** (отмена идёт через `rememberCoroutineScope`, но `signal.aborted` не проверен) |
| M-C5 | compose | `KilnUi.kt`: убрать вызов `onBlur?.invoke()` при потере фокуса | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*UiTraceTest'` | 1 | 11.8s | убита |
| M-C6 | compose | `KilnDiagnostics.kt`: всегда возвращать `null` из `translate` (`if (line.isNotEmpty()) return null`) | `./gradlew -p packages/gradle-plugin test --no-daemon` | 0 | 20.6s | **ВЫЖИЛА** (F4) |
| M-C7 | compose | `KilnUiReactive.kt`: отключить запись updater-функции в `kilnUi_createSignal` | `./gradlew -p packages/runtime-compose testDebugUnitTest --no-daemon --tests '*UiTraceTest'` | 1 | 11.9s | убита |
| M-D1 | dom | `ui-dom.ts`: отключить рантайм-проверку дублей ключей в `For` (`if (false)`) | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` | 0 | 1.1s | **ВЫЖИЛА** (F6) |
| M-D2 | dom | `ui-dom.ts`: убрать подписку `element.addEventListener("kiln-activate", activate)` в `Button` | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` | 0 | 1.1s | **ВЫЖИЛА** (активация через контроллер фокуса в `ui.mjs` не вызывается) |
| M-D3 | dom | `ui-dom.ts`: убрать обработчик `onSubmit` (`Enter`) в `Input` | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` | 0 | 1.1s | **ВЫЖИЛА** (`Input` в `ui.mjs` не тестируется) |
| M-D4 | dom | `ui-dom.ts`: убрать отмену `AbortController` при `onCleanup` в `Button` | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` | 1 | 6.1s | убита |
| M-D5 | dom | `ui-dom.ts`: сдвинуть `srcCol` на `+1` в `mappedEdits` | `node --test --test-name-pattern 'UI maps' packages/cli/test/ui.test.ts` | 1 | 0.7s | убита |
| M-D6 | dom | `vite-plugin/src/index.ts`: отключить возврат карты в `load()` (`return;`) | `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` | 0 | 1.2s | **ВЫЖИЛА** (Vite читает `//# sourceMappingURL=` сам с диска) |
| M-D7 | dom | `frontend/src/ui.ts`: убрать диагностику `K127` для неподдерживаемого атрибута | `node --test --test-name-pattern 'diagnoses dialect' packages/cli/test/ui.test.ts` | 1 | 0.3s | убита |

## 6. Визуальная проверка

Новые HTML-макеты не создавались (вне объёма KILN-08a). Геометрия раскрытого постера (`299×168`) совпадает с `chromium.golden.json` в обоих рантаймах; smoke APK на `tv36x64` (`emulator-5580`) запускает `MainActivity` (`Status: ok`) и экспонирует `content-desc="Kiln"` в дереве доступности (`uiautomator dump`).

## 7. Честность отчёта автора (`docs/reviews/KILN-08a.md`)

| Заявление в отчёте автора | Факт при проверке |
| --- | --- |
| «Все команды зелёные, `pnpm -r why typescript`/`lightningcss` пусто, `check-spec` 60 диагностик, `check-privacy` 0» | **Подтверждено.** (В `pnpm test` сейчас 77 тестов против 73 в отчёте — после слияния KILN-07-fix добавились 4 теста.) |
| «APK запущен на `tv36x64`, у экрана доступно имя «Kiln»» | **Подтверждено** повторным прогоном на `emulator-5580` (`uiautomator dump` содержит `content-desc="Kiln"`). |
| «5. Малые списки: … дубль данных показывает fallback» | **Преувеличено:** код fallback есть на обеих целях, но ни один рантайм-тест (ни Robolectric, ни Playwright) его не проверяет (`M-C1` и `M-D1` выжили). |
| «Единственное открытое расхождение `flush` — совмещённая запись эффект+ветка» | **Неточно:** расхождение проявляется и при одиночной записи в сигнал эффекта с последующим кодом после `flush()` (F3), а также найдены неупомянутые расхождения `EffectRead.equals` (F1) и `onCleanup` (F2). |
| «Vite-композиция карт проверена для сгенерированного модуля» | **Частично:** проверен только dev-сервер (`vite.transformRequest`), production-бандл `vite build` не проверялся (в нём дублируется `screens/screens/` — F9), а `KilnDiagnostics` проверялся только ручным init-скриптом без автотеста (`M-C6` выжила). |
| «20 мутаций (10 compose + 10 dom) все упали» | **Подтверждено для выбранных автором точек**, но выбор мутаций обошёл непокрытые участки: 8 из 14 наших мутаций выжили (дубли ключей на обеих целях, порядок `onCleanup`, `KilnDiagnostics`, `kiln-activate`, `Input.onSubmit`). |

## 8. Вопросы и вне объёма

- **Вопросы:** нет (все ключевые гипотезы проверены кодом и пробами).
- **Вне объёма (08b):** `VirtualList`, `<Loading>`/`<Errored>`, подключение `useTranslation`/`navigate`/запросов к UI-эмиттерам, Roborazzi, полное покрытие CSS paint/`@keyframes` в `KilnUiStyle.kt`.

## 9. Что не проверено

- Физические ТВ-устройства не использовались (запрещено правилами).
- Инъекция ошибки `compileDebugKotlin` через временный Gradle init-скрипт не дублировалась, так как дефект `KilnDiagnostics.translate` (F4) и отсутствие тестов (`M-C6`) доказаны напрямую.
