# KILN-87: точечное обновление, шаг 1 — хуки отдают постоянные объекты (Compose)

> **Дата:** 2026-12-29 · **База:** `conformance/granularity.json` (KILN-85) · **Снимок:** `.orchestration/base87.json`

## 1. Что сделано

| № | Пункт приёмки | Статус | Места | Свидетельство |
| --- | --- | --- | --- | --- |
| 1 | `useTranslation`: постоянный объект на пространство имён, позднее чтение локали в `t_…`, статические строки и заранее разобранные подстановки без `mapOf`/`Regex.replace` | выполнено | `targets/compose/emit/translations.ts:1-125`, `targets/compose/runtime/ui/src/main/kotlin/app/kiln/runtime/KilnUiReactive.kt:192-215`, `cli/test/golden/contracts/Translations.kt:1-96` | `cli/test/contracts.test.ts` (3/3), `ContractsTest`, `CompiledGranularityTest` (`identity.translation` 7→1, `identity.virtual-translation` 9→0, `language-lists` 0 лишних пересборок), `Kiln87HooksTest` |
| 2 | `useQuery`, `useInfiniteQuery`: постоянные аксессор, `refetch` и `fetchNextPage`; один объект результата при неизменном состоянии; переключение ключа, `enabled`, параметров, клиента и `queryFn` без нового аксессора | выполнено | `targets/compose/runtime/ui/src/main/kotlin/app/kiln/runtime/KilnQueries.kt:85-231`, `targets/compose/runtime/ui/src/main/kotlin/app/kiln/runtime/KilnUiHooks.kt:55-351` | `KilnQueriesTest`, `CompiledHooksTest`, `Kiln08bParityTest`, `CompiledGranularityTest` (`identity.query` 7→1, `identity.infinite-query` 7→1, `identity.query-refetch` 4→1, `identity-*-results` 6/6 `true`), `Kiln87HooksTest` |
| 3 | `useRouteContext`: постоянный объект; на своей странице привязан к её записи, вне страницы читает текущую поздно | выполнено | `targets/compose/runtime/ui/src/main/kotlin/app/kiln/runtime/KilnUiHooks.kt:452-479`, `targets/compose/runtime/ui/src/main/kotlin/app/kiln/runtime/KilnRouter.kt:272` | `CompiledGranularityTest` (`identity.route-context` 7→1), `Kiln87HooksTest.useRouteContextAndRouteHooksAreConstantOnPageInHistoryOutsidePageAndWithoutRouter`, `useRouteContextWithoutRouterIsConstantAndSafe` |
| 4 | Просмотр всех остальных хуков `core/api/index.d.ts` и их свойств; исправление отклонений | выполнено | `KilnUiHooks.kt:364-450`, `KilnPlatform.kt:29-61`, `KilnRouter.kt:272` | Полная таблица в §2; мутации `M5`–`M10` убиты |
| 5 | `conformance/granularity.json`: обновлены `now` (без роста ни одного числа) и добавлены случаи смены `queryKey` по сигналу, прихода ответа, смены языка при карточках в `For` и `VirtualList`, смены пропа при перечтении корня | выполнено | `conformance/granularity.json`, `conformance/kiln85-project/src/screens/HookAudit.tsx`, `conformance/kiln85-project/src/state/hookAudit.ts`, `conformance/kiln85-project/locale/{ru,en}/extra.json`, `CompiledGranularityTest.kt`, `conformance/granularity.mjs` | 44/44 случаев совпадают в Compose (`CompiledGranularityTest`) и Chromium (`conformance/granularity.mjs`), плюс поведенческая сверка `HookBehaviorAudit` на обеих целях |

Файлы параллельной задачи KILN-88 (`KilnFocusScroll.kt`, `KilnUi.kt`, `KilnVirtualList.kt`), а также генератор тела компонента, классы, псевдоклассы и переходы не изменялись.

## 2. Аудит всех хуков публичного API (`core/api/index.d.ts`)

| Хук | Возвращаемое значение и свойства | Статус | Детали / метрика в `granularity.json` |
| --- | --- | --- | --- |
| `createSignal` | `[Accessor<T>, Setter<T>]` | уже отвечает | `remember { signalOf(signalState(initial)) }` (`KilnUiReactive.kt:241`), оба элемента постоянны; `identity.control` 1 / 1 |
| `createMemo` | `Accessor<T>` | уже отвечает | `remember { memoOf(boundary) { latest.value } }` (`KilnUiReactive.kt:379`), постоянный `KilnMemo`; `derived-*-equal`, `identity.context-memo` 1 / 1 |
| `createEffect` | `void` | уже отвечает | `remember { EffectNode(...) }` обновляется на месте (`KilnUiReactive.kt:556`) |
| `onCleanup` | `void` | уже отвечает | Регистрация по месту в `KilnUiOwner` / `effectCleanup` без дублей (`KilnUiReactive.kt:436`) |
| `useContext` | `T` | уже отвечает | `staticCompositionLocalOf`, снимок провайдера (`KilnContext.kt:35`); `identity.context-literal` 1 / 1, `identity.context-memo` 1 / 1 |
| `useQueryClient` | `QueryClient` | уже отвечает | Экземпляр `LocalKilnQueryClient` или общий клиент процесса (`KilnQueries.kt:53`); `identity.query-client` 1 / 1 |
| `useQuery` | `Accessor<UiQueryResult<T>>` (`status`, `data`, `error`, `isLoading`, `isFetching`, `refetch`) | **исправлен** | Постоянные `accessor` и `refetch`, кэш `KilnUiQueryResult` до смены состояния; `identity.query` 7→1, `identity.query-refetch` 4→1, `identity.result.query/refetch` `false`→`true` |
| `useInfiniteQuery` | `Accessor<UiInfiniteQueryResult<T, P>>` (`status`, `pages`, `pageParams`, `error`, `isLoading`, `isFetching`, `isFetchingNextPage`, `hasNextPage`, `fetchNextPage`, `refetch`) | **исправлен** | Постоянные `accessor`, `refetch`, `fetchNextPage`, кэш `KilnUiInfiniteQueryResult` до смены состояния; `identity.infinite-query` 7→1, `identity.result.infinite/fetch-next` `false`→`true` |
| `useTranslation` | `Translator` (`t`) | **исправлен** | Один постоянный экземпляр `Namespace_<ns>` на пространство имён; локаль читается внутри `t_…` с `kilnUiTrackDep`; `identity.translation` 7→1, `identity.virtual-translation` 9→0 |
| `useRouteContext` | `RouteContextHandle` (`scrollAnchor`, `focusKey`, `save`) | **исправлен** | Один постоянный `KilnUiRouteContext` на вызов хука; на странице привязан к `LocalKilnRouteEntry`, вне страницы поздно читает `router.current`; `identity.route-context` 7→1 |
| `useRouteParams` | `Accessor<Readonly<Record<string, string>>>` | **исправлен** | Постоянный аксессор без ключа `remember` + кэш `LinkedHashMap` на `RouteEntry` (`params() === params()` по ссылке, без аллокаций при повторном чтении) + `kilnUiTrackDep(router)` вне страницы; `identity.route-params` 1 / 1 |
| `useSearch` | `Accessor<Readonly<T>>` | **исправлен** | Постоянный аксессор без ключа `remember` + кэш DTO на `RouteEntry` (`search() === search()` по ссылке, без повторной сборки `LinkedHashMap`/DTO) + `kilnUiTrackDep(router)` вне страницы; `identity.search` 1 / 1 |
| `useNavigate` | `RouteNavigateFn` (`KilnUiNavigator`) | **исправлен** | Убран ключ `router` у `remember` (читает `rememberUpdatedState(LocalKilnRouter.current)` поздно), объект постоянен даже при смене провайдера роутера; `identity.navigate` 1 / 1 |
| `useGoBack` | `() -> Unit` | **исправлен** | Убран ключ `router` у `remember`, функция постоянна даже при смене роутера; `identity.go-back` 1 / 1 |
| `useBackHandler` | `void` | уже отвечает | Возвращает `void`; внутри страницы привязан к неизменному `LocalKilnRouteEntry`, обновление колбэка через `rememberUpdatedState` |
| `useKeyHandler` | `void` | уже отвечает | Возвращает `void`; обновление колбэка через `rememberUpdatedState` (`KilnKeys.kt:200`) |
| `usePlatform` | `Platform` | уже отвечает | Константа этапа компиляции; `identity.platform` 1 / 1 |
| `useTvMode` | `Accessor<boolean>` | **исправлен** | Убран ключ `detected` у `remember` (читает `rememberUpdatedState(detected)` поздно), аксессор постоянен при смене контекста; `identity.tv-mode` 1 / 1 |
| `useWindowClass` | `Accessor<WindowClass>` | **исправлен** | Убраны ключи `viewport`/`windowClass` у `remember` (`viewportState` обновляется на месте), аксессор постоянен при смене `LocalWindowInfo`; `identity.window-class` 1 / 1 |

## 3. Счётчики до и после (`conformance/granularity.json`)

Все 34 остальных существующих сценария не изменились; ни одно число не выросло.

### Изменённые существующие сценарии (Compose)

| Сценарий | Метрика | До (KILN-85) | После (KILN-87) | Цель (`target`) | Примечание |
| --- | --- | ---: | ---: | ---: | --- |
| `identity-inner-results` | `result.query`, `result.refetch`, `result.infinite`, `result.fetch-next` | 4× `false` | 4× `true` | 4× `true` | Цель достигнута (6/6 `true`) |
| `identity-root-results` | `result.query`, `result.refetch`, `result.infinite`, `result.fetch-next` | 4× `false` | 4× `true` | 4× `true` | Цель достигнута (6/6 `true`) |
| `identity-root-append` | `compose.Witness` | 75 | 39 | 21 | Остаток — `object`, `chain`, `custom-object` (шаг 4) |
| `identity-root-append` | `identity.translation`, `query`, `infinite-query`, `route-context` | 7 каждый | 1 каждый | 1 каждый | Цель достигнута |
| `identity-root-append` | `identity.query-refetch` | 4 | 1 | 1 | Цель достигнута |
| `identity-root-append` | `identity.virtual-translation` | 9 | 0 | 0 | Цель достигнута |
| `identity-root-routed` | те же метрики | 75 / 7 / 4 / 9 | 39 / 1 / 1 / 0 | 21 / 1 / 1 / 0 | Полностью повторяет `identity-root-append` |
| `identity-root-provider` | `compose.Witness` | 54 | 18 | 0 | Остаток — `object`, `chain`, `custom-object`, `slot` (шаги 3–4) |
| `identity-root-provider` | `translation`, `query`, `infinite-query`, `route-context` | 6 каждый | 0 каждый | 0 каждый | Цель достигнута |
| `identity-root-provider` | `query-refetch` / `virtual-translation` | 3 / 9 | 0 / 0 | 0 / 0 | Цель достигнута |

### Новые сценарии (Compose и Chromium на одном TSX `HookAudit.tsx`)

| Сценарий | Что проверяет | Веб (`now`) | Compose (`now`) |
| --- | --- | --- | --- |
| `query-inner-arrive` | Приход ответа (`setQueryData`): обновляются только читатели (`QueryDataCard`, `QueryMemoCard`, эффект); родитель `QueryAudit` и сосед `StableSibling` = 0 | `card: 1, memo: 1, effect.v2: 1` | `QueryDataCard: 1, QueryMemoCard: 1, card: 1, memo: 1, effect.v2: 1` (`QueryAudit`: 0, `sibling`: 0) |
| `query-inner-key-switch` | Смена `queryKey` по сигналу через `<Show when={selected()} keyed>`: перемонтируется только ветка, сосед и соседний запрос не тронуты | `keyed.read: 2` | `KeyedQueryPane: 2, keyed.read: 2` (`QueryAudit`: 0, `sibling`: 0) |
| `query-root-key-switch` | То же при чтении класса корня `QueryAudit` | `keyed.read: 2` | `KeyedQueryPane: 2, QueryAudit: 1, keyed.read: 2` (`sibling`: 0, `arrive.card`: 0) |
| `language-lists` | Смена языка (`ru`→`en`) при карточках в `For` и `VirtualList`, 2 пространства имён, `createMemo`, `createEffect`, `aria-label`, `placeholder` | `memo: 1, effect: 1, for.tr.{a,b,c}: 1, virtual.tr.{a,b,c}: 1` | `TranslatedBadge: 1, TranslatedText: 6`, те же маркеры по 1 (`LanguageListAudit`: 0, `sibling`: 0, `*.static.*`: 0) |
| `prop-query-recompose` | Смена пропа `id` + перечтение класса корня `PropQueryChild` с `useQuery({ queryKey: [..., props.id] })` и `[..., untrack(() => props.id)]` | `{}` (`d:first\|u:first\|second`) | `PropQueryChild: 1` (`d:first\|u:first\|second`) |

### Проверка диалекта при смене пропа (`prop-query-recompose`)

В `PropQueryChild` оба запроса (`queryKey: ["audit87-prop-direct", props.id]` и `queryKey: ["audit87-prop-untrack", untrack(() => props.id)]`) при смене `props.id` (`"first"` → `"second"`) и принудительной перекомпозиции корня из-за класса (`props.active`: `false` → `true`) на **обеих** целях остались на первом ключе (`d:first|u:first|second`). Расхождения нет: в Compose `core/parse/setup-once.ts` (`argumentsOnce`) уже оборачивает аргументы `kilnUi_useQuery`, содержащие вызовы (`__kiln_prop_id()` и `kilnUi_untrack(...)`), в `remember { kilnUi_untrack { … } }`, поэтому повторный вход в тело `PropQueryChild` не меняет `queryKey`.

### Эффекты рантайма, зависевшие от повторной композиции

1. **`KilnUiHooks.kt` (`LaunchedEffect(state.value) { kilnUiNotifyDep(state) }`)**: ранее подписка `createEffect` на ответ запроса опиралась на чтение `state.value` прямо в теле `kilnUi_useQuery`/`kilnUi_useInfiniteQuery` (что заодно перекомпозировало родителя при каждом ответе). Перенесено в колбэк коллектора `QuerySubscription` (вне композиции — сразу `kilnUiNotifyDep(this)`, при синхронной смене ключа/клиента в композиции — `kilnUiMarkDepChanged(this)` + `kilnUiDrainDeps()` в `SideEffect` после `DisposableEffect`).
2. **`Translations.kt` (`useTranslation`)**: ранее чтение `translationLocale.value` происходило в `useTranslation`, перекомпозируя компонент и будя `createEffect` через `batch.rechecks`. Теперь `currentLocale()` внутри `t_…` вызывает `kilnUiTrackDep(translationLocale) { translationLocale.value }`, а `setLocale` вызывает `kilnUiNotifyDep(translationLocale)` — эффекты и `createMemo` просыпаются без перекомпозиции родительского компонента.
3. **`KilnRouter.kt` + `useRouteParams`/`useSearch`/`useRouteContext` вне страницы**: ранее `useRouteContext` читал `router?.current` в теле, перекомпозируя оболочку. Теперь `readRouteEntry` вне страницы вызывает `kilnUiTrackDep(router) { router.current }`, а `KilnRouter.switch` вызывает `kilnUiNotifyDep(this)`, так что `createEffect` в оболочке просыпается при навигации без перекомпозиции родителя.

## 4. Что может заметить приложение

- **Меньше перекомпозиций родителя на смене языка и приходе данных запроса.** Вызов `useTranslation`, `useQuery`, `useInfiniteQuery` или `useRouteContext` больше не подписывает тело вызывающего компонента на локаль, состояние запроса или текущий маршрут. Обновляются только выражения, `createMemo` и `createEffect`, которые действительно вызвали `t(...)`, `query()` или методы `route`.
- **Ссылочная стабильность результатов и команд.** Повторные чтения `query() === query()`, `pages() === pages()`, `query().refetch === query().refetch`, `pages().fetchNextPage === pages().fetchNextPage`, `params() === params()`, `search() === search()` теперь возвращают `true` (и один и тот же объект в памяти) между обновлениями.
- **Исправлен устаревший `queryFn` в `kilnUi_useQuery`/`kilnUi_useInfiniteQuery`.** Ранее `options = remember(queryKey, ...)` захватывал первый `queryFn` на всё время жизни ключа; теперь при перекомпозиции с новым `queryFn` следующий `refetch`/`invalidateQueries`/`fetchNextPage` вызывает актуальный `queryFn`.
- **Повторный `setLocale(currentLocale)` стал no-op.** Проверка неизвестной локали (`IllegalArgumentException`) по-прежнему выполняется первой, а повторная установка уже активной локали не вызывает лишнего пробуждения эффектов.
- **Быстрее вызов `t_…`.** Статические переводы возвращают литерал `String` без создания `mapOf` и прогона `Regex.replace`; в `PriceCard` медианное время `useTranslation` в трассе снизилось с ~2400 нс до ~230–350 нс.

## 5. Предложения (живые настройки запроса)

Сейчас публичный диалект Kiln (`core/api/index.d.ts`, `docs/dev/logic.md`) запрещает чтение сигналов в аргументах `useQuery`/`useInfiniteQuery` (`KLOG0027`) и геттеры в литералах объектов (`KLOG0003`), поэтому сменить `queryKey` или `enabled` по сигналу в TSX можно только перемонтированием через `<Show when={…} keyed>` или сменой маршрута.

В `@tanstack/solid-query` (Solid 2) живые настройки передаются функцией-аксессором:

```ts
const query = useQuery(() => ({
  queryKey: ["item", id()],
  enabled: ready(),
  queryFn: async () => loadItem(id()),
}));
```

Что понадобилось бы от диалекта Kiln (не реализовано в KILN-87):
1. Расширить сигнатуры `useQuery` и `useInfiniteQuery` в `core/api/index.d.ts` перегрузкой `Accessor<UiQueryOptions<T>>` / `Accessor<UiInfiniteQueryOptions<T, P>>`.
2. В `core/parse/reactivity.ts` считать тело переданной функции отслеживаемым (не выдавать `KLOG0027`), а в `core/parse/setup-once.ts` не заворачивать такую функцию в `once: true`.
3. В Compose (`core/parse/ui.ts`, `targets/compose/emit/`) вычислять функцию настроек внутри реактивной области или передавать геттер опций в `kilnUi_useQuery`/`kilnUi_useInfiniteQuery` (рантайм Compose после KILN-87 уже умеет переключать `queryKey`, `enabled`, параметры, клиента и `queryFn` на постоянном аксессоре без пересоздания объекта).
4. В вебе (`targets/web/emit/ui.ts`) поддержать вызов `typeof options === "function" ? options() : options` внутри `readOptions` в `createEffect`.

## 6. Снимок против `.orchestration/base87.json`

Команда: `fnm exec --using=26.15.0 node .orchestration/snapshot.mjs "$PWD" /tmp/kiln87-snap.json` — exit `0`, `30s`, `478` записей, `0` ошибок сборки.

Отличия: **ровно 15 из 478 записей** — исключительно `Translations.kt` в пяти проектах с переводами × три варианта Compose (`flexbox`, `kiln`, `kiln-margins`):
- `bench/ui-proto/kiln-home/kiln.config.json` → `compose/kiln/generated/proto/Translations.kt` (×3)
- `bench/ui-proto/kiln-plasma/kiln.config.json` → `compose/kiln/generated/proto/Translations.kt` (×3)
- `fixtures/basic/kiln.config.json` → `compose/contracts/Translations.kt` (×3)
- `fixtures/basic/scenario.kiln.config.json` → `compose/kiln/generated/scenario/Translations.kt` (×3)
- `fixtures/contracts/kiln.config.json` → `compose/contracts/Translations.kt` (×3)

Причина: переход `targets/compose/emit/translations.ts` на постоянный экземпляр `Namespace_*`, позднее чтение `currentLocale()` и заранее разобранные шаблоны без `mapOf`/`Regex.replace`. Ни один экран, маршрут, карта исходников или веб-артефакт в снимке не изменились.

## 7. Мутации

Каждая мутация вносилась по одной, прогонялась командой `./gradlew -p targets/compose/runtime/ui testDebugUnitTest --tests '*Kiln87HooksTest*' --tests '*CompiledGranularityTest*' --no-daemon`, затем откатывалась. Убито **11 из 11**.

| Мутация | Файл | Итог | Упавшие тесты |
| --- | --- | --- | --- |
| `M1`: `useTranslation` создаёт новый `Namespace_*()` на каждый вызов | `translations.ts` | убита (exit 1) | `CompiledGranularityTest.countsMatchTheAudit`, `Kiln87HooksTest.translationBeforeMountAndNumberFormattingAndUnknownLocale` |
| `M2`: `kilnUi_useQuery` возвращает новый объект-аксессор | `KilnUiHooks.kt` | убита (exit 1) | `CompiledGranularityTest.countsMatchTheAudit`, `Kiln87HooksTest` (3 теста `useQuery`) |
| `M2b`: `accessor()` в `useQuery` копирует `KilnUiQueryResult` с новым `refetch` | `KilnUiHooks.kt` | убита (exit 1) | `CompiledGranularityTest.countsMatchTheAudit`, `Kiln87HooksTest` (2 теста `useQuery`) |
| `M3`: `kilnUi_useInfiniteQuery` возвращает новый объект-аксессор | `KilnUiHooks.kt` | убита (exit 1) | `CompiledGranularityTest.countsMatchTheAudit`, `Kiln87HooksTest.useInfiniteQueryKeepsConstantAccessorAndCommandsAcrossKeyAndOptionSwitches` |
| `M4`: `kilnUi_useRouteContext` возвращает `holder.handle.copy()` | `KilnUiHooks.kt` | убита (exit 1) | `CompiledGranularityTest.countsMatchTheAudit`, `Kiln87HooksTest` (2 теста `useRouteContext`) |
| `M5`: `kilnUi_useRouteParams` возвращает новый объект-аксессор | `KilnUiHooks.kt` | убита (exit 1) | `CompiledGranularityTest.countsMatchTheAudit`, `Kiln87HooksTest.useRouteContextAndRouteHooksAreConstantOnPageInHistoryOutsidePageAndWithoutRouter` |
| `M6`: `kilnUi_useSearch` возвращает новый объект-аксессор | `KilnUiHooks.kt` | убита (exit 1) | `CompiledGranularityTest.countsMatchTheAudit`, `Kiln87HooksTest.useRouteContextAndRouteHooksAreConstantOnPageInHistoryOutsidePageAndWithoutRouter` |
| `M7`: `kilnUi_useNavigate` возвращает новый `KilnUiNavigator` без `remember` | `KilnUiHooks.kt` | убита (exit 1) | `CompiledGranularityTest.countsMatchTheAudit`, `Kiln87HooksTest.useRouteContextAndRouteHooksAreConstantOnPageInHistoryOutsidePageAndWithoutRouter` |
| `M8`: `kilnUi_useGoBack` возвращает новый объект-функцию | `KilnUiHooks.kt` | убита (exit 1) | `CompiledGranularityTest.countsMatchTheAudit`, `Kiln87HooksTest.useRouteContextAndRouteHooksAreConstantOnPageInHistoryOutsidePageAndWithoutRouter` |
| `M9`: `kilnUi_useTvMode` возвращает новый объект-аксессор | `KilnPlatform.kt` | убита (exit 1) | `CompiledGranularityTest.countsMatchTheAudit`, `Kiln87HooksTest.useTvModeAndUseWindowClassKeepConstantAccessorsWhenWindowInfoChanges` |
| `M10`: `kilnUi_useWindowClass` возвращает новый объект-аксессор | `KilnPlatform.kt` | убита (exit 1) | `CompiledGranularityTest.countsMatchTheAudit`, `Kiln87HooksTest.useTvModeAndUseWindowClassKeepConstantAccessorsWhenWindowInfoChanges` |

## 8. Прогоны

1. `K="$PWD" fnm exec --using=26.15.0 bash .orchestration/checks.sh` — exit `0` (`27m 06s`), 20 из 21 этапов зелёные с первого раза:
   - `install` exit=0 (1s), `typecheck` exit=0 (2s), `nodetest` exit=0 (267s, 1242/1242 pass), `h-golden` exit=0 (10s), `rt-logic` exit=0 (32s), `h-variants` exit=0 (90s), `h-focus` exit=0 (2s), `h-contracts` exit=0 (2s), `rt-compose` exit=0 (202s, включая `CompiledGranularityTest` и `Kiln87HooksTest`), `h-scenario` exit=0 (4s), `webapp` exit=0 (7s), `gplugin` exit=0 (306s), `androidapp` exit=0 (39s), `kilnhome` exit=0 (48s), `plasma` exit=0 (38s), `testdiff` exit=0 (33s), `why-ts` exit=0 (0s), `why-lcss` exit=0 (0s), `spec` exit=0 (0s), `privacy` exit=0 (8s).
   - `h-ui` exit=1 (212s): посторонний флейк тайминга плавной прокрутки в `conformance/behaviour.mjs:876` (`reach frames smooth`) под параллельной нагрузкой Gradle.
2. Повтор `h-ui` без параллельной нагрузки: `PLAYWRIGHT_BROWSERS_PATH=<playwright-cache> fnm exec --using=26.15.0 pnpm --dir conformance ui` — exit `0` (`8m 45s`); все 21 подскрипта (включая `behaviour.mjs`, `hooks.mjs`, `search.mjs`, `granularity.mjs` с 44 кейсами и `HookBehaviorAudit`) прошли полностью. Итого подтверждены все **21/21** этапов `checks.sh`.
3. `PLAYWRIGHT_BROWSERS_PATH=<playwright-cache> fnm exec --using=26.15.0 node conformance/granularity.mjs` — exit `0` (`1m 00s`).
4. `fnm exec --using=26.15.0 ./gradlew -p targets/compose/runtime/ui testDebugUnitTest --tests '*CompiledGranularityTest*' --tests '*Kiln87HooksTest*' --no-daemon` — exit `0` (`54s`, 12/12 тестов, включая 44/44 кейса гранулярности и 10/10 тестов `Kiln87HooksTest`).
5. `python3 tools/check-spec.py` — exit `0`; `python3 tools/check-privacy.py` — exit `0` (0 совпадений, прогон после финализации отчёта и коммита).
6. Правка по замечанию приёмки: в `rememberQuery` и `rememberInfiniteQuery` (`KilnQueries.kt`) в `client.observe`/`observeInfinite` возвращена передача исходного `options.queryKey.toList()` (нормализованный ключ оставлен только для `syncSource` и `QuerySubscriptionKey`), добавлен тест `Kiln87HooksTest.rememberQueryAndInfiniteQueryPreserveOriginalQueryKeyTypesInContext` (падал до правки, после правки `./gradlew -p targets/compose/runtime/ui testDebugUnitTest --tests '*KilnQueriesTest*' --tests '*Kiln87HooksTest*' --no-daemon` — exit `0`, `3m 48s`).

## 9. Что НЕ проверено

- Эмулятор и физический ТВ не использовались (по контракту не требуются).
- Сохранение произвольных литералов объектов, цепочек локальных функций и объектов своих хуков (`identity.object`, `identity.chain`, `identity.custom-object`), отдельные границы класса корня, псевдоклассы и переходы — шаги 2–4, вне объёма KILN-87.

## 10. Версии инструментов и изменённые файлы

- Node `v26.15.0`, pnpm `12.5.1`, OpenJDK `21.0.13.1`, Gradle `9.9.1`.
- Изменены:
  - `targets/compose/emit/translations.ts`
  - `cli/test/golden/contracts/Translations.kt`
  - `targets/compose/runtime/ui/src/main/kotlin/app/kiln/runtime/KilnUiReactive.kt`
  - `targets/compose/runtime/ui/src/main/kotlin/app/kiln/runtime/KilnQueries.kt`
  - `targets/compose/runtime/ui/src/main/kotlin/app/kiln/runtime/KilnUiHooks.kt`
  - `targets/compose/runtime/ui/src/main/kotlin/app/kiln/runtime/KilnPlatform.kt`
  - `targets/compose/runtime/ui/src/main/kotlin/app/kiln/runtime/KilnRouter.kt`
  - `conformance/granularity.json`
  - `conformance/granularity.mjs`
  - `targets/compose/runtime/ui/src/test/kotlin/app/kiln/runtime/CompiledGranularityTest.kt`
- Добавлены:
  - `conformance/kiln85-project/locale/ru/extra.json`
  - `conformance/kiln85-project/locale/en/extra.json`
  - `conformance/kiln85-project/src/state/hookAudit.ts`
  - `conformance/kiln85-project/src/screens/HookAudit.tsx`
  - `targets/compose/runtime/ui/src/test/kotlin/app/kiln/runtime/Kiln87HooksTest.kt`
  - `docs/reviews/KILN-87.md`
