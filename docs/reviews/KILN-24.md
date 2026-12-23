# KILN-24: поведение описывает экран, а не адаптер

> **Цель:** отчёт по задаче KILN-24.
> **Статус:** действует
> **Обновлено:** 2026-12-23
> **Связанные:** [решения](../decisions.md), [расхождения](../dev/compose-differences.md), [CSS](../dev/css.md), [KILN-23](KILN-23.md)

## 0. Требует решения или внимания координатора

1. **`COLLAPSE_DELAY` в экране Plasma: 300 → 450 мс** (`Home.tsx:42`). Со `smooth` на вебе браузер сам задаёт длительность прокрутки (≈350 мс против ≈224 мс в Compose); при 300 мс «три вправо» давали перелёт и возврат (90 → 107 px). Видно на обеих целях: старая карточка сужается на 150 мс позже. Откат — одна константа.
2. **Постановка пункта 6 не совпала с Solid 2.0.6.** Проверено прямым запуском prod-сборки: `apply` вызывается при каждом пересчёте `compute`, даже с тем же значением. Отличие было в другом: Solid не пересчитывает `compute`, если memo вернул то же значение, а Compose смотрел на сигналы под memo. Сделано «как в Solid» по факту.
3. **Плавные постеры из кэша.** Карточка, созданная заново, проявляется 150 мс даже из кэша памяти (раньше в Compose Coil такое не проявлял, в вебе проявления не было вовсе). Экран не знает, была ли картинка в кэше.

## 1. Что сделано

| Пункт | Итог | Где | Свидетельство |
| --- | --- | --- | --- |
| 1. Картинки не проявляются сами | сделано | `KilnImage.kt:44`, `KilnPaintCover.kt:98,313`: убраны `crossfade` и `fade`, `onLoad` один раз на `src` | `KilnImageTest`, `KilnPaintCoverTest`, `behaviour.mjs` `pictures`. На старом коде падали 6 из 12 |
| 2. `scroll-behavior` | сделано | каталог, `KCSS0020`/`KCSS0021`; `KilnFocusScroll.kt` (`KilnScroller`, `kilnInstantReveal`, `kilnScroll`); `scroll-snap.ts:49` (`smoothTo`); «Назад» — `kilnInstantly` | `CompiledBehaviourTest`, `behaviour.mjs` `scroll`, `restore`; `conformance/scroll.cases.json` → `behavior` |
| 3. «Уменьшить анимацию» | сделано | `KilnMotionV2.kt:61` (`kilnAtFullMotion`); рантайм читает настройку только для `@media` | `CompiledReducedMotionTest` (на старом коде падал), `behaviour.mjs` `reducedMotion` |
| 4. `:leaving` на вебе | сделано | время — `core/style/model.ts:155`, `core/parse/ui.ts:87`; веб — `targets/web/emit/ui.ts:84,112` (`dom/ui-presence.tsx`, только для `<Show>` с `:leaving`); Compose — `kilnShowValue`, `KilnRuntimeV2.kt:814` | `behaviour.mjs` `leaving`: на старом эмиттере элемент исчезал сразу; `leavingStaysForItsTransition` |
| 5. Конец ряда, веб | сделано | `VirtualList` пишет позицию только относительно (`targets/web/emit/ui.ts:366,592`) | `plasma-row.mjs`: «одно направление» для двух случаев и правый край; на `VirtualList` из `main` все три падают |
| 5. Конец ряда, Compose | сделано | `KilnFocusScroll.kt:197,306` (`keepTrailingEdge`) | `growthAtTheRightEdge`: каждый кадр ≤ 918 px (было до 989, 12 кадров) |
| 6. `createEffect` | сделано, см. §0.2 | `KilnUiReactive.kt:48,278` (прямые чтения), `useTvMode`, `useWindowClass`, `useQuery`; cleanup из `compute` раньше cleanup из `apply` | `effectAppliesNewValuesOnly`, `behaviour.mjs` `effects` |
| Экран Plasma | сделано | `scroll-behavior: smooth` у `.rowsList`, `.rowItems`; постеры: сигнал в карточке и `opacity` 150 мс; баннер не менялся | `aLoadedPosterComposesItsCardOnly`: при поздней загрузке постера пересобирается только его карточка |

Баги, найденные по дороге и исправленные:
- Compose: callback-ветка `<Show>` с `:leaving` падала `Required value was null` во время ухода.
- Веб: переход ширины элемента перед якорем давал дрейф позиции до 2 px (браузер округляет каждый кадр) — остаток переносится в следующую поправку.

### Факт о `MotionDurationScale` (пункт 3)
При масштабе анимации 0 часы Compose сами завершают `animateTo` на первом кадре. Рантайм при масштабе ровно 0 ведёт переходы, `@keyframes` и `smooth` с масштабом 1. Цена: вложенные плавные прокрутки в этом режиме идут по очереди; инерция касания по-прежнему завершается сразу. Записано в [расхождениях](../dev/compose-differences.md).

### Изменённый тест
`MotionV2ParityTest`: убраны два утверждения, что `reducedMotion` сам выключает `@keyframes`, — они противоречат решению; фикстуры `reduced` передают `durationMs = null`, как делает правило `@media`.

## 2. Прогоны

| Команда | Код | Время |
| --- | --- | --- |
| `K=$PWD bash .orchestration/checks.sh` на `0ba3585` (после слияния `main` с KILN-27; дальше менялся только этот отчёт) | 0, все 21 шаг с кодом 0 | ≈4 мин |
| `KILN_UPDATE_UI_GOLDENS=1 node --test cli/test/ui.test.ts` (golden после слияния и правки `VirtualList`) | 0, 12/12 | — |

Шаги: install, typecheck, nodetest, h-golden, h-variants, h-focus, h-contracts, h-ui, h-scenario, webapp, rt-logic, rt-compose, gplugin, androidapp, kilnhome, testdiff, plasma, why-ts, why-lcss, spec, privacy. Первый полный прогон упал только на `spec` (свойства не было в таблице каталога и фикстурах) — исправлено, прогон повторён целиком.

**Нестабильность.** `pnpm run ui` пять раз подряд: 4 зелёных, 1 — `page.goto: Timeout 5000ms` в `ui.mjs` на холодном старте Vite (файл не менялся). `plasma-row.mjs` один раз упал, причину вывод не сохранил; следующие 12 запусков (4 и 8) зелёные — считать не исключённой нестабильностью.

## 3. Мутации

| Мутация | Цель | Результат |
| --- | --- | --- |
| `auto` ждёт анимацию | Compose | упал (3 теста) |
| переход без `kilnAtFullMotion` | Compose | упал |
| рост не двигает прокрутку | Compose | упал |
| уходящая ветка читает текущее `when` | Compose | упал |
| эффект не сверяет прямые чтения | Compose | упал |
| `smooth` прыгает сразу | веб | упал |
| уходящее без `inert` | веб | упал |
| уход длится 0 мс | веб | упал |
| уходящее читает текущее `when` | веб | упал |
| `VirtualList` без `anchorShift` | веб | сначала выжила; добавлен `behaviour.mjs` `anchor` — падает (0 → 80 px) |

## 4. Снимок генерации

`base24.json` устарел после KILN-27, поэтому база снята заново с `main` (`74eba01`). Отличается 61 из 447 записей, ошибок сборки нет:
- `Screen_Controls.kt`: `.kilnScroll(horizontal = …)` вместо `horizontalScroll`/`verticalScroll`.
- `Screen_Home.kt` (`basic`, `kiln-home`) и карты: убран аргумент `reducedMotion`, добавлен `smoothScroll`.
- `dom/ui-primitives.tsx`: позиция `VirtualList`, `kilnInstantly`.
- `Screen_Catalog.kt`, `Catalog.tsx`, новый `dom/ui-presence.tsx`: у значка сценария есть `:leaving`.
- `kiln-plasma` (IR, CSS, `Home.tsx`, лог): правки экрана.

## 5. Остальные экраны: где вид изменился

Не правились.
- `bench/ui-proto/kiln-home`: в Compose картинки (баннер, иконки меню) больше не проявляются 150 мс; прокрутка рядов к фокусу стала мгновенной. Это стенд замеров и образец вида.
- `bench/kiln-flex` `Settings`: прокрутка списка в Compose мгновенная.
- `fixtures/basic` `Controls`: то же для `Scroll` и картинки.
- `fixtures/basic/scenario` `Catalog`: прокрутка мгновенная; значок с `:leaving` теперь уходит и на вебе.
- `fixtures/paint-cover`: картинка под затемнением появляется без проявления.
- `conformance`: ожидания перенесены в тесты; других зависимостей не нашёл.

## 6. Что ещё рантайм решает сам (найдено, не чинилось)

| Что | Где | Цель |
| --- | --- | --- |
| `initialFocus` повторяет попытку до 40 кадров | `KilnRuntimeV2.kt:607` | Compose |
| Восстановление после «Назад» ждёт список 2000 мс и фокус 1000 мс | `KilnVirtualList.kt:78,84,97` | Compose |
| Касание: своя инерция с прилипанием у списка со snap | `KilnRuntimeV2.kt` (`rememberSnapFlingBehavior`) | Compose |
| Плавная прокрутка: после 8 неподвижных кадров считается остановившейся и повторяется один раз | `scroll-snap.ts:49-70` | веб |
| Запись сигнала применяется следующим сообщением `Handler` | `KilnUiReactive.kt` | Compose |
| Картинка под затемнением при новом размере декодируется заново (по чтению кода, не измерялось) | `KilnPaintCover.kt` | Compose |
| Стрелки, OK, Escape перехватываются, сдвиг пальца > 8 px отменяет нажатие | `dom-focus.ts`, `KilnFocusModifier.kt` | обе, только с хостом фокуса |

## 7. Не проверено

- Физические ТВ и эмулятор не трогались; всё — Robolectric и headless Chromium 145.
- Длительность `smooth` на движках Tizen/webOS не измерялась; `COLLAPSE_DELAY` может там не хватить.
- Веб: `<Show>` с `:leaving` в приложении с `createDomFocus` — атрибут сохраняется (`dom-focus.ts`), но теста нет. Если уходящий элемент был в фокусе, в скомпилированном вебе фокус уходит на `body`; в Compose его переносит хост фокуса.
- Веб: элементы, добавленные внутрь уходящего содержимого после начала ухода, получают `inert`, но не `data-kiln-leaving`.
- Отдельного визуального сравнения снимками для этой задачи не делалось; положение и размеры проверены числами по кадрам.

## 8. Версии и файлы

Compose 1.13.1, Solid 2.0.6, Chromium 145, Node 26.15.0, pnpm 12.5.1. Изменённые файлы — `git diff --stat main...HEAD` (основное: `targets/compose/runtime/ui`, `targets/web/{emit,runtime}`, `core/{style,parse}`, `conformance/behaviour.mjs`, экран `kiln-plasma`).

APK после финального коммита: `/tmp/k24/kiln.apk`.
