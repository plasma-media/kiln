# KILN-27 — один flex-контейнер в Compose

> **Статус:** выполнено
> **Дата:** 2026-12-23
> **Связанные:** [решения](../decisions.md), [сравнение KILN-12](KILN-12.md), [расхождения](../dev/compose-differences.md), [эмиттер](../dev/compose-emitter-v2.md)

`KilnFlex` — единственный flex-контейнер сгенерированного Compose. `KCSS0014`, `KCSS0015`, `KCSS0016` сняты. Раскладка parity 56/57 (≤ 1 dp — 55), реальные экраны 6/6, символьные 4/4, варианты стилей 1176 проверок (худший прямоугольник 0,50 dp).

## 1. Что сделано

- Удалены: `KILN_FLEX_CONTAINER`, `kilnFlexContainer()`, ветки `flexbox` и `kiln`, `FlexBoxConfig` и его помощники, `.flex { }`, обёртка `needsInnerClampBox`/`clampGroup`, обход #24, `absorbNegativeSpacing`, переменная в плагине Gradle и сборке рантайма. Вид контейнера в эмиттере — `"flex"`.
- `overlapping` и `stretchedSize` оставлены: они нужны `Row`/`Column`/корню.
- Поведение — прежнее `kiln-margins`.
- `bench/kiln-flex`: одна сборка, `app.kiln.bench.flex`; `measure.py` без сравнения двух вариантов (на эмуляторе не запускался).
- `bench/ui-proto/kiln-plasma`: одна сборка, **applicationId `app.plasmatv.proto.kilnplasma`**, метка «Kiln». Скрипты ТВ с суффиксами `.flexbox`/`.kilnflex` надо поправить оркестратору.

## 2. Диагностики

Матрица — кейсы `flex-*` в `conformance/variants.cases.mjs`, в обоих направлениях: `max-*` (px, %, каскад заморозок), `min-*` с ростом и сжатием, веса, перенос, вложенность, смена класса; `overflow: hidden` с `flex-basis`, `min-*`, `max-*`, два и вложенные, длинное слово; `baseline` вложенных контейнеров (строка, колонка, `align-self`, перенос, три уровня, `absolute`, `overflow`, `justify-content`, компонент, текст).

Все три сняты. Отличия, которые остались, не от контейнера и сужать диагностику не позволяют:

| Случай | Замер | Почему без диагностики |
| --- | --- | --- |
| Длинное слово с `overflow: hidden` без многоточия | 20 dp | `overflow-wrap: normal`, было и есть без диагностики |
| Корень компонента под `baseline` вызывающего | 15 dp | `KCSS0016` компоненты никогда не проверял |

## 3. Дефекты вложенности, найденные матрицей и исправленные

Правки в `targets/compose/emit/ui.ts`; кейс до правки расходился.

| Кейс | Было | Правка |
| --- | --- | --- |
| `flex-limit-nested-column`: растущий блок в `Column`, внутри проценты (`flex: 1`) | дети высотой 0 | `BoxWithConstraints` растущего элемента колонки заполняет высоту |
| `flex-clip-nested-column`: сжимаемый `overflow: hidden` по содержимому внутри `KilnFlex` | 200 вместо 160 | граница не снимается перед краской; дети сохраняют размер внутри |
| `flex-baseline-deep`: первый элемент первого элемента | 26 dp | `ParentLayoutContext.baselineSource`: первый ребёнок отчитывающегося контейнера тоже отчитывается (становится `KilnFlex`) |

## 4. Отрицательный `margin`

Закрыто (0 dp, сжимаемые 0,33): размер по содержимому, `margin-block` у строк заголовка и текста, растяжение при неизвестном размере, растущий и сжимаемые элементы.

**Осталось молча, ошибкой сделает KILN-25:**

1. отрицательный `margin` у корневого элемента экрана (10 dp);
2. `position: absolute` между `inset`, сумма `inset` + `margin` меньше нуля (10 dp).

## 5. Найдено вне объёма (не чинил)

- Контейнер с flex-детьми и `absolute`-ребёнком без своего размера берёт размер `absolute`-ребёнка: 30×20 → 5×5. Код не менялся, было и с `FlexBox`.
- Один ребёнок выше `Row` с `align-items: center` и `flex-shrink: 0`: `Row` обрезает высоту (ожидается y −25/h 150, получается 0/100). Равенство CSS для этой `Row` не доказано.
- `ktFlexContainerStyle` в `styles.ts` никем не вызывается (мёртвый код).

Первые два записаны в [расхождениях, раздел 5](../dev/compose-differences.md).

## 6. Снимки Compose

`fixtures` и `bench`, до и после:

- против прежнего `kiln-margins`: разница только в двух убранных `import` (`FlexBox`-`FlexDirection`, `FirstBaseline`) и картах исходников;
- против прежнего умолчания `flexbox`: `FlexBox` → `KilnFlex`, `.flex { }` → `kilnFlexItem`, строки и колонки с отрицательным `margin` → `KilnFlex`;
- DOM не изменился.

Эталоны `cli/test/golden/ui` обновлены.

## 7. Измерения

`KilnFlexCostTest`: лист измеряется один раз; запросов intrinsics на глубине 1/3/5 не больше 2/6/11 (один ребёнок), 4/80/608 (два). У `FlexBox` на той же цепочке было 3/16/50 (таблица KILN-12). Сравнение с `FlexBox` из теста убрано, пределы записаны числами. `CompiledPlasmaRowTest` прошёл без изменений.

## 8. Проверки

`K=<worktree> bash <корень-репозитория>/.orchestration/checks.sh` на финальном коде (после этого менялся только отчёт); строка `plasma-flexbox` теперь обычная сборка прототипа, имя и переменную в скрипте поправит оркестратор. `./gradlew -p bench/kiln-flex assembleRelease --no-daemon` — exit 0. `snapshot.mjs` — 446 записей, ошибок сборки 0 (его столбцы режимов теперь одинаковы).

| Шаг | Exit | Время |
| --- | --- | --- |
| `install` | 0 | 1s |
| `typecheck` | 0 | 1s |
| `nodetest` | 0 | 63s |
| `rt-logic` | 0 | 75s |
| `h-golden` | 0 | 16s |
| `plasma-flexbox` | 0 | 121s |
| `h-variants` | 0 | 76s |
| `h-focus` | 0 | 2s |
| `h-contracts` | 0 | 3s |
| `rt-compose` | 0 | 104s |
| `h-ui` | 0 | 103s |
| `h-scenario` | 0 | 14s |
| `webapp` | 0 | 1s |
| `gplugin` | 0 | 112s |
| `androidapp` | 0 | 56s |
| `kilnhome` | 0 | 59s |
| `testdiff` | 0 | 49s |
| `why-ts` | 0 | 1s |
| `why-lcss` | 0 | 0s |
| `spec` | 0 | 0s |
| `privacy` | 0 | 2s |

Физический ТВ и эмулятор не трогались, скорость не мерялась.
