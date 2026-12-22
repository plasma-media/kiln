# KILN-10-R1 — ревью статического эмиттера Compose

> **Цель:** независимое ревью ветки `alternativniy/kiln-10` (база `main` 2fb7f58): молчаливо неверный вывод компилятора, потерянные свойства CSS, удалённые тесты, рантайм, мутации.
> **Статус:** черновик (пополняется по пунктам)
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

## Таблица мутаций

(заполняется)

## Не успел

(заполняется)
