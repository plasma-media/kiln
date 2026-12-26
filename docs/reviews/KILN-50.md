# KILN-50: поле теряет фокус при переключении стиля обёртки

> **Цель:** отчёт о дефекте `input-dpad-entry` и его исправлении.
> **Статус:** сделано
> **Обновлено:** 2026-12-26
> **Связанные:** [KILN-40](KILN-40.md), [правила исполнителя](../agents/prompts/executor.md)

## Причина

Гипотеза задачи подтверждена, но дефект шире. Содержимое узла (`Box`, `Row`, `KilnFlex`, `BoxWithConstraints`) удаляется и создаётся заново, когда значение для этого узла выбирается вложенным `if`, и во внутренней ветке `then` есть то, что компилятор Compose «композирует». Сфокусированное поле при этом удаляется, фокус уходит.

Проверено временным тестом со счётчиком `DisposableEffect` внутри содержимого (формы выражения в аргументе `modifier`):

| Форма | Содержимое |
| --- | --- |
| `if a (if b X else kilnColor()) else (if b X else Y)` | удаляется (`Box`, `Row`, `BoxWithConstraints`) |
| то же с `LocalX.current` или `@ReadOnlyComposable` вместо `kilnColor` | удаляется |
| то же с лямбдой `{ Color.Red }` без захватов, в том числе `drawBehind {}` | удаляется |
| один `if`, цепочка `if … else if … else` | остаётся |
| обе внутренние ветки с вызовом | остаётся |
| плоский `when` с разным числом лямбд по веткам | остаётся |

Следствия:

- `@ReadOnlyComposable` у `kilnColor` не помогает (проверено с `--rerun-tasks`).
- Вынести только `kilnColor` мало: рамка и градиент оставляли в ветке лямбду (8 случаев таблицы из 56 при каждом из 2 и 3 условий).
- **Дефект есть и без тем:** `opacity` с двумя условиями и литеральными значениями (`Switch2LiteralOpacity*`, все 4 обёртки) ломался на `main`.

Почему компилятор так делает, в его исходниках не проверялось: это наблюдение на Kotlin 2.4.21.

## Исправление

1. `targets/compose/emit/styles/variants.ts`, `renderDecision`: если в дереве решений есть `if` внутри `then` и в значениях есть лямбда, печатается один плоский `when`. Мемоизация лямбд сохраняется. Остальной вывод не меняется.
2. `targets/compose/emit/composable-reads.ts` (подключён в `line()` эмиттера `ui.ts`):
   - `kilnColor` / `kilnColorRef` / `kilnTheme` → `val __kiln_theme_N = kilnTheme(KilnAppThemes)` перед оператором, дальше обычные `.color(i)` / `.ref(i)`;
   - `LocalKilnTextStyle.current` и `LocalLayoutDirection.current` выносятся в `val`, только если в операторе есть условие.

Чтение цвета осталось там же: фаза рисования там, где была, композиция для теней, полей и переходов. Один `val` служит следующим операторам того же блока; в более глубоком блоке (это может быть лямбда под другим `data-theme`) объявляется свой.

Runtime не менялся.

### Другие composable-вызовы

В условиях стояли только `kilnColor`, `kilnColorRef`, `kilnTheme`, `LocalKilnTextStyle.current`, `LocalLayoutDirection.current`. `kilnMergeTextStyle`, `kilnText`, `kilnInherit`, `kilnPainted`, `kilnIsFocusVisible`, `remember…`, `rememberKiln…Transition`, `collectIs…AsState`, `LocalDensity` / `LocalKilnContaining` / `LocalKilnLeaving`, модификаторы фокуса и прокрутки вызываются вне условий. Список разрешённых исключений в тесте пуст.

## Тесты

| Тест | Что проверяет | На эмиттере `main` |
| --- | --- | --- |
| `CompiledSwitchTest`, таблица: 1/2/3 условия × тема/литерал × 9 свойств × 4 обёртки (216 случаев) | все переходы между состояниями: содержимое не создаётся заново и не удаляется | 1 условие проходит; 2 условия — 36 из 72 сломаны, 3 — 28 из 72 |
| `theFieldInTheWrapperKeepsTheFocus`, `theButtonInTheWrapperKeepsTheFocus` | настоящий фокус, «вниз»/«вверх» 3 раза, один `onFocus` на заход, `onBlur` только при уходе | падают |
| `theTextTheCaretAndTheFocusSurviveEverySwitch` | текст, курсор и фокус при смене темы и повторном заходе | падает |
| `conformance/compose/conditional-reads.test.ts` | весь сгенерированный Kotlin фикстур: нет composable-вызова в условии и лямбды во вложенном `if` | 352 нарушения |

Свойства таблицы: `box-shadow` inset и outer, `background-color`, `border`, `background-image`, `color`, `transition`, `opacity`, `transform`. `outline` не вошёл: Kiln принимает только `outline: 0 | none`, цвета у него нет.

`CompiledThemesCostTest` — числа как на `main`: ThemesMany `(0, 0)`, Themes `(74, 0)`.

Снимок `.orchestration/snapshot.mjs` против `base50.json`: 471 запись, расхождений 0.

## Эмулятор

`tv34`, порт 5590 (`tv36x64` был занят другим процессом), хост — копия `defect-host` с Kiln из этого worktree, после прогона остановлен.

| Шаг | `main` | После правки |
| --- | --- | --- |
| «вниз», через 1 с | фокус на кнопке | фокус в `EditText`, рамка цвета темы, клавиатура |
| `input text abc` | не вводится | `abc` в поле |
| `BACK`, затем «вверх» | не проверялось | фокус на кнопке, текст в поле сохранён |
| снова «вниз» | не проверялось | фокус в поле, текст `abc` |

Пока клавиатура открыта, «вверх» достаётся ей. Физический ТВ не проверялся.

## Полный прогон

`K=<worktree> bash .orchestration/checks.sh` на коммите `be81579` (код после него не менялся): 21/21 с exit 0.

| Проверка | Время | Проверка | Время |
| --- | --- | --- | --- |
| install | 0 с | h-ui | 219 с |
| typecheck | 19 с | h-scenario | 4 с |
| nodetest | 193 с | webapp | 0 с |
| h-golden | 5 с | gplugin | 180 с |
| rt-logic | 21 с | androidapp | 33 с |
| h-variants | 89 с | kilnhome | 71 с |
| h-focus | 1 с | plasma | 41 с |
| h-contracts | 3 с | testdiff | 27 с |
| rt-compose | 121 с | why-ts, why-lcss, spec | 0 с |
| privacy | 5 с | | |

## Замечание

Плоский `when` и вынос чтений держатся на поведении компилятора Compose. После обновления Kotlin прогонять `CompiledSwitchTest`.
