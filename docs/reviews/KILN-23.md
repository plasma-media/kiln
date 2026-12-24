# KILN-23 — ряд не дёргается при уходе с раскрытой карточки

> **Цель:** отчёт исполнителя по задаче KILN-23 (новая постановка: порядок движений описывает экран).
> **Статус:** сдан на приёмку
> **Обновлено:** 2026-12-23
> **Связанные:** [решения](../decisions.md), [расхождения CSS и Compose](../dev/compose-differences.md)

Меняется только экран прототипа (`Home.tsx`, `Home.module.css`). Рантаймы, эмиттеры и `core` не менялись. Первая постановка (ожидание прокрутки в рантайме) отменена владельцем до правок рантайма.

## 1. Что сделано

| Пункт | Статус | Где / чем подтверждено |
| --- | --- | --- |
| `open` — состояние карточки, раскрытие после 1500 мс фокуса | сделано | `bench/ui-proto/kiln-plasma/web/src/screens/Home.tsx` (`PosterCard`) |
| Закрытие только раскрытой, через `COLLAPSE_DELAY` после последней смены фокуса; возврат отменяет | сделано | `threeLeftsEvery100ms`, `returnDuringTheWait`, `plasma-row.mjs` |
| Таймеры с очисткой | сделано | `returnDuringTheWait`, `leavingDuringTheWait`, мутации §4 |
| Пролистнутая карточка не раскрывается | сделано | `threeRightsEvery100ms`, веб «three lefts» |
| Ширины, фон, затемнение, подпись — по одному `open`; задержки 1500 мс из CSS убраны | сделано, с оговоркой §5.1 | `Home.module.css` |
| Фон успевает загрузиться | сделано | слой монтируется при `focused() \|\| open()`, виден только с `.cardOpenLayerShown` |
| `COLLAPSE_DELAY` = 300 мс | сделано | замер ниже |
| Покадровая проверка Compose и Chromium, до и после | сделано | §3 |
| Новая карточка встаёт монотонно, без перелёта, и стоит | **частично**: не выполнено в трёх случаях у конца ряда | §5.2 |
| Рост у правого края (старый §2): проверить и записать | сделано | §5.3 |

**Замер прокрутки от фокуса (Compose, кадр 16 мс).** От раскрытой карточки вправо (311 px) новая встаёт на место на 14-м кадре, 224 мс; влево (124 px) — на 12-м. 300 мс дают запас 76 мс; старая карточка трогается на 22-м кадре. В Chromium прокрутка от фокуса занимает один кадр.

**Слой.** При листании монтируется только слой карточки в фокусе, как раньше. Пока раскрытая карточка ждёт закрытия, её слой тоже остаётся: иначе он не может закрыться вместе с шириной.

## 2. Как проверяется

- `targets/compose/runtime/ui/src/test/kotlin/app/kiln/runtime/CompiledPlasmaRowTest.kt` — `Screen_Home` самого прототипа (задача `generatePlasmaTestSources` в `build.gradle.kts` модуля, только тестовые исходники), D-pad, ручные часы, каждый кадр. Таймеры Kiln в тесте переведены на те же часы (`kilnSetTimerDispatcher`): без этого они идут по часам Looper и задержка 300 мс выглядит как 80 мс.
- `conformance/plasma-row.mjs` (входит в `pnpm --dir conformance ui`) — тот же экран в Chromium, каждый `requestAnimationFrame`. У прототипа в вебе нет оболочки, которая переводит стрелки в фокус, поэтому фокус ставится `element.focus({ preventScroll: true })`, как в `scroll.mjs`. `KILN_PLASMA_DIR=<копия kiln-plasma>` собирает другую ревизию.

## 3. До и после

Compose, старый TSX (тот же тест в первой редакции, ряд из 10 карточек): 6 из 8 упали.

```
rightwards :: r0i2->r0i3 is not monotonic: [418, 418, 378, 309, 229, 128, 106, 99, 99, 101, 103, 104, 105, 106, 106, 107 ...]
  place 418.0->107.0, arrives at frame 14, shrinks at frame 3
leftwards :: r0i5 shrinks at frame 3, r0i4 arrives at 14
threeRightsEvery100ms :: old shrinks at 3, arrives at 9
downIntoAnotherRow, returnDuringTheWait, lastCardOfTheRow :: FAILED
right edge: max 1005.0, last 917.0, frames over 11
```

Compose, после: 10 из 10.

```
r0i2->r0i3:  place 418->107, arrives at frame 14, shrinks at frame 22
  x = 418, 378, 309, 246, 198, 165, 143, 129, 120, 115, 111, 109, 109, 108, 107 ...
r0i5->r0i4:  place -17->107, arrives at frame 12, shrinks at frame 22
r0i12->r0i13: place 795->795, arrives at frame 0, shrinks at frame 22
three lefts: arrives at 25, shrinks at 34
```

Chromium, старый TSX:

```
right: place 418 107; arrives 16 ms, shrinks 29 ms
three rights: shrinks at 33 ms, arrives at 223 ms
three lefts: shrinks at 31 ms, arrives at 235 ms
return during the wait: the card changed
```

Chromium, после:

```
right: place 418 107; arrives 16 ms, shrinks 330 ms
left: place -17 107; arrives 20 ms, shrinks 333 ms
three rights: arrives 225 ms, shrinks 539 ms
three lefts: arrives 223 ms, shrinks 549 ms
new card before and after the collapse of the old one: 107 -> 107
last card: place 795 838 925 901 885 874 866 860 856 853 851 795 975 795; arrives 1125 ms      (§5.2)
left near the end of ten: place -12 107 125 141 231 355 175 355 175; arrives 1109 ms           (§5.2)
```

**Веб: двигает ли сужение старой карточки новую после остановки, и была ли проблема на старом TSX.** В середине ряда — не двигает: 107 → 107, snap держит цель; на старом TSX 106.6 → 107, видимого рывка «вправо»/«влево» на вебе не было. На старом TSX веб ломался в другом: при листании сужение начиналось раньше прибытия и возврат на карточку закрывал и раскрывал её заново. У конца ряда двигает, до и после (§5.2).

## 4. Мутации `Home.tsx`

| Мутация | Compose | Chromium |
| --- | --- | --- |
| `COLLAPSE_DELAY = 0` | падают 5 тестов | падает |
| ожидание не перезапускается следующим переходом (`"x"` вместо `focusedId`) | эквивалентна (§5.4) | `three lefts: shrinks 330 ms after the first move` |
| нет очистки таймера закрытия | `returnDuringTheWait` | `return during the wait` |
| нет очистки таймера раскрытия | `returnDuringTheWait` | `three lefts: r0i4, only passed by, is 198` |
| слой только при `open()` | 3 теста | `the layer of a card which is not open` |
| слой только при `focused()` | 3 теста | `the layer leaves before the card shrinks` |

Мутации рантаймов не делались: рантаймы не менялись.

## 5. Что не выполнено и что замечено

1. **Слой уходит чуть раньше ширины.** В Compose слой снимается на 3 кадра (48 мс) раньше первого видимого сужения: так запускается любой переход Kiln. В вебе — 1–2 кадра. Эталон снимает слой так же, в той же композиции, что меняет цель ширины.
2. **У конца ряда фиксированной задержки не хватает** — дело не в задержке:
   - Compose, «влево» из i5 в ряду из 10: новая встаёт на 107, после сужения старой (она справа) контента не хватает и список сдвигает новую на 175. Тест `leftNearTheEndOfARow`.
   - Chromium, тот же случай и «последняя карточка»: пока контент укорачивается, `VirtualList` у конца качает карточки (795 → 975 → 795). Так же на старом TSX и с `overflow-anchor: none`, значит это не scroll anchoring; без snap качание остаётся. `plasma-row.mjs` эти два случая печатает и проверяет только конечную ширину старой карточки; монотонность там **не проверяется**.
3. **Рост у правого края** (не чинилось): правый край растущей последней карточки доходит до 989 px при пределе 917 и экране 960, 12 кадров за пределом. Тест `growthAtTheRightEdge` только записывает. В Chromium не измерялось.
4. **`createEffect` в Compose и в вебе различается** (не чинилось): Compose вызывает `apply` при любой смене зависимости, даже если `compute` вернул то же значение (`EffectNode.run`, `KilnUiReactive.kt`); Solid — только при новом значении. Экран написан так, что ведёт себя одинаково: значение `compute` меняется с каждым переходом. Эффекты невыделенных карточек в Compose перезапускаются на каждом переходе и сразу выходят.
5. **Замечено по первой постановке:** растянутого постера при потере фокуса больше нет — слой и ширина закрываются по одному `open`.

**`scrollend` (`onScrollEnd`).** Концом прокрутки можно было бы заменить 300 мс в середине ряда, но случаи §5.2 он не лечит: там карточку двигает изменение длины контента, а не прокрутка от фокуса. Кроме того: нужен новый пункт в контракте `core/target` и оба рантайма; событие не приходит, если прокрутки не было, — таймер всё равно остаётся; поддержку `scrollend` в движках Tizen/webOS не проверял. Не рекомендую.

## 6. Что не проверено

- Физические ТВ не трогались: на приставке прокрутка может начаться позже из-за пропуска кадров, запас 76 мс там не измерен — «не проверено».
- Эмулятор не запускался; вид проверен снимками Robolectric и Chromium раскрытой карточки (совпадают).

## 7. Прогоны

На коммите `edf6a08` (после него менялся только этот отчёт).

| Команда | Код | Время |
| --- | --- | --- |
| `K=$PWD bash .orchestration/checks.sh` | 0 | 335 с |
| `KILN_FLEX_CONTAINER=kiln ./gradlew -p targets/compose/runtime/ui testDebugUnitTest --no-daemon --tests '*CompiledPlasmaRowTest'` | 0 | 42 с |
| `python3 tools/check-privacy.py` | 0 | 1 с |

Шаги `checks.sh` (все с кодом 0): install 0 с, typecheck 1 с, nodetest 39 с, h-golden 8 с, h-variants 67 с, h-focus 2 с, h-contracts 4 с, h-ui 103 с (в нём `plasma row in Chromium: ok`), h-scenario 3 с, webapp 1 с, rt-logic 50 с, rt-compose 102 с, gplugin 81 с, androidapp 34 с, kilnhome 42 с, testdiff 25 с, plasma-flexbox 98 с, why-ts, why-lcss, spec, privacy.

Команды executor.md §4 (`:app-tv:…`) — из Plasma, в этом репозитории их нет; `docs/agents/check-links.py` тоже нет, ссылки отчёта не проверялись скриптом.

APK: `KILN_FLEX_CONTAINER=kiln ./gradlew -p bench/ui-proto/kiln-plasma assembleRelease --no-daemon` после финального коммита → `/tmp/k23/kiln.apk`.

## 8. Файлы

`bench/ui-proto/kiln-plasma/web/src/screens/{Home.tsx,Home.module.css}`, `conformance/plasma-row.mjs` (новый), `conformance/package.json`, `targets/compose/runtime/ui/build.gradle.kts`, `CompiledPlasmaRowTest.kt` (новый), `.gitignore`, этот отчёт.
