# KILN-10-R1 — ревью статического эмиттера Compose

> **Цель:** независимое ревью ветки `alternativniy/kiln-10` (база `main` 2fb7f58): молчаливо неверный вывод компилятора, потерянные свойства CSS, удалённые тесты, рантайм, мутации.
> **Статус:** остановлено лимитом, пункт 5 выполнен частично
> **Обновлено:** 2026-12-22
> **Связанные:** [отчёт автора](KILN-10.md), [эмиттер v2](../dev/compose-emitter-v2.md), [решения](../decisions.md), [известные отличия](../dev/compose-differences.md)

Ревьюер: Antigravity (Claude Opus 5.5, medium). Код не исправлялся. Пробы компилятора — `node .orchestration/r1/run.ts <проба>` (копия `fixtures/basic`, свой `T.tsx` + `T.module.css`, `build({target:"compose"})`); исходники проб и вывод приведены ниже дословно.

## Вердикт

**Переделать до слияния**: условные классы и `@media` в Compose молча теряются (кроме узкого случая ширины/высоты), а два соседних элемента с `@media` дают Kotlin, который не компилируется.

## Находки

### F1. P1 | ПОДТВЕРЖДЕНО | `@media` в Compose не применяется вообще

- `packages/cli/src/ui-compose.ts:978` — `ktMediaConditionExpr` объявлена и нигде не вызывается; `ui-compose.ts:1423` пишет `val __cfg = LocalConfiguration.current`, переменная `cfgVar` дальше не читается. Варианты `@media` участвуют только в выборе контейнера (`allVariantCombinations`, `ui-compose.ts:113-121`), в модификаторы попадает базовый стиль.
- Проба `f`:
  ```css
  .page { display: flex; flex-direction: column; }
  .sq { width: 100px; height: 50px; }
  @media (min-width: 600px) { .sq { height: 80px; } }
  ```
  Вывод: `Box(modifier = Modifier.width((100.0).dp).height((50.0).dp))` — высота 50 при любой ширине экрана; в Chromium на ТВ (960 dp) — 80. Диагностики нет.
- Тот же дефект уже в эталоне `packages/cli/test/golden/ui/Screen_Home.kt:56-62`: для `fixtures/basic/src/screens/Home.module.css:12-14` (`@media (min-width: 600px) { .root { width: var(--poster-expanded-width) } }`) сгенерировано `targetValue = if (__kiln_c_1) 299.dp else 112.dp` — ширина на ТВ зависит только от `.expanded`, медиа-правило потеряно. Голден-тест закрепляет неверный результат.
- Исправить: каждое свойство, меняющееся под `@media`, должно попадать в Kotlin через условие по `LocalConfiguration`; иначе — ошибка компиляции Kiln.

### F2. P0 | ПОДТВЕРЖДЕНО (вывод компилятора) | Два соседних элемента с `@media` → `Conflicting declarations: val __cfg`

- `packages/cli/src/ui-compose.ts:1422-1424`: имя `__cfg` фиксированное, не через `next(...)`, и объявляется в текущей области composable-лямбды.
- Проба `c` (и `f`): два `.sq` с `@media` внутри одного контейнера →
  ```kotlin
  FlexBox(...) {
      val __cfg = LocalConfiguration.current
      Box(...)
      val __cfg = LocalConfiguration.current
      Box(...)
  }
  ```
  Это повторное объявление `val` в одном блоке — ошибка компиляции Kotlin; сборка приложения падает. Любой список однотипных карточек с адаптивным CSS (обычный случай для телефон/ТВ) это воспроизводит. Голден `Screen_Home.kt` содержит один такой элемент, поэтому тесты не ловят.
- Исправить: уникальное имя или одно чтение на composable; тест с двумя соседями под `@media`, прогоняемый через компиляцию Kotlin.

### F3. P1 | ПОДТВЕРЖДЕНО | Условные классы теряются, кроме одной ширины/высоты в `Row`/`Column`/`Box`

- `packages/cli/src/ui-compose.ts:1463` — `condAltStyle` вычисляется только при `condVars.length === 1`; используется лишь для `width`/`height` (`ui-compose.ts:1512, 1526, 1650-1651, 1684-1685`). Все остальные свойства условного класса (цвет фона, рамка, прозрачность, отступы, `display`, направление…) берутся из базового стиля. Переменная `__kiln_c_N` вычисляется и не читается.
- Проба `e` (контейнер `Row`):
  ```tsx
  <Box class={styles.col}><Box class={[styles.sq, { [styles.big]: on() }]}/>…</Box>
  ```
  ```css
  .sq { width: 100px; height: 50px; background-color: #ff0000; flex-shrink: 0; }
  .big { width: 150px; background-color: #00ff00; }
  ```
  Вывод: `.width(if (__kiln_c_1) 150.dp else 100.dp).height((50.0).dp).background(Color(0xFFFF0000))` — при `on()` фон остаётся красным, в CSS зелёный.
- Проба `d` (родитель `FlexBox`, `justify-content: center`): `.sq{width:100px}`, `.big{width:250px}` →
  ```kotlin
  KilnScope {
      val __kiln_c_1 = kilnUiTruthy(on())
      Box(modifier = Modifier.flex { basis((100.0).dp); alignSelf(FlexAlignSelf.Start) }.height((50.0).dp))
  }
  ```
  Ширина условного класса потеряна полностью (путь `FlexBox` строит `basis` только из базового стиля, `ui-compose.ts:645-678`). В CSS при `on()`: 250+100 > 300 → оба сжимаются до 214/86 (с учётом `flex-shrink: 1`); в Compose всегда 100+100 по центру.
- При двух и более условных классах на элементе теряется и ширина/высота (условие `condVars.length === 1`).
- Исправить: каждое свойство условного класса — в Kotlin как выражение от `__kiln_c_N` (или предвычисленный вариант стиля), либо ошибка компиляции Kiln.

### F4. P2 | ПОДТВЕРЖДЕНО (вывод компилятора) | Компонент как flex-элемент: `align-items: stretch` родителя не растягивает корень компонента

- Проба `b`: `.row { width: 300px; height: 100px }` (по умолчанию `align-items: stretch`), дочерний компонент `Item` с корнем `.item { display:flex; flex: 1 1 0px }` без `height`.
  Вывод: `Ui_Item(modifier = Modifier.weight(1f, fill = true).align(Alignment.Top))`; у обычного элемента без высоты в той же ситуации эмиттер даёт `.fillMaxHeight()` (проба `e`, `.st`). В CSS высота корня `Item` — 100, в Compose — по содержимому (50). Видно при фоне/рамке на корне компонента.
- Там же корень компонента получает `modifier.width(((0.0).coerceAtLeast(0.0)).dp)` из `flex-basis: 0px` (основа записана как ширина); в этой пробе это перекрывается `weight(fill=true)` вызывающего, другие родители не проверял.

### F5. P1 | ПОДТВЕРЖДЕНО (Robolectric) | Правило A выбирает `Column` для колонки с `height: auto` в родителе фиксированной высоты: последний ребёнок получает высоту 0

- `packages/cli/src/compose-layout.ts:185-192` считает главную ось колонки без `height`/`max-height` «неограниченной» (`unbounded`), если её не растягивает родитель-`Row`, и `compose-layout.ts:279-284` выбирает `Column` (`A:unbounded-indefinite-no-grow`). В CSS это верно (контейнер растёт по содержимому), но в Compose ограничение по высоте приходит от предка: `Column` меряет детей остатком `maxHeight` и не выходит за него.
- Проба `a`:
  ```css
  .row { display: flex; flex-direction: row; height: 100px; width: 300px; align-items: center; }
  .col { display: flex; flex-direction: column; }
  .sq { width: 50px; height: 50px; flex-shrink: 0; }
  ```
  (`<Box class=row><Box class=col>` + 3 × `.sq`). Вывод компилятора: `FlexBox(...300×100) { Column(modifier = Modifier.flex { basis(FlexBasis.Auto); alignSelf(FlexAlignSelf.Center) }) { Box ×3 } }`, диагностики нет.
- Прогон дословного вывода (`packages/runtime-compose/src/test/kotlin/app/kiln/runtime/ReviewKiln10R1ProbeTest.kt`, отдельный коммит):
  ```
  R1PROBE col size=50 x 100 pos=Offset(0.0, 0.0)
  R1PROBE s1 size=50 x 50 pos=Offset(0.0, 0.0)
  R1PROBE s2 size=50 x 50 pos=Offset(0.0, 50.0)
  R1PROBE s3 size=50 x 0 pos=Offset(0.0, 100.0)
  ```
  Chromium: `.col` 150 высотой, по центру (y = −25), все три квадрата 50×50. В Compose третий квадрат исчез, колонка сдвинута на 25 dp. Тот же класс случаев — компонент с корнем-колонкой: корень компонента компилируется с `unboundedH: true` (`ui-compose.ts:440-452`) независимо от места вызова.
- Исправить: «неограниченность» должна учитывать ограничение Compose от предков (или ребёнок с `wrapContentHeight(unbounded = true)`/`FlexBox`), тест — переполненная колонка в родителе фиксированной высоты.

### F6. P2 | ПОДТВЕРЖДЕНО | `overflow-wrap` молча игнорируется; `normal` в Compose рвёт слово посимвольно

- Каталог (`spec/css/catalog.json`, `overflow-wrap: normal | anywhere`, «text style») принимает свойство; в `packages/cli/src/compose-styles.ts` и `ui-compose.ts` нет ни одного обращения к `overflow-wrap` (`grep -n overflow-wrap` пусто), в `TextStyle` попадает только `word-break` (`compose-styles.ts:896`).
- Проба `g`: три `Text` шириной 40px — без свойства, с `overflow-wrap: anywhere`, с `word-break: break-all`. Первые два дают идентичный Kotlin (`__kiln_text_2`), диагностики нет; третий — `LineBreak.Simple.copy(strictness = Loose)`.
- Видимый результат: в CSS при `normal` длинное слово (`Подписаться`, URL, имя файла) не переносится и выходит за 40px одной строкой, а у flex-элемента автоматический минимум ширины = самое длинное слово, так что он не сжимается уже слова. В Compose `BasicText` переносит то же слово посимвольно на несколько строк: элемент выше, соседние сдвигаются вниз. Это не «перенос на одно слово», допущенный решением 2026-12-22.
- Штатного флага нет: у `LineBreak` (`Strategy`/`Strictness`/`WordBreak`) нет режима «не рвать слово», Android `StaticLayout` всегда рвёт непомещающееся слово. Штатные приближения: `softWrap = false` (верно для однословных строк — так эмиттер делает для кнопок), либо минимальная ширина по `minIntrinsicWidth` (у `BasicText` это ширина самого длинного слова) через `Modifier.widthIn(min = …)`/`IntrinsicSize.Min` для flex-элементов. Не проверено на устройстве.
- Исправить: либо реализовать `normal` одним из приближений, либо явная диагностика/запись в `compose-differences.md`; голый игнор недопустим.

## Удалённые тесты (пункт 3)

- `textDoesNotBreakSingleWordMidWordUnderNormalWrap` — после удаления поведение «слово не рвётся при `overflow-wrap: normal`» не проверяется ничем, и оно действительно сломано (F6). Заявление отчёта «для кнопок `softWrap = false, maxLines = 1`» закрывает только `Button`; `Text` в узкой карточке рвётся посимвольно. В `compose-differences.md` это отличие не записано.
- `compiledUiNodeMatchesAllCssHarnessGeometryFixtures` — заменён `CompiledLayoutParityTest`; в `packages/runtime-compose/src/test` нет ни одного `@media`, а единственный голден с `@media` (`Screen_Home.kt`) закрепляет неверный вывод (F1); F1–F3 тестами не ловятся (наличие условных классов в 59 кейсах не проверял).
- `unchangedCascadeIsReusedAndFocusStylesStillUpdate` — проверял, что стиль фокуса обновляется при неизменном каскаде; в v2 стили фокуса идут через `__kiln_fv_N`, отдельной замены этого теста в отчёте нет (не проверял, ловит ли его `FocusPaintTest`).

## Рантайм (пункт 4)

- R1. P3 | ВЕРОЯТНО | `KilnRuntimeV2.kt:718-722` `KilnLoading`: `hasLoaded = true` пишется во время композиции после чтения в той же композиции (обратная запись → лишняя рекомпозиция, один раз). `KilnShowPresence` (`KilnRuntimeV2.kt:795-804`) и `KilnErrored` (`KilnRuntimeV2.kt:738`) так же пишут состояние в композиции. Видимого дефекта не нашёл.
- R2. P3 | ВЕРОЯТНО | `KilnRuntimeV2.kt:750-753` `KilnErrored`: `activeErrorBoundary` (ThreadLocal) ставится вокруг `content()` без `try/finally`; исключение в `content()` оставит границу в ThreadLocal, и она перекроет `LocalKilnErrorBoundary` (`KilnUiReactive.kt:343, 369` читает ThreadLocal первым) для всей последующей композиции на главном потоке.
- `KilnInput` (`KilnRuntimeV2.kt:198-260`): устаревших лямбд нет (`rememberUpdatedState`), синхронизация внешнего значения — в `SideEffect`, не в композиции. Отмена корутин в перечисленных файлах не глотается (в `KilnUiReactive.kt` `CancellationException` пробрасывается); вне объёма: `KilnUiHooks.kt:139` `runCatching { client.fetchNextPage(options) }` глотает и отмену.

## Таблица мутаций

Дополнено оркестратором по журналам прогона: ревьюер остановлен лимитом. Мутации в `packages/cli/src/compose-layout.ts`, прогон только `node --test packages/*/test/*.test.ts` (108 тестов); `CompiledLayoutParityTest` на них не запускался.

| Мутация | Итог в тестах Node |
| --- | --- |
| M1: не проверять растягивание при неопределённой поперечной оси | ВЫЖИЛА |
| M2: не проверять `flex-grow` на неограниченной оси | ВЫЖИЛА |
| M3: не считать число детей динамическим | поймана |
| M4: не проверять ненулевой `flex-basis` | ВЫЖИЛА |
| M5: условие по нерастущим детям | ВЫЖИЛА |
| M6 | поймана |

## Не успел

- Мутации `KilnMotionV2.kt` и прогон выживших мутаций через `CompiledLayoutParityTest`.
- Полная сверка каталога CSS с эмиттером: проверены отдельные свойства.
