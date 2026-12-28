# KILN-73: размеры в движении (px ↔ проценты) и пустой список рядом со списком

> **Дата:** 2026-12-28. **База:** `089d7da`. **Исполнитель:** claude-sonnet-5-6, effort medium.

## Сделано

| Пункт | Статус | Где | Доказательство |
| --- | --- | --- | --- |
| Переход ширины между px и процентом идёт как `calc()` | да | `targets/compose/emit/styles/motion.ts`, `KilnMotionV2.kt:259` (`rememberKilnCalcTransition`) | `CompiledWidthTransitionTest.everyStateHasTheSizesOfChromium`, эталон `conformance/width.golden.json` |
| То же для `height`, `min-`/`max-`, `flex-basis`, `margin`, `left` | да | `ui.ts` (`callerMotion`, `absoluteMotion`), `KilnRuntimeV2.kt:379` (`kilnCalc`, `kilnCalcWidth/Height`, `kilnAbsoluteMotion`) | случаи `CASES` в `width-project.mjs`, каждый как элемент и как корень компонента |
| Объявленный и неиспользованный переход невозможен | да, тестом | `conformance/compose/motion-used.test.ts` | матрица свойств, экраны ширин, все проекты репозитория, которые собираются (не меньше 12) |
| `?? []`, `?:` с `[]`, `[]` по умолчанию при деструктуризации, вложенные списки | да | `core/logic/analyzer.ts:1582` (`saysNothing`), `:1593` (`neighbourType`) | `fixtures-positive-73.ts` в дифференциальном прогоне Node ↔ JVM; `Lists.tsx` в Compose-тесте |
| То же в `.tsx` (сигналы, memo, `For each`, обработчик) | да | `width-project.mjs` (`writeLists`) | `anEmptyListBesideAListIsOfItsType` |
| Тип вывести нельзя → ошибка с подсказкой | да для `new Map()` рядом с типизированным | `analyzer.ts`, KLOG0006 | негативная фикстура `73_untyped_map_fallback` |

### Почему переход терялся

Размер в CSS состоит из двух половин: dp и процента. Анимировалась только одна, а генератор объявлял состояние перехода, которое потом никто не читал. У корня компонента размеры в процентах и данные flex-ребёнка применяет вызывающий, и идущие значения до него не доходили. Теперь корень передаёт их через `__kilnParent`, а обе половины одного размера идут одним переходом по паре.

Тем же путём найдены и исправлены три потери, которые были и на базе: статическая `width` в процентах у корня компонента с `position: absolute`, переход `left` у элемента с `position: absolute`, `@keyframes` у корня компонента с `position: absolute`.

### Не поддерживается самим диалектом

- `auto` вместе с `transition` — уже ошибка сборки KCSS0022.
- `transition: all` отклоняется KCSS0008.

`??=` у поля и `||` с нелогическим значением по-прежнему дают существующие ошибки профиля (KLOG0014/0015, KLOG0005).

## Число композиций

За один переход 2000 мс (Robolectric): размеры с процентом — 377, только px (`content`) — 458, `fromPercent` и `most` — 332, `delayed` — 380, `tall` — 402, `instant` — 3, `media` — 2. Переход с процентом не дороже px-перехода; это проверяет `aPercentageTransitionComposesAsALengthTransitionDoes`. Значение читается в композиции, как и в прежнем px-варианте, а не только в фазе измерения.

## Снимок против базы

471 запись, ошибок сборки нет, 18 отличий: `Screen_Home.kt` и его `.map.json` в `fixtures/basic` (два конфига) и `bench/ui-proto/kiln-plasma`, по трём режимам flex. Причина одна: у корня компонента с анимируемой px-шириной сменилась сигнатура `__kilnParent` — он получает идущее значение. Golden `cli/test/golden/ui/Screen_Home.kt` обновлён по той же причине. Часть 2 отличий не добавляет.

## Прогоны

| Команда | Итог |
| --- | --- |
| `checks.sh` | 20 из 21 за один проход; `h-ui` упал по `page.waitForLoadState: Timeout 30000ms` в `kiln34.mjs` при load average около 28 (параллельные прогоны) |
| `pnpm --dir conformance ui` после спада нагрузки | exit 0, 456 с; первый повтор под нагрузкой упал так же, `kiln34.mjs --check` отдельно — exit 0 |
| `pnpm test` (внутри `checks.sh` и отдельно) | 1005 из 1005 |
| `KILN_DIFF_JVM=1 node --test conformance/logic/differential.test.ts` | 6 из 6. Один ранний прогон дал `Differential JVM fixture mismatches`, подробности не сохранены; следующие прошли |
| Сборка `kiln-plasma` (release) и двух проектов дефектов (debug) | exit 0 |

`h-ui` целиком прошёл отдельным запуском, не внутри того же прохода `checks.sh`.

## Падают до правки

- Часть 1 на базе: тесты ширин и матрица `motion-used` падают; тест по фикстурам репозитория проходит и на базе.
- Часть 2 на базе: дифференциальный прогон и `Lists.tsx` не компилируются (`expected 'MutableList<T_Card>', actual 'MutableList<out T_Card>'`).

## Мутации

| Мутация | Итог |
| --- | --- |
| `kilnCalc` не оставляет px в покое | 116 расхождений |
| вызывающий не получает идущие значения | падают 2 теста ширин и 2 в `motion-used` |
| половины `calc()` переустанавливаются порознь | 48 расхождений |
| снято условие собственной основы при неизвестном родителе | 118 расхождений |
| `absoluteMotion` возвращает пустую строку | падают 2 теста ширин и 1 в `motion-used` |
| отключён тип соседа; ветка `?:`; значение по умолчанию; вложенный список; рекурсия из ветки `?:` | в фикстурах появляется `Nothing` там, где нужен тип |
| рекурсия из `??`/`\|\|` к родителю | ни одна фикстура не различает |

## Вид на эмуляторе

Свой `emulator-5590`, AVD `tv34`, 1920x1080, density 320; после проверки остановлен. Проект дефекта ширины: ряды `a` и `b` одинаковы — карточка 224 px (112 dp), с фокусом 598 px (299 dp), фокус переходит на соседнюю. Проект дефекта логики запускается и выводит число; без стилей цифра почти не видна. Это конечные состояния; начало, середину и конец перехода сверяет только тест с эталоном Chromium.

## Не проверено

- Физические устройства.
- `:focus-visible` с переходом ширины вместе с `prefers-reduced-motion` и `border`: пробный проект генерируется и компилируется, размеры не измерялись. `box-sizing` отдельно не проверялся, `padding` — проверен.
- Обратный переход на середине, когда меняются обе половины `calc()`: эталона Chromium нет.
- Переход `transform` с px и `%` в `translate` при смене на середине: половины переустанавливаются порознь, не замерялось.

## Риски и дефекты вне задачи

- Корень компонента с `position: absolute`, своими классами или состояниями и геометрией, требующей `KilnAbsoluteSlot`, даёт Kotlin, который не собирается (`__kiln_v` вне лямбды), а `kiln check` молчит. Воспроизведено на базе, не исправлено. Записано в [compose-differences](../dev/compose-differences.md).

## Инструменты и файлы

Node v26.15.0, Gradle из репозитория, Chromium из Playwright, эмулятор Android TV API 34.

Изменены: эмиттер Compose (`emit/ui.ts`, `emit/styles/{motion,layout,variants}.ts`), runtime (`KilnMotionV2.kt`, `KilnRuntimeV2.kt`, `build.gradle.kts`), `core/logic/analyzer.ts`, `conformance/` (эталон и сценарий ширин, генератор, фикстуры, `motion-used.test.ts`), `CompiledWidthTransitionTest.kt`, golden `ui`, `.gitignore`, `docs/dev/compose-differences.md`.
