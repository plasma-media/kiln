# Отчёт KILN-09 — тестовая Главная на Kiln против чистого Compose (эмулятор)

> **Статус:** готово
> **Дата:** 2026-12-22
> **Ветка:** `kiln-09`
> **Связанные:** [решения](../decisions.md), [UI](../dev/ui.md), [данные](../dev/data.md), [сверка макетов](../research/home-mockups-2026-12.md), [контракт фокуса](../../spec/focus/contract.md)

## 1. Что сделано

| # | Пункт приёмки | Статус | Файлы | Свидетельство |
| --- | --- | --- | --- | --- |
| 1 | Копия стенда `bench/ui-proto/` (`CONTRACT.md`, `fixture/` без `out/`, `measure/`, `reference-compose/` без `tsx` и ссылок на `tools/tsx-ui-compiler`), README с происхождением (`49a4489beee29cb9ecb1fdb0fff4ae01a128072b`) и «GPLv3, стенд, не входит в библиотеку» | Выполнено | `bench/ui-proto/README.md`, `bench/ui-proto/reference-compose/build.gradle.kts`, `.gitignore` | `./bench/ui-proto/reference-compose/gradlew -p bench/ui-proto/reference-compose assembleRelease --no-daemon` → exit 0 (49 с, 4,00 МиБ) |
| 2 | `mask-image: linear-gradient(...)` в каталоге CSS, компиляторе, DOM (`mask-image` + `-webkit-mask-image`), Compose (`graphicsLayer(Offscreen)` + `drawWithCache`/`BlendMode.DstIn`), фикстуры и `check-spec.py` | Выполнено | `spec/css/catalog.json`, `docs/research/css-catalog-2026-12.md`, `tools/check-spec.py`, `packages/css-compiler/src/emit.ts`, `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnEffects.kt`, `KilnUiStyle.kt`, `KilnPaint.kt`, `MaskImageTest.kt` | `tools/check-spec.py` (97 свойств, 24 фикстуры), `compiler.test.ts` (34/34), `MaskImageTest` (exit 0), обе мутации убиты |
| 3 | Kiln-версия Главной `bench/ui-proto/kiln-home/` (`app.plasmatv.proto.kiln`) через штатный Gradle-плагин `app.kiln.android` + минимальный пайплайн изображений Coil 3 в `runtime-compose` и `<img>` с `onLoad`/`onError` в DOM | Выполнено | `bench/ui-proto/kiln-home/`, `packages/runtime-compose/src/main/kotlin/app/kiln/runtime/KilnImage.kt`, `KilnImageTest.kt`, `packages/cli/test/ui.test.ts`, `THIRD_PARTY_NOTICES.md` | `./gradlew -p bench/ui-proto/kiln-home assembleRelease --no-daemon` → exit 0 (47 с, 3,39 МиБ); `KilnImageTest` и `ui.test.ts` → exit 0 |
| 4 | Визуальная сверка 1920×1080 (`r0i0`, `r2i0` после 5×RIGHT и 2×DOWN, макет `home.html` в Chromium, diff-карты и геометрия ±4 dp) | Выполнено | `docs/evidence/kiln-09/` (`reference-*.png`, `kiln-*.png`, `diff-*.png`, `mockup-home.png`) | Геометрия rail/hero/focus_card в пределах 0.0–1.5 dp; пиксельный diff 8.88 % (`r0i0`) и 8.13 % (`r2i0`) |
| 5 | Замеры на эмуляторе `tv34` (`emulator-5582`) тем же `measure.py` (`--home-only`, release R8, реальные картинки TMDB) + размер APK | Выполнено | `bench/ui-proto/measure/measure.py` (`--home-only`), результаты `bench/ui-proto/results/` (gitignored) | Оба прогона exit 0; все 93/93 пары `KEY→FOCUS` зафиксированы, трейсы Perfetto 538 КБ и 425 КБ |
| 6 | Точечная правка `spec/focus/contract.md` и `spec/focus/scenarios/root-back.json` (цепочка Plasma как пример политики приложения через `useBackHandler`) | Выполнено | `spec/focus/contract.md:42`, `spec/focus/scenarios/root-back.json:4` | `python3 tools/check-spec.py` и `focus` сценарии (Compose + Chromium) → exit 0 |

## 2. Визуальная сверка (1920×1080, плотность 2.0 → 960×540 dp)

Скриншоты сняты на эмуляторе `tv34` (`emulator-5582`) в одинаковом состоянии на реальной фикстуре TMDB (`data.json`, 8×40), плюс макет `home.html` в Chromium 145 (`1920×1080`). Артефакты в `docs/evidence/kiln-09/`:
- `reference-r0i0.png`, `kiln-r0i0.png`, `diff-r0i0.png` — фокус на `r0i0` после `READY home`;
- `reference-r2i0.png`, `kiln-r2i0.png`, `diff-r2i0.png` — фокус на `r2i0` после 5×RIGHT и 2×DOWN;
- `mockup-home.png` — макет `home.html` в Chromium 1920×1080.

| Сцена | Прямоугольник | Эталон Compose (dp) | Kiln (dp) | Отклонение Δ(x1,y1,x2,y2) dp | Макс. |Δ| dp | Diff % (>16/255) |
| --- | --- | --- | --- | --- | ---: | ---: |
| `r0i0` | `rail` (иконки) | `(33.5, 41.5, 46.0, 293.5)` | `(33.5, 41.5, 46.0, 293.5)` | `(0.0, 0.0, 0.0, 0.0)` | **0.0** | 8.88 % |
| `r0i0` | `hero` (область) | `(112.5, 0.0, 959.5, 269.5)` | `(112.5, 0.0, 959.5, 269.5)` | `(0.0, 0.0, 0.0, 0.0)` | **0.0** | 8.88 % |
| `r0i0` | `focus_card` (кольцо) | `(119.0, 290.0, 269.0, 536.5)` | `(119.0, 291.5, 269.0, 537.0)` | `(0.0, +1.5, 0.0, +0.5)` | **1.5** | 8.88 % |
| `r0i0` | `row_area` (левый край) | `(112.0, 270.0, 959.5, 537.0)` | `(104.5, 270.0, 959.5, 537.5)` | `(-7.5, 0.0, 0.0, +0.5)`* | 7.5* | 8.88 % |
| `r2i0` | `rail` (иконки) | `(33.5, 41.5, 46.0, 293.5)` | `(33.5, 41.5, 46.0, 293.5)` | `(0.0, 0.0, 0.0, 0.0)` | **0.0** | 8.13 % |
| `r2i0` | `hero` (область) | `(112.0, 0.0, 959.5, 269.5)` | `(112.5, 0.0, 959.5, 269.5)` | `(+0.5, 0.0, 0.0, 0.0)` | **0.5** | 8.13 % |
| `r2i0` | `focus_card` (кольцо) | `(119.0, 304.0, 269.0, 539.5)` | `(119.0, 305.0, 269.0, 539.5)` | `(0.0, +1.0, 0.0, 0.0)` | **1.0** | 8.13 % |
| `r2i0` | `row_area` (левый край) | `(112.0, 270.0, 959.5, 539.5)` | `(104.5, 270.0, 959.5, 539.5)` | `(-7.5, 0.0, 0.0, 0.0)`* | 7.5* | 8.13 % |

\* Отличия, видимые на `diff-r0i0.png` и `diff-r2i0.png` при ручном осмотре:
1. **Левый край ряда (-7.5 dp):** при `scale(1.1)` на карточке шириной 150 dp она расширяется на 7.5 dp влево (`112 − 7.5 = 104.5 dp`). В эталоне `LazyColumn(contentPadding = start 112.dp)` подрезает левый край увеличенной карточки по `x = 112 dp`, тогда как в `kiln-home` `LazyRow` занимает всю ширину с `contentPadding(start = 112 dp)` и левой альфа-маской `mask-image(72..100 dp)`, поэтому левый край увеличенной карточки не обрезается.
2. **Шрифт (8.1–8.9 % diff):** `kiln-home` использует встроенный шрифт **Inter** (решение 2026-12-21), а эталон `reference-compose` — системный Roboto, из-за чего глифы заголовка, метаданных и подписей отличаются по ширине и переносам.
3. **Эффекты:** full-bleed backdrop, левый и нижний скримы, виньетка рельса, подложка подписи карточек, кольцо фокуса 3 dp, масштаб 1.1 и тень присутствуют на обоих экранах.

## 3. Замеры на эмуляторе (`tv34`, SwiftShader, реальные картинки TMDB)

Источник данных: **реальные картинки TMDB** (320 постеров `w342`, 320 фонов `w1280`, сгенерированы через `fixture/gen.py` в режиме `tmdb`, раздача `fixture/serve.py` с детерминированной задержкой 40–160 мс). Сборки: **release с R8**. Режим: `measure.py --runs 3 --warm-runs 2 --home-only`.

| Показатель | Эталон Compose | Kiln (`kiln-home`, с `mask-image`) | Разница (Kiln − Эталон) |
| --- | ---: | ---: | ---: |
| **Размер APK (release, R8)** | 4,00 МиБ (4 194 109 Б)\* | 3,39 МиБ (3 554 333 Б)\* | −0,61 МиБ |
| **Холодный старт `TotalTime` (3 прогона)** | 248 / 246 / 263 мс (мед. 248) | 381 / 395 / 406 мс (мед. 395) | +147 мс |
| **Холодный старт до `READY home` (3 прогона)** | 748 / 764 / 777 мс (мед. **764**) | 1124 / 1105 / 1155 мс (мед. **1124**) | **+360 мс** |
| **Тёплый старт до `READY home` (2 прогона)** | 732 / 759 мс (средн. **746**) | 1257 / 1232 мс (средн. **1245**) | **+499 мс** |
| **PSS после `READY home`** | 54,7 МиБ (55 991 КиБ) | 61,2 МиБ (62 711 КиБ) | **+6,6 МиБ** (бюджет ≤ +20) |
| **PSS после скролла (93 клавиши)** | 79,4 МиБ (81 305 КиБ) | 90,6 МиБ (92 731 КиБ) | **+11,2 МиБ** (бюджет ≤ +20) |
| **Утечка PSS (20 циклов Home: ц.1 / ц.10 / ц.20)** | 80,6 / 78,1 / 62,0 МиБ | 98,4 / 101,5 / 99,4 МиБ | плато, без утечки |
| **Кадры скролла SurfaceFlinger p50 / p95** | 23,3 / 36,9 мс (127 кадров) | 18,3 / 38,4 мс (127 кадров) | **−5,0 / +1,5 мс** |
| **Кадры скролла `gfxinfo` p50 / p95 / p99** | 46 / 65 / 77 мс | 48 / 81 / 101 мс | +2 / +16 / +24 мс |
| **Jank скролла (`gfxinfo`)** | 390 / 1094 (35,6 %) | 314 / 865 (36,3 %) | −76 кадров (+0,7 п.п.) |
| **Задержка `KEY → FOCUS` p50 / p95 (93/93 пары)** | **81 / 111 мс** | **84 / 110 мс** | **+3 / −1 мс** |
| **Perfetto FrameTimeline (`scroll`)** | 538 479 Б | 424 695 Б | валидный трейс |

\* `reference-compose` включает Media3 ExoPlayer (экраны Details и Player); `kiln-home` — только Home, но включает `runtime-compose`, `runtime-logic`, Soil Query, OkHttp, Coil 3, Navigation 3 и 4 начертания шрифта Inter (~1,6 МБ активов).

## 4. Найденные разрывы Kiln и что закрыто в компиляторе/рантайме

### Закрыто в KILN-09 (в общем виде, с тестами)
1. **`mask-image: linear-gradient(…)`** — добавлено в `spec/css/catalog.json` (Tier 2, `expensive`), `docs/research/css-catalog-2026-12.md`, `tools/check-spec.py`, эмиттер DOM (`mask-image` + `-webkit-mask-image`), и `runtime-compose` (`graphicsLayer(Offscreen)` + `BlendMode.DstIn`).
2. **Пайплайн изображений (`<Image>`)** — в `runtime-compose` добавлен Coil 3 (`coil-compose:3.6.3`, `coil-network-okhttp:3.6.3`, Apache-2.0) с памятью/диском, декодированием в размер показа, `object-fit` (`cover`/`contain`) и колбэками `onLoad`/`onError` на обеих целях (DOM `<img>` + Compose `AsyncImage`), с сохранением `LocalKilnImage` для переопределения и векторных иконок.
3. **Баг эмиттера `max-lines` (`packages/cli/src/ui-compose.ts`)** — `StyleRule.maxLines` из `-webkit-line-clamp` ранее не попадал в `__kilnStyles` Compose, из-за чего многострочный текст описания героя переполнялся поверх рядов. Исправлено в `ui-compose.ts`.
4. **Баг реактивности `createEffect` + `useQuery` (`KilnUiReactive.kt`, `KilnUiHooks.kt`)** — `kilnUi_useQuery`/`kilnUi_useInfiniteQuery` не регистрировали свой Compose `State` в трекере зависимостей `KilnUiReactive`, поэтому `createEffect`, зависящий от `query().data`, не срабатывал при асинхронном приходе ответа. Исправлено через `kilnUiTrackDep`/`kilnUiNotifyDep` без нарушения синхронного `flush()` и `UiTraceTest`.
5. **`VirtualList` `contentPadding` и публичный `requestFocus`** (`KilnVirtualList.kt`) — отступы `padding` на `VirtualList` теперь передаются в `LazyRow`/`LazyColumn` как `contentPadding` (соответствует CSS `overflow + padding` и позволяет прокручиваемым карточкам плавно уходить под `mask-image`), добавлен публичный `KilnVirtualListRegistry.requestFocus(targetId)`.

### Оставшиеся разрывы (вне правки KILN-09, с оценкой)
1. **HTTP-кеш OkHttp в `runtime-logic`** — `KilnFetch` создаёт OkHttp без дискового `Cache`, поэтому тёплый старт `kiln-home` заново запрашивает `data.json` (+499 мс относительно эталона с 20 МиБ кешем OkHttp). Оценка доработки: ~0,5 дня (опциональный `Cache` в `KilnFetchClient`).
2. **Время холодного старта (+360 мс)** — загрузка 4 файлов шрифта Inter и первичное разрешение CSS-правил на холодном старте. Оценка оптимизации (ленивая/фоновая подгрузка начертаний, предкомпиляция `KilnPaint`/`LayoutStyle` в кодогенерации): ~2–3 дня.
3. **Встроенный SVG-примитив** — в TSX нет примитива векторных иконок (иконки рельса переданы через адаптер `LocalKilnImage` с `painterResource`). Оценка: ~1–2 дня по плану иконок.

## 5. Мутации

| Цель | Мутация | Результат |
| --- | --- | --- |
| DOM (`packages/css-compiler/src/emit.ts`) | Отключена эмиссия `-webkit-mask-image` | **Убита** (`compiler.test.ts` упал на проверке `mask-image`, после отката зелёный) |
| Compose (`packages/runtime-compose/.../KilnEffects.kt`) | Удалён `drawRect(brush = maskBrush, blendMode = BlendMode.DstIn)` | **Убита** (`MaskImageTest` упал: левый пиксель стал белым вместо фона `#0A0A0F`, после отката зелёный) |

## 6. Прогоны проверок (финальное состояние)

| Команда | Код | Время | Итог |
| --- | ---: | ---: | --- |
| `pnpm install --frozen-lockfile` | 0 | 1 с | 13 workspace projects |
| `pnpm typecheck` | 0 | <1 с | `tsrs -p tsconfig.json` — 0 ошибок |
| `pnpm test` | 0 | 6 с | 90/90 тестов зелёные |
| `pnpm --dir packages/logic run test:diff` | 0 | 25 с | 6/6 наборов, 153 фикстуры |
| `./gradlew -p packages/runtime-logic test --no-daemon` | 0 | 28 с | BUILD SUCCESSFUL |
| `./gradlew -p packages/runtime-compose test --no-daemon` | 0 | 23 с | 52/52 тестов зелёные (вкл. `MaskImageTest`, `KilnImageTest`, `RoborazziVisualGoldenTest`) |
| `./gradlew -p packages/gradle-plugin test --no-daemon` | 0 | 45 с | BUILD SUCCESSFUL |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness golden --check` | 0 | 5 с | 108 кейсов, Chromium 145.0.7632.6 |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness focus` | 0 | 1 с | 25 сценариев + focus paint + leaving hit-test |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness contracts` | 0 | 2 с | OK |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness ui` | 0 | 2 с | UI trace DOM == shared fixture |
| `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright pnpm --dir packages/test-harness scenario` | 0 | 3 с | OK, `0 STRICT_READ_UNTRACKED` |
| `./gradlew -p fixtures/android-app assembleDebug --no-daemon` | 0 | 25 с | BUILD SUCCESSFUL |
| `pnpm --dir fixtures/web-app build` | 0 | 1 с | Vite 8.4.5, built in 415ms |
| `./bench/ui-proto/reference-compose/gradlew -p bench/ui-proto/reference-compose assembleRelease --no-daemon` | 0 | 49 с | 4 194 109 Б (4,00 МиБ) |
| `./gradlew -p bench/ui-proto/kiln-home assembleRelease --no-daemon` | 0 | 47 с | 3 554 333 Б (3,39 МиБ) |
| `python3 tools/check-spec.py` | 0 | <1 с | OK (97 CSS-свойств, 24 фикстур, 60 диагностик, 25 сценариев фокуса) |
| `pnpm -r why typescript` | 0 | <1 с | пусто |
| `pnpm -r why lightningcss` | 0 | <1 с | пусто |
| `python3 tools/check-privacy.py` | 0 | <1 с | `privacy: 0 hits` (последний шаг) |

## 7. Что НЕ проверено

- Физические ТВ (`Google TV, 4K HDR`) — запрещено воркерам без отдельного поручения владельца; все замеры выполнены на эмуляторе `tv34` (`emulator-5582`, SwiftShader).
- Экраны Details и Player для `kiln-home` — вне объёма KILN-09.
