# KILN-97: обзор поведений, зашитых в рантайм

> **Коммит:** `3b9f93b` (`3b9f93b9312dd41d3d36e8477b408f0b7225a25c`, 2026-12-30). Только чтение кода; сборки, тесты, эмулятор и ТВ не запускались.
> **Пути:** `A/` = `targets/compose/runtime/ui/src/main/kotlin/app/kiln/runtime/`, `L/` = `targets/compose/runtime/logic/src/main/kotlin/app/kiln/logic/`, `W/` = `targets/web/runtime/src/`, `WE/` = `targets/web/emit/`, `CE/` = `targets/compose/emit/`. Проверены целиком + `core/api/{index,jsx-runtime}.d.ts`, `docs/guide/`, `docs/dev/compose-differences.md`, `bench/ui-proto/kiln-plasma`.
> **Виды:** **А** — браузер/платформа; **Б** — нужно Kiln внутри; **В** — решение за приложение, есть стандарт веба; **Г** — решение за приложение, стандарта нет. `A`/`W` — Android/Веб.

## 1. Реестр зашитых поведений

| № | Что | Где | A / W (равны?) | В вебе | Чем менять | Если убрать | Вид |
|---|---|---|---|---|---|---|---|
| 1 | Пружина `scroll-behavior: smooth`: `275 мс` (99 %, `ωt=6.638`) | `A/KilnFocusScroll.kt:630`; `W/scroll-snap.ts:82` | `275` / `275 мс` (да) | Браузер ([scroll-behavior][sb]); своё — [scrollTo][st]+[rAF][raf] | `auto\|smooth`; скорость нет | Мгновенный скролл / разные кривые | **В** |
| 2 | Страховки пружины: `1200 мс`, `0.5 px`, лаг кадра, `shiftSyncFrames=3` | `A/KilnFocusScroll.kt:153,573,612`; `W/scroll-snap.ts:84,235,305` | `1200`/`0.5` равны; сброс `1200` лишь W; кадр `max(period,prev)` / `50 мс`+3 (**нет**) | Браузер (внутр.) | Нет | Залипание, дрожание | **Б** |
| 3 | `FAR=20`, `TELEPORT=100` в `VirtualList` | `A/KilnFocusScroll.kt:106,125,151,155` | A: прыжок `>20` (`auto`)/`>100` (`smooth`); W: сразу окно (**нет**) | Библиотека | Нет | `LazyList` соберёт весь путь | **Б** |
| 4 | `scroll-snap-*`, отказ от 30 % ТВ-пивота, `1 px` в `arrive`, `canScrollForward` | `A/KilnFocusScroll.kt:190,342,722`; `W/scroll-snap.ts:192`; `A/KilnRuntimeV2.kt:1703` | Фокус равен; touch-snap: W везде, A лишь `VirtualList` (**нет**) | CSS ([Scroll Snap][snap]) | `scroll-snap-*`, `scroll-padding` | 30 % пивот Compose | **А** |
| 5 | Подкрутка при росте в фокусе (`kilnRevealResized`, `keepTrailingEdge`, `ResizeObserver`) | `A/KilnFocusScroll.kt:287,423`; `W/scroll-snap.ts:408`; `CE/ui.ts:3842` | Оба (A ещё в кадре роста) (да) | Приложение ([scrollIntoView][siv] не следит за `transition`) | Нет | Карточка обрежется | **В** |
| 6 | Вторая ось `hidden` при `overflow-x/y: auto` | `WE/ui.ts:511,856`; `CE/ui.ts:3999` | `hidden` / `hidden` (да) | CSS (`overflow`) даёт `auto` | Нет (`KCSS0026`) | W даст 2-й скролл, A обрежет | **Б** |
| 7 | Дефолты `VirtualList`: `estimatedItemSize`, `overscan`, `prefetch`, `vp=600` | `W/virtual-list.ts:78-79`; `WE/ui.ts:593`; `A/KilnRuntimeV2.kt:1621-1623` | `150 dp`/`100 px`; `ahead=2,behind=1` / `2,2`, `vp=600` (**нет**) | Библиотека / приложение | Пропы списка | Без `itemSize` нет оценки и буфера | **Г** |
| 8 | Порог `onReachEnd`: `total-1-max(1, prefetch??overscan??2)` | `WE/ui.ts:698,728`; `A/KilnRuntimeV2.kt:1691` | A: `lastVisible` (без `overscan`); W: `endIndex` (с) (**нет**) | Приложение ([IntersectionObserver][io]) | Косвенно (`prefetch`/`overscan`) | Считать в приложении | **В** |
| 9 | Удержание карточки в фокусе вне окна `VirtualList` | `W/virtual-list.ts:348`; `WE/ui.ts:888`; `A/KilnRuntimeV2.kt:1784` | `pinnable?.pin()` / 1 active+1 pending (`absolute`) (да) | Браузер (DOM не удаляет узел) | Нет | Потеря фокуса при скролле | **Б** |
| 10 | Якорение ключа при смене `items`, дубликат `K201` → `fallback` | `W/virtual-list.ts:155`; `A/KilnVirtualList.kt:149`; `A/KilnRuntimeV2.kt:1659` | Оба якорят ключ/смещение; `K201` → `fallback` (да) | Браузер (`overflow-anchor`) | `anchorKey` | Вставка сверху сдвинет вид | **А** |
| 11 | Лимиты Compose: `LONGEST_KNOWN=48000`, `UNKNOWN=65536`, `UNBOUNDED=131072` | `A/KilnListSizes.kt:22-28` | Только A (**нет**) | Деталь Compose | Нет | Падение `LazyList` на intrinsics | **Б** |
| 12 | Удержание `onContextMenu` + `user-select: none` | `W/context-menu.ts:9-10,87`; `W/dom-focus.ts:76`; `A/KilnContextMenu.kt:49,101,120` | A: системные ~`400 мс`, `touchSlop`; W: `500 мс`, `8 px` (**нет**) | ПКМ/тач — браузер ([contextmenu][cm]); OK — приложение | Нет | Удержание OK не откроет меню | **В** |
| 13 | Активация `<button>` по OK/Enter (`keyup`, запрет `repeat`) | `W/screen-focus.ts:315`; `W/context-menu.ts:123`; `A/KilnRuntimeV2.kt:1443` | Без меню: A `keyup`, W `keydown` (repeat выкл. в группе) (**нет**); с меню `keyup` | Браузер (HTML `<button>`) | `onKeyDown` + `preventDefault()` | W спамит Enter; A вне группы не кликнет | **В** |
| 14 | Поиск `spatial`: `13·gap²+offset²`, `beamBeats`, `1/64 px`, снятие `scale` | `W/focus.ts:46-68`; `A/KilnFocus.kt:46-81`; `W/screen-focus.ts:43`; `A/KilnFocusModifier.kt:70` | `FocusFinder` Android на обоих (да) | Стандарта нет ([CSS Nav 1][nav]) | Нет (сменить `kind`) | Стрелки в `spatial` не работают | **Г** |
| 15 | Память `FocusGroup` (`shelf`/`grid`/`rail`/`dpadAnchor`/`atIndex`), кадры `initialFocus`/`materialize` | `W/focus.ts:183-355`; `A/KilnFocus.kt:225-360`; `W/screen-focus.ts:286`; `A/KilnRuntimeV2.kt:1239`; `A/KilnUi.kt:101`; `A/KilnFocusModifier.kt:232` | Правила равны; кадры `40`/`40`, `materialize` `20+10`/`40` (**нет**) | Приложение ([focus()][foc]) | 6 `kind`, `entry`, рёбра | Нет навигации | **Г** |
| 16 | Удержание строк `FocusRows`/`KilnFocusRows` | `W/focus-rows.ts:1`; `A/KilnFocusRows.kt:1` | Равны (да); UI не вызывает | Приложение | Нет в `index.d.ts` | Ничего | **Г** |
| 17 | Вид фокуса: `outline: none`/`indication=null`, `:focus-visible` лишь D-pad (`input` всегда) | `WE/ui.ts:317`; `A/KilnRuntimeV2.kt:450,1450`; `W/focus.ts:142`; `A/KilnFocus.kt:174`; `CE/ui.ts:3319` | Кольца нет; `:focus-visible` равны (да) | Браузер ([`:focus-visible`][fv], [`outline`][out]) | `border`/`box-shadow`; `outline` лишь `0\|none` | W покажет кольцо, A нет | **В** |
| 18 | Back: `Escape`/`GoBack`/`BrowserBack`/`10009`/`461`/`Key.Back`, цепочка, `kilnSystemBack` | `W/back.ts:7-8`; `W/router.ts:176`; `W/screen-focus.ts:309`; `A/KilnFocusModifier.kt:163,196`; `A/KilnRouter.kt:304` | Цепочка равна; W: `Escape` всегда Back (да) | [History API][hist]; `Escape`/ТВ — приложение | `useBackHandler(fn, depth)` | Back не закроет слои | **А** / **В** (`Escape`) |
| 19 | Вырезание `Ctrl`/`Alt`/`Meta` (кроме `media`/AltGr) и `"editor"` в `<input>` | `W/keys.ts:30,76`; `A/KilnKeys.kt:32,156`; `W/screen-focus.ts:305`; `A/KilnFocusModifier.kt:99,132`; `core/api/keys.json` | В хуках равно; стрелки `FocusGroup`: W фильтрует, A и `dom-focus.ts:105` нет (**нет**) | Приложение ([`keydown`][kd]) | Нет | Приложение решает само | **В** |
| 20 | `<dialog>`: `open aria-modal`, `inset:0`, прозрачный, ловушка/возврат фокуса, Back не закрывает, `.clickable` A | `WE/ui.ts:166,321`; `CE/styles/styles.ts:508,524,538`; `CE/ui.ts:3808,3981`; `A/KilnRuntimeV2.kt:1276`; `W/screen-focus.ts:154` | Ловушка равна; A `.clickable` глотает клики фона, W нет (**нет**) | HTML ([`<dialog>`][dlg]: `showModal`, `cancel`) | CSS; Back через `useBackHandler` | Фокус уйдёт; рамка | **А** / **В** (`cancel`) |
| 21 | `:leaving` и удержание `<Show>` (`Presence`/`KilnShowPresence`) | `WE/ui.ts:211,248`; `A/KilnRuntimeV2.kt:1553`; `core/style/emit.ts:112` | Держит ветку на `transition`, ставит `inert` (да) | Стандарта CSS нет | Лишь при `:leaving` | Нет анимации выхода `<Show>` | **Г** |
| 22 | Цвет текста по умолчанию `#f4f3f8` | `WE/ui.ts:316`; `A/KilnRuntimeV2.kt:211` | `#f4f3f8` / `#f4f3f8` (да) | Браузер (`CanvasText`) | CSS `color` на корне | Станет чёрным; светлая тема цела | **В** |
| 23 | Шрифт `Inter`, `16px`, `400`, `font-synthesis: style`, `InterContentHeight=1.21f` | `WE/ui.ts:316`; `A/KilnRuntimeV2.kt:212,300,330`; `CE/styles/styles.ts:548` | Равны; 4 TTF Inter в AAR (да) | `16`/`400` — браузер; шрифт/`synthesis` — CSS | `@font-face`, `font-*`; `synthesis` нет | Разные шрифты до `@font-face` | **А** (`16/400`) / **В** (`Inter`) |
| 24 | Сброс `button`/`input`/`p`/`h1`–`h6` (`border:none`, `radius:0`, `padding/margin:0`, `appearance:none`, `button{display:flex;text-align:left}`), `border-box`, `div` — колонка | `WE/ui.ts:317-322`; `CE/styles/styles.ts:636,659,669`; `CE/ui.ts:2425` | Голые элементы без размеров/скруглений (да) | Браузер (UA-стили); сброс — CSS | Любой CSS | W покажет серые кнопки/рамки | **Б** |
| 25 | `<input>`: `::placeholder` `#757575`/`opacity:1`, однострочный, `ImeAction.Done`, откат ввода с обрывом IME | `A/KilnRuntimeV2.kt:576,648,697`; `CE/ui.ts:4314`; `WE/ui.ts:422`; `core/style/emit.ts:110` | Плейсх. равен; `ImeAction.Done` на A; откат: A 2 кадра, W сразу (**нет**) | Браузер ([`::placeholder`][ph], `enterkeyhint`) | `::placeholder`; `ImeAction` нет | Разный placeholder; нет «Поиск» | **А** / **В** (`ImeAction`) |
| 26 | Пороги класса окна `600 / 840` (`useWindowClass`) | `A/KilnPlatform.kt:52`; `WE/ui.ts:1040-1041` | `<600` / `600–839` / `≥840` (да) | Приложение ([`matchMedia`][mm]); пороги [Android][wsc] | CSS `@media`; в TSX нет | Нет ветвления TSX без `matchMedia` | **В** |
| 27 | `useTvMode()` (`UI_MODE_TYPE_TELEVISION\|\|LEANBACK` vs `platform!=="web"`) и `setTvMode()` | `A/KilnPlatform.kt:26`; `WE/ui.ts:1037` | A — ОС; W — `tizen`/`webos`=true, `web`=false (да) | ОС/сборка; оверрайд — приложение | `setTvMode(boolean\|null)` | Один APK не отличит ТВ от планшета | **А** / **Г** (`setTvMode`) |
| 28 | Подмена Android `MotionDurationScale==0` → `1f` (`kilnAtFullMotion`) | `A/KilnMotionV2.kt:60`; `A/KilnFocusScroll.kt:547` | A не гасит анимации сам, как браузер (да) | Браузер + [`prefers-reduced-motion`][prm] | `@media (prefers-reduced-motion)` | A молча выключит переходы | **А** |
| 29 | Запросы: `staleTime=0`, `gcTime=300000`, `retry=0`/`3`, `retryDelay` `1→30 с` | `L/KilnQuery.kt:199,250,265,364,417`; `A/KilnUiHooks.kt:230`; `W/query.ts:15`; `W/ui-hooks.ts:87` | `useQuery` равны; `KilnQuery.observe`/`invalidate` A: `retry=3` (**нет**) | Библиотека ([TanStack Query][tq]) | Опции вызова; `defaultOptions` нет | Задавать 4 поля | **Г** |
| 30 | Кэш A `256`+`trimMemory`; `fetch`: `Set-Cookie`, no-retry, кэш `20 МиБ` (выкл.), тайм-аут OkHttp (`10 с`, не проверено) | `L/KilnQuery.kt:476`; `A/KilnQueries.kt:60`; `L/KilnFetch.kt:48,55,77`; `W/data.ts:82` | `Set-Cookie`/no-retry равны; `256`, `trimMemory`, `10 с`, выкл. кэш — лишь A (**нет**) | Браузер ([Fetch API][f]) / ОС | Хост: `rememberQueryClient`, `configureKilnFetchCache` | Рост кэша; повторы POST | **А** / **Б** |
| 31 | Автовосстановление вложенных `VirtualList`+`kilnInstantly` при Back; лимит истории A `50`/`32 КБ` | `W/router.ts:112`; `W/virtual-list.ts:485`; `WE/ui.ts:660`; `A/KilnRouter.kt:333-334`; `A/KilnVirtualList.kt:95` | Оба перехватывают; ожидание A `2000+2000+1000 мс` / W 1 мт+1 rAF (**нет**); `50/32 КБ` A | Браузер ([`scrollRestoration`][sr]) — скролл | `useRouteContext()`; автоперехват не выкл. | Восстанавливать вручную | **Б** / **В** |
| 32 | `<Loading keepPrevious>` по умолчанию `true` | `WE/ui.ts:539`; `A/KilnRuntimeV2.kt:1461` | `true` / `true` (да) | Приложение (`<Show>`+сигнал) | `keepPrevious={false}` | Пишется через `<Show>` | **В** |
| 33 | Таймеры: `>2³¹-1`/`<0`/`NaN`→`0`, `setInterval≥4 мс` на A, автоочистка при размонтировании | `L/KilnLogicRuntime.kt:426,475`; `W/logic.ts:122,150`; `A/KilnUiReactive.kt:730` | Нормализация/очистка равны; `4 мс` на A всегда, W после 5 вложений (**нет**) | Браузер ([`setInterval`][si]); `onCleanup` | Нет (вне компонента `.ts`) | `setInterval(fn,0)` повесит A | **А** / **Б** |
| 34 | Лимит `100 000` раундов; ошибка `createMemo` в разметке держит старое значение на A | `A/KilnUiReactive.kt:147,385`; `A/KilnBoundaries.kt:28` | Лимит как в Solid; без `<Errored>` W стопорит, A логирует (**нет**) | Solid 2 | `<Errored>` | Зависание; падение Compose | **Б** |
| 35 | Кэши/лимиты Compose: картинки `48 МиБ`, `32` полоски, `32` шага SVG (`max/4000`), `MaxWordWidth=32000`, `maxVariantAxes=12` | `A/KilnPaintCover.kt:120`; `A/KilnAxialGradient.kt:58`; `A/KilnSvgGradient.kt:88,130`; `A/KilnRuntimeV2.kt:745`; `CE/styles/variants.ts:29` | Лишь A; на W браузер | Браузер | `LocalKilnPictures` | Падение FPS и взрыв Kotlin | **Б** |

## 2. Предложения по В и Г (по убыванию пользы)

Цена: **S** (≤1 д), **M** (2–4 д), **L** (≥1 нед). **Plasma:** по `bench/ui-proto/kiln-plasma` (`Home.tsx`, `Home.module.css`); «—» = не используется; остальные экраны Plasma **не проверены**.

1. **№ 22 (В) `#f4f3f8`.** Убрать токен Plasma из `uiDefaults` и `KilnInheritedTextStyle`, оставив чёрный; цвет задаёт CSS корня. **S.** Plasma: не сломается (везде `color`).
2. **№ 26 (В) `600/840` (`useWindowClass`).** Дать реактивный `window.matchMedia(query)`, `useWindowClass()` убрать — пороги задаёт приложение. **M.** Plasma: —.
3. **№ 1 (В) Пружина `275 мс`.** По решению 2026-12-30: дефолт оставить, свободу отдать через `scrollLeft`/`scrollTop`/`scrollWidth`/`clientWidth`/`scrollTo()`, `rAF`, `focus({ preventScroll: true })`. **L.** Plasma: не сломается; `Home.tsx:45` уберёт `collapseDelay = 300/450`.
4. **№ 5 (В) Подкрутка при росте в фокусе.** После веб-API прокрутки и `ResizeObserver` вынести `kilnRevealResized`/`keepTrailingEdge` и фокусный `ResizeObserver` в экран. **M.** Plasma: **сломается** раскрытие правой карточки (`Home.module.css:202-220`), пока `Home.tsx` не подкрутит ряд сам.
5. **№ 12 (В) Удержание `500 мс / 8 px` (`onContextMenu`).** Оставить `onContextMenu` нативным событиям (ПКМ, Menu, Shift+F10, системный long-press Android), а удержание OK/тача отдать через `onKeyDown`/`onKeyUp`+`setTimeout` и будущие `onPointer*` (пересмотр 2026-12-26). **M.** Plasma: —.
6. **№ 19 (В) Фильтр `Ctrl`/`Alt`/`Meta`.** Добавить `ctrlKey`/`altKey`/`metaKey`/`shiftKey` в `KilnKeyEvent` и убрать скрытое вырезание. **S.** Plasma: —.
7. **№ 8 (В) `onReachEnd`.** Заменить привязанный к `prefetch` проп на `IntersectionObserver` или расчёт по `onVisibleKeys`/скроллу; до замены выровнять `endIndex` и `lastVisible`. **S.** Plasma: —.
8. **№ 16 (Г) `FocusRows`/`KilnFocusRows`.** Стандарта нет, это политика Plasma; свой API в Kiln не нужен — удалить оба файла. **S.** Plasma: —.
9. **№ 7 (Г) Дефолты `VirtualList`.** В HTML нет виртуального списка — вынужденно свой API Kiln. Выровнять `estimatedItemSize` и `overscan` (или требовать `estimatedItemSize` без `itemSize`). **S.** Plasma: не сломается (`Home.tsx:249-265` задаёт явно).
10. **№ 17 (В) `outline: none`.** Поддержать полный CSS `outline` и `outline-offset`, отдав сброс экрану. **M.** Plasma: добавить `outline: none` на `.card` (`Home.module.css:215`).
11. **№ 31 (В) Автоперехват вложенных `VirtualList` при Back.** Убрать скрытые `domNestedFocusByRoute`/`nestedTargets` и тайм-ауты `2000/1000 мс`, оставив `useRouteContext()`+`scrollTo({ behavior: "instant" })`+`focus({ preventScroll: true })`. **M.** Plasma: 1 маршрут `/`, не сломается (многоэкранному Plasma нужен явный код возврата).
12. **№ 20 (В) `<dialog>`.** Добавить стандартное `onCancel` (на `Escape`/Back, отменяемое `preventDefault()`) и выровнять клики фона. **M.** Plasma: —.
13. **№ 18, 13 (В) `Escape`→Back и `Enter` на `<button>`.** Оставить для Back системные кнопки (`GoBack`/`BrowserBack`/`10009`/`461`/`Key.Back`/`popstate`), а `Escape` на вебе и `repeat` на `Enter` отдать через `useKeyHandler`/`onKeyDown`. **S.** Plasma: —.
14. **№ 25 (В) `ImeAction.Done`.** Поддержать HTML `enterkeyhint` → `ImeAction`. **S.** Plasma: —.
15. **№ 32 (В) `<Loading keepPrevious>`.** Не веб-элемент; заменяется `<Show>`+сигналом (или убрать дефолт `true`). **S.** Plasma: `Home.tsx:180` → `<Show>` (3 строки).
16. **№ 29 (Г) Дефолты запросов.** Стандарта кэша нет — вынужденно API TanStack Query (2026-12-21). Убрать скрытый `defaultRetry=3` (`L/KilnQuery.kt:364,417`), при желании дать `defaultOptions` в `QueryClient`. **S.** Plasma: `Home.tsx:107-112` не сломается.
17. **№ 27 (Г) `setTvMode()`.** Стандарта нет; детект ТВ — ОС (А), а `setTvMode()` — свой API Kiln, заменимый сигналом поверх `useTvMode()`. **S.** Plasma: —.
18. **№ 23 (В) `Inter` и `font-synthesis`.** Отдаётся через `@font-face`/`font-family`/`font-synthesis`; `Inter` закреплён решением 2026-12-21, достаточно разрешить `font-synthesis`. **S.** Plasma: при выносе Inter нужен `@font-face`.
19. **№ 21 (Г) `:leaving` (`Presence`).** Стандарта размонтирования нет — вынужденно свой API Kiln (2026-12-21), opt-in; пересмотреть с `allow-discrete`/View Transitions на ТВ. **M.** Plasma: —.
20. **№ 14, 15 (Г) `FocusGroup` (`spatial` `13·gap²+offset²`, память, `dpadAnchor`).** Рабочего стандарта D-pad нет — вынужденно свой API Kiln. Вынести в библиотеку приложения можно лишь после `getBoundingClientRect()` и веб-API прокрутки. **L.** Plasma: **сломается** вся D-pad-навигация (`Home.tsx:197-212`).

## 3. Где Android и веб расходятся без причины

| № | Поведение | Android | Веб |
|---|---|---|---|
| 7 | `estimatedItemSize` / `overscan` | `150 dp`; `ahead=2, behind=1` | `100 px`; `2` с обеих сторон (`vp=600`) |
| 8 | Порог `onReachEnd` | `lastVisible` (без `overscan`) | `endIndex` (с `overscan`, раньше) |
| 12 | Удержание `onContextMenu` | Системные ~`400 мс`, `touchSlop` | Жёстко `500 мс`, `8 px` |
| 2 | Сброс `1200 мс` при ретаргете | Один `began` (обрывает листание) | `started: null` на каждую цель |
| 2 | Лаг кадра пружины | `max(framePeriod, prev)` | `50 мс` + `shiftSyncFrames=3` |
| 4 | Touch-snap обычного `Scroll` | Нет `SnapFlingBehavior` | CSS `scroll-snap-type` |
| 31 | Ожидание списков при Back | `2000+2000+1000 мс` | 1 микротаск + 1 `rAF` |
| 15 | Попытки `materialize` фокуса | `20`+`10` (`autoPlace`) кадров | `40` кадров |
| 19 | `Ctrl`/`Alt`/`Meta` + стрелки/`Enter` | Не проверяются — двигает/кликает | Игнор в `screen-focus.ts` (не `dom-focus.ts`); `Ctrl+Enter` не кликает |
| 13 | Клик `<button>` по `Enter` без меню | `keyup`, без повторов | `keydown` (с повтором вне группы) |
| 29 | `retry` в `KilnQueryClient` | `observe`/`invalidate`: `3`; UI: `0` | Везде `0` |
| 30 | Кэш запросов / тайм-аут `fetch` | `256`+`trimMemory`; OkHttp `10 с` (не проверено) | Без лимита; у `fetch` нет `10 с` |
| 33 | Мин. период `setInterval` | Всегда `≥ 4 мс` | `4 мс` после 5 вложений |
| 25 | Откат ввода `<input>` | 2 кадра (`settle()`) | Синхронно (`flush()`) |
| 8 | Повторы `onVisibleKeys` | Каждый кадр (`A/KilnRuntimeV2.kt:1688`) | Лишь смена ключей (`WE/ui.ts:735`) |
| 20 | Клики по фону `<dialog>` | `.clickable(…, null) {}` глотает | Перехватчика нет |

[sb]: https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/scroll-behavior
[st]: https://developer.mozilla.org/en-US/docs/Web/API/Element/scrollTo
[raf]: https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame
[snap]: https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Scroll_snap
[siv]: https://developer.mozilla.org/en-US/docs/Web/API/Element/scrollIntoView
[io]: https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API
[cm]: https://developer.mozilla.org/en-US/docs/Web/API/Element/contextmenu_event
[nav]: https://www.w3.org/TR/css-nav-1/
[foc]: https://developer.mozilla.org/en-US/docs/Web/API/HTMLElement/focus
[fv]: https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Selectors/:focus-visible
[out]: https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/outline
[hist]: https://developer.mozilla.org/en-US/docs/Web/API/History_API
[kd]: https://developer.mozilla.org/en-US/docs/Web/API/Element/keydown_event
[dlg]: https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/dialog
[ph]: https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Selectors/::placeholder
[mm]: https://developer.mozilla.org/en-US/docs/Web/API/Window/matchMedia
[wsc]: https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes
[prm]: https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion
[tq]: https://tanstack.com/query/latest/docs/framework/solid/reference/functions/useQuery
[f]: https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API
[sr]: https://developer.mozilla.org/en-US/docs/Web/API/History/scrollRestoration
[si]: https://developer.mozilla.org/en-US/docs/Web/API/Window/setInterval
