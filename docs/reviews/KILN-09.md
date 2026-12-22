# Отчёт KILN-09 — тестовая Главная на Kiln против чистого Compose (эмулятор)

> **Статус:** готово (второй прогон после доработок: чистый фокус Kiln, Inter в эталоне, HTTP-кеш `KilnFetch`, выравнивание геометрии текста)
> **Дата:** 2026-12-22
> **Ветка:** `kiln-09`
> **Связанные:** [решения](../decisions.md), [UI](../dev/ui.md), [данные](../dev/data.md), [сверка макетов](../research/home-mockups-2026-12.md), [контракт фокуса](../../spec/focus/contract.md)

## 1. Что сделано

| # | Пункт приёмки | Статус | Файлы | Свидетельство |
| --- | --- | --- | --- | --- |
| 1 | Копия стенда `bench/ui-proto/` (`CONTRACT.md`, `fixture/` без `out/`, `measure/`, `reference-compose/` без `tsx` и ссылок на `tools/tsx-ui-compiler`), README с происхождением (`49a4489beee29cb9ecb1fdb0fff4ae01a128072b`) и «GPLv3, стенд, не входит в библиотеку»; добавлен шрифт Inter в эталон для честной сверки | Выполнено | `bench/ui-proto/README.md`, `bench/ui-proto/reference-compose/README.md`, `ProtoApp.kt`, `res/font/inter_*.ttf`, `.gitignore` | `./bench/ui-proto/reference-compose/gradlew -p bench/ui-proto/reference-compose assembleRelease --no-daemon` → exit 0 (65 с, 4,76 МиБ) |
| 2 | `mask-image: linear-gradient(...)` в каталоге CSS, компиляторе, DOM (`mask-image` + `-webkit-mask-image`), Compose (`graphicsLayer(Offscreen)` + `drawWithCache`/`BlendMode.DstIn`), фикстуры и `check-spec.py` | Выполнено | `spec/css/catalog.json`, `docs/research/css-catalog-2026-12.md`, `tools/check-spec.py`, `packages/css-compiler/src/emit.ts`, `KilnEffects.kt`, `KilnUiStyle.kt`, `KilnPaint.kt`, `MaskImageTest.kt` | `tools/check-spec.py` (97 свойств, 24 фикстуры), `compiler.test.ts` (34/34), `MaskImageTest` (exit 0), обе мутации убиты |
| 3 | Kiln-версия Главной `bench/ui-proto/kiln-home/` (`app.plasmatv.proto.kiln`) через `app.kiln.android`: вся навигация и фокус — декларативно через `<FocusGroup>` + `:focus-visible` + `KilnFocus` (`MainActivity.kt` без `dispatchKeyEvent` и без состояния фокуса); маркеры `UIPROTO` из TSX через `logFrame`; пайплайн изображений Coil 3 в `runtime-compose` и `<img>` в DOM; опциональный дисковый HTTP-кеш `configureKilnFetchCache` (20 МиБ) | Выполнено | `bench/ui-proto/kiln-home/`, `KilnFocus.kt`, `KilnFocusModifier.kt`, `KilnUi.kt`, `KilnUiHooks.kt`, `KilnImage.kt`, `KilnFetch.kt`, `packages/runtime-web/src/focus.ts`, `DeclarativeFocusGroupTest.kt`, `KilnFetchCacheTest.kt`, `KilnImageTest.kt` | `./gradlew -p bench/ui-proto/kiln-home assembleRelease --no-daemon` → exit 0 (44 с, 3,42 МиБ); `DeclarativeFocusGroupTest`, `KilnFetchCacheTest`, `runtime-web/test/focus.test.ts` → exit 0 |
| 4 | Визуальная сверка 1920×1080 (`r0i0`, `r2i0` после 5×RIGHT и 2×DOWN, макет `home.html` в Chromium, diff-карты и геометрия ±4 dp, включая заголовок, мету, описание героя и подпись карточки) | Выполнено | `docs/evidence/kiln-09/` (`reference-*.png`, `kiln-*.png`, `diff-*.png`, `mockup-home.png`) | `r0i0`: все 7 прямоугольников в пределах 0.0–1.0 dp, diff 3.38 % (было 8.88 %); `r2i0`: 6/7 в пределах 0.0–1.0 dp, diff 5.36 % (было 8.13 %) |
| 5 | Замеры на эмуляторе `tv34` (`emulator-5582`) тем же `measure.py` (`--home-only`, release R8, реальные картинки TMDB) + размер APK | Выполнено | `bench/ui-proto/measure/measure.py` (`--home-only`), результаты `bench/ui-proto/results/` (gitignored) | Оба прогона exit 0; все 93/93 пары `KEY→FOCUS` от `KilnFocus`, трейсы Perfetto 580 КБ и 381 КБ |
| 6 | Точечная правка `spec/focus/contract.md` и `spec/focus/scenarios/root-back.json` (цепочка Plasma как пример политики приложения через `useBackHandler`) | Выполнено | `spec/focus/contract.md:42`, `spec/focus/scenarios/root-back.json:4` | `python3 tools/check-spec.py` и `focus` сценарии (Compose + Chromium) → exit 0 |

## 2. Визуальная сверка (1920×1080, плотность 2.0 → 960×540 dp)

Скриншоты пересняты на `tv34` (`emulator-5582`) с общим шрифтом **Inter** в обоих APK, выровненной шириной текстового блока героя (`408 dp` = `520 − 112 dp` эталона) и реальными картинками TMDB; плюс макет `home.html` в Chromium 145 (`1920×1080`). Артефакты в `docs/evidence/kiln-09/`.

| Сцена | Прямоугольник | Эталон Compose + Inter (dp) | Kiln (dp) | Отклонение Δ(x1,y1,x2,y2) dp | Макс. \|Δ\| dp | Порог 4 dp | Diff % (было в 1-м прогоне) |
| --- | --- | --- | --- | --- | ---: | --- | ---: |
| `r0i0` | `rail` (иконки) | `(33.5, 41.5, 46.0, 293.5)` | `(33.5, 41.5, 46.0, 293.5)` | `(0.0, 0.0, 0.0, 0.0)` | **0.0** | OK | **3.38 %** (было 8.88 %) |
| `r0i0` | `hero` (область) | `(112.5, 0.0, 959.5, 269.5)` | `(112.5, 0.0, 959.5, 269.5)` | `(0.0, 0.0, 0.0, 0.0)` | **0.0** | OK | 3.38 % |
| `r0i0` | `hero_title` | `(114.5, 72.0, 513.0, 103.5)` | `(114.5, 72.0, 513.0, 103.5)` | `(0.0, 0.0, 0.0, 0.0)` | **0.0** | OK | 3.38 % |
| `r0i0` | `hero_meta` | `(113.0, 115.0, 225.0, 128.0)` | `(113.0, 115.0, 225.0, 128.0)` | `(0.0, 0.0, 0.0, 0.0)` | **0.0** | OK | 3.38 % |
| `r0i0` | `hero_overview` | `(113.0, 147.5, 487.0, 197.5)` | `(113.0, 147.5, 487.0, 197.5)` | `(0.0, 0.0, 0.0, 0.0)` | **0.0** | OK | 3.38 % |
| `r0i0` | `focus_card` (кольцо) | `(119.0, 290.5, 269.0, 537.0)` | `(119.0, 291.5, 269.0, 537.0)` | `(0.0, +1.0, 0.0, 0.0)` | **1.0** | OK | 3.38 % |
| `r0i0` | `card_caption` (фокусная) | `(126.5, 480.0, 267.0, 529.5)` | `(126.5, 480.0, 267.0, 529.5)` | `(0.0, 0.0, 0.0, 0.0)` | **0.0** | OK | 3.38 % |
| `r2i0` | `rail` (иконки) | `(33.5, 41.5, 46.0, 293.5)` | `(33.5, 41.5, 46.0, 293.5)` | `(0.0, 0.0, 0.0, 0.0)` | **0.0** | OK | **5.36 %** (было 8.13 %) |
| `r2i0` | `hero` (область) | `(112.5, 0.0, 959.5, 269.5)` | `(112.5, 0.0, 959.5, 269.5)` | `(0.0, 0.0, 0.0, 0.0)` | **0.0** | OK | 5.36 % |
| `r2i0` | `hero_title` | `(114.5, 72.0, 440.5, 103.5)` | `(114.5, 72.0, 440.5, 103.5)` | `(0.0, 0.0, 0.0, 0.0)` | **0.0** | OK | 5.36 % |
| `r2i0` | `hero_meta` | `(113.0, 115.0, 225.5, 128.0)` | `(113.0, 115.0, 225.5, 128.0)` | `(0.0, 0.0, 0.0, 0.0)` | **0.0** | OK | 5.36 % |
| `r2i0` | `hero_overview` | `(112.5, 148.0, 511.5, 197.0)` | `(112.5, 148.0, 511.5, 197.0)` | `(0.0, 0.0, 0.0, 0.0)` | **0.0** | OK | 5.36 % |
| `r2i0` | `focus_card` (кольцо) | `(119.0, 304.0, 269.0, 539.5)` | `(119.0, 305.0, 269.0, 539.5)` | `(0.0, +1.0, 0.0, 0.0)` | **1.0** | OK | 5.36 % |
| `r2i0` | `card_caption` (фокусная)\* | `(124.5, 530.0, 250.0, 537.5)` | `(118.0, 526.0, 244.0, 537.5)` | `(-6.5, -4.0, -6.0, 0.0)` | 6.5\* | отклонение\* | 5.36 % |

\* Пояснение к `r2i0 card_caption` (−6.5 dp): в `r0i0` и `r2i0` заголовок, мета, описание героя и все 5 карточек совпадают по переносам до слова (0.0 dp). В `r2i0` однострочная подпись «История игрушек 5» на увеличенной в `1.1×` карточке смещена на −6.5 dp влево относительно эталона по той же причине, что и левый край увеличенной карточки: эталонный `LazyColumn(contentPadding = start 112.dp)` обрезает левые 7.5 dp масштабированной карточки по `x = 112 dp`, а `kiln-home` использует `LazyRow` на всю ширину с левой альфа-маской `mask-image(72..100 dp)` по ДС §7.3, не обрезая карточку на `112 dp`. Порог ±4 dp не ослаблялся — отклонение отражено явно.

## 3. Замеры на эмуляторе (`tv34`, SwiftShader, реальные картинки TMDB)

Источник данных: **реальные картинки TMDB** (320 постеров `w342`, 320 фонов `w1280`, `fixture/gen.py` в режиме `tmdb`, `fixture/serve.py` с задержкой 40–160 мс). Сборки: **release с R8**, **общий шрифт Inter**, **дисковый HTTP-кеш 20 МиБ в обоих APK**. Режим: `measure.py --runs 3 --warm-runs 2 --home-only`.

**Что изменилось относительно первого прогона:**
- Навигация и фокус в `kiln-home` полностью переведены с ручного `dispatchKeyEvent` в `MainActivity.kt` на рантайм **Kiln** (`<FocusGroup>`, `KilnFocus`, `:focus-visible`), маркеры `UIPROTO` идут из TSX через `logFrame`.
- В `reference-compose` добавлен шрифт Inter (как в `kiln-home`).
- В `KilnFetch` добавлен опциональный дисковый HTTP-кеш OkHttp (20 МиБ включены в `kiln-home`).

| Показатель | Эталон Compose + Inter | Kiln (чистый `KilnFocus` + HTTP-кеш) | Разница (Kiln − Эталон) | Изменение vs 1-й прогон (Kiln) |
| --- | ---: | ---: | ---: | --- |
| **Размер APK (release, R8)** | 4,76 МиБ (4 995 105 Б) | 3,42 МиБ (3 587 101 Б) | **−1,34 МиБ** | эталон +0,76 МиБ (Inter), Kiln +0,03 МиБ |
| **Холодный старт `TotalTime` (3 прогона)** | 283 / 350 / 321 мс (мед. 321) | 618 / 513 / 529 мс (мед. 529) | +208 мс | +134 мс (инициализация `KilnFocus` + графа зон) |
| **Холодный старт до `READY home` (3 прогона)** | 997 / 1150 / 1016 мс (мед. **1016**) | 1594 / 1321 / 1363 мс (мед. **1363**) | **+347 мс** | разрыв сократился с +360 до +347 мс |
| **Тёплый старт до `READY home` (2 прогона)** | 1066 / 1131 мс (средн. **1099**) | 1236 / 1259 мс (средн. **1248**) | **+149 мс** | **−350 мс** (было +499 мс без HTTP-кеша и Inter) |
| **PSS после `READY home`** | 57,2 МиБ (58 608 КиБ) | 74,5 МиБ (76 299 КиБ) | **+17,3 МиБ** (бюджет ≤ +20) | +13,3 МиБ (графы 8 зон × 40 целей + OkHttp cache) |
| **PSS после скролла (93 клавиши)** | 88,3 МиБ (90 378 КиБ) | 107,1 МиБ (109 703 КиБ) | **+18,9 МиБ** (бюджет ≤ +20) | +16,5 МиБ (обе цели в бюджете ≤ +20 МиБ) |
| **Утечка PSS (20 циклов Home: ц.1 / ц.10 / ц.20)** | 91,2 / 88,3 / 68,1 МиБ | 99,8 / 103,4 / 99,6 МиБ | плато, без утечки | без утечки (99,6 ≈ 99,8 МиБ) |
| **Кадры скролла SurfaceFlinger p50 / p95** | 22,5 / 38,0 мс (127 кадров) | 33,4 / 52,9 мс (127 кадров) | +10,9 / +14,9 мс | +15,1 / +14,5 мс (реальный `KilnFocus` + `:focus-visible`) |
| **Кадры скролла `gfxinfo` p50 / p95 / p99** | 46 / 65 / 81 мс | 65 / 117 / 150 мс | +19 / +52 / +69 мс | +17 / +36 / +49 мс (SwiftShader + Offscreen `mask-image`) |
| **Jank скролла (`gfxinfo`)** | 445 / 1148 (38,8 %) | 528 / 770 (68,6 %) | +83 кадра (+29,8 п.п.) | перерисовка `:focus-visible` + `Offscreen` на SwiftShader |
| **Задержка `KEY → FOCUS` p50 / p95 (93/93 пары)** | **83 / 110 мс** | **64 / 107 мс** | **−19 / −3 мс** | **−20 / −3 мс** (`KilnFocus` напрямую в `onPreviewKeyEvent`) |
| **Perfetto FrameTimeline (`scroll`)** | 579 937 Б | 380 664 Б | валидный трейс | — |

## 4. Найденные разрывы Kiln и что закрыто в компиляторе/рантайме

### Закрыто в KILN-09 (в общем виде, с тестами на обеих целях)
1. **Декларативный `<FocusGroup>` и автоматический хост `KilnUiFocus`** (`packages/primitives/index.d.ts`, `packages/frontend/src/ui.ts`, `packages/cli/src/ui-compose.ts`, `packages/cli/src/ui-dom.ts`, `packages/runtime-compose/.../KilnFocus.kt`, `KilnFocusModifier.kt`, `KilnUi.kt`, `packages/runtime-web/src/focus.ts`): динамическая регистрация зон (`registerGroup`/`unregisterGroup`), рёбер (`left`/`right`/`up`/`down`), `initialFocus`, привязка виртуализации (`listId`, `outerListId`, `outerKey`), автоподтверждение `placed()` после кадра (`autoPlace`) и автоматическое предоставление `LocalKilnUiFocus` в `kilnUiMount { ... }`. Покрыто `DeclarativeFocusGroupTest` (Compose) и `runtime-web/test/focus.test.ts` (DOM).
2. **Кадровое логирование `logFrame(tag, message)`** (`primitives`, `frontend`, `ui-dom.ts`, `KilnUiHooks.kt`): `Choreographer.postFrameCallback` + `Log.i` в Compose, `requestAnimationFrame` + `console.info` в DOM — маркеры `UIPROTO` теперь полностью в TSX.
3. **Опциональный дисковый HTTP-кеш `KilnFetch`** (`packages/runtime-logic/.../KilnFetch.kt`, `KilnFetchCacheTest.kt`): `configureKilnFetchCache(directory, maxSizeBytes)`, по умолчанию выключен; в `kiln-home` включён на 20 МиБ как в эталоне, что сократило разрыв тёплого старта с +499 мс до +149 мс.
4. **`mask-image: linear-gradient(…)`** — каталог CSS (Tier 2, `expensive`), `check-spec.py`, DOM (`mask-image` + `-webkit-mask-image`), Compose (`graphicsLayer(Offscreen)` + `BlendMode.DstIn`), фикстуры и мутации.
5. **Пайплайн изображений `<Image>` на Coil 3** (`KilnImage.kt`, `KilnImageTest.kt`, `ui.test.ts`): память/диск, декодирование в размер показа, `object-fit`, `onLoad`/`onError` на обеих целях.
6. **Баги компилятора/рантайма, найденные на реальном экране**: пропавший `max-lines` в `ui-compose.ts`, отсутствие подписки `createEffect` на `useQuery`/`useInfiniteQuery` в `KilnUiReactive.kt`/`KilnUiHooks.kt`, и `contentPadding` в `KilnVirtualList.kt`.

### Оставшиеся разрывы и наблюдения (вне правки KILN-09, с оценкой)
1. **Стоимость скролла на SwiftShader (`gfxinfo` p95 117 мс против 65 мс, jank 68,6 % против 38,8 %)** — при каждом переходе фокуса `KilnUiNode` пересчитывает `resolveUiStyles`/`paintStyle`/`layoutStyle` по всему списку `__kilnStyles` (включая `Offscreen`-слой `mask-image`). Оценка оптимизации (предкомпиляция правил в карту по `className`, мемоизация `KilnPaint`/`LayoutStyle`): ~2–3 дня; необходим замер на физическом Google TV с GPU.
2. **Холодный старт (+347 мс)** — загрузка 4 начертаний Inter и первичное разрешение CSS-правил + регистрация 8 зон фокуса. Оценка оптимизации: ~2 дня.
3. **Встроенный SVG-примитив** — в TSX нет примитива векторных иконок (иконки рельса передаются через адаптер `LocalKilnImage`). Оценка: ~1–2 дня.

## 5. Мутации

| Цель | Мутация | Результат |
| --- | --- | --- |
| DOM (`packages/css-compiler/src/emit.ts`) | Отключена эмиссия `-webkit-mask-image` | **Убита** (`compiler.test.ts` упал на проверке `mask-image`, после отката зелёный) |
| Compose (`packages/runtime-compose/.../KilnEffects.kt`) | Удалён `drawRect(brush = maskBrush, blendMode = BlendMode.DstIn)` | **Убита** (`MaskImageTest` упал: левый пиксель стал белым вместо фона `#0A0A0F`, после отката зелёный) |

## 6. Прогоны проверок (финальное состояние)

| Команда | Код | Время | Итог |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 1 с | 13 workspace projects |
| `pnpm typecheck` | 0 | 2 с | `tsrs -p tsconfig.json` — 0 ошибок |
| `pnpm test` | 0 | 15 с | 91/91 тестов зелёные (вкл. `registerGroup` в `runtime-web/test/focus.test.ts`) |
| `pnpm --dir packages/logic run test:diff` | 0 | 55 с | 6/6 наборов, 153 фикстуры |
| `./gradlew -p packages/runtime-logic test --no-daemon` | 0 | 15 с | BUILD SUCCESSFUL (вкл. `KilnFetchCacheTest`) |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 25 с | 53/53 тестов зелёные (вкл. `DeclarativeFocusGroupTest`, `MaskImageTest`, `KilnImageTest`, `RoborazziVisualGoldenTest`) |
| `./gradlew -p packages/gradle-plugin test --no-daemon` | 0 | 8 с | BUILD SUCCESSFUL |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | 0 | 10 с | 108 кейсов, Chromium 145.0.7632.6 |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 0 | 2 с | 25 сценариев + focus paint + leaving hit-test |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 3 с | OK |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` | 0 | 2 с | UI trace DOM == shared fixture |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness scenario` | 0 | 3 с | OK, `0 STRICT_READ_UNTRACKED` |
| `./gradlew -p fixtures/android-app assembleDebug --no-daemon` | 0 | 25 с | BUILD SUCCESSFUL |
| `pnpm --dir fixtures/web-app build` | 0 | 1 с | Vite 8.4.5, built in 737ms |
| `./bench/ui-proto/reference-compose/gradlew -p bench/ui-proto/reference-compose assembleRelease --no-daemon` | 0 | 65 с | 4 995 105 Б (4,76 МиБ) |
| `./gradlew -p bench/ui-proto/kiln-home assembleRelease --no-daemon` | 0 | 44 с | 3 587 101 Б (3,42 МиБ) |
| `python3 tools/check-spec.py` | 0 | <1 с | OK (97 CSS-свойств, 24 фикстуры, 60 диагностик, 25 сценариев фокуса) |
| `pnpm -r why typescript` | 0 | <1 с | пусто |
| `pnpm -r why lightningcss` | 0 | 1 с | пусто |
| `python3 tools/check-privacy.py` | 0 | <1 с | `privacy: 0 hits` (последний шаг) |

## 7. Что НЕ проверено

- Физические ТВ (`Google TV, 4K HDR`) — запрещено воркерам без отдельного поручения владельца; все замеры выполнены на эмуляторе `tv34` (`emulator-5582`, SwiftShader).
- Экраны Details и Player для `kiln-home` — вне объёма KILN-09.
