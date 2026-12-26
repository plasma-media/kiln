# KILN-54: смена маршрута на Android без перехода

> **Статус:** сделано
> **Связанные:** [движение](../guide/motion.md)

## Дефект

`KilnNavDisplay` вызывал `NavDisplay` без спецификаций переходов: fade Navigation 3, 700 мс, уходящая страница в композиции с работающими эффектами.

## Почему не три `…TransitionSpec = None`

Проверено по исходникам `navigation3-ui` 1.2.1 и покадровым тестом. `SizeTransform` действительно `null`, но смену сцены `NavDisplay` запускает из `LaunchedEffect`. Кадры после `navigate` при `None`: `[/]`, `[/, /a]`, `[/, /a]`, `[/a]` — старая страница живёт ещё три кадра, два из них вместе с новой.

## Правка

`targets/compose/runtime/ui/src/main/kotlin/app/kiln/runtime/KilnRouter.kt`, `KilnNavDisplay`:

- вместо `NavDisplay` — `rememberDecoratedNavEntries` с `rememberSaveableStateHolderNavEntryDecorator` и отрисовка только последней записи. Сохранённое состояние страниц стека держит тот же декоратор, что и раньше;
- Back и жест назад принимает `KilnBackOrNext(enabled = true)` → `router.back()`; что роутер не взял, идёт системе. Предпросмотра жеста (анимации предиктивного Back) нет.

Веб меняет страницу сразу, отличия не осталось — `compose-differences.md` не менялся. `motion.md` и `styling.md` теперь верны, не менялись.

## Тесты

`KilnRouteSwitchTest` (6): `navigate`, `replace`, `back`, жест назад — в следующем кадре одна страница, `onDispose` старой вызван один раз, её эффект не срабатывает; `useBackHandler` и `rememberSaveable` первой страницы после Back; Back на корне доходит до системы.

| Код | Падает тестов из 6 |
| --- | --- |
| До правки | 4 |
| `NavDisplay` с тремя `None` | 4 |
| После правки | 0 |

Мутация «убрать один из трёх spec» неприменима: spec в коде нет.

Фокус и колонка ряда после Back — существующий `Kiln08bParityTest.r2_nestedVirtualRowBackRestoresPhysicalFocusViaNavDisplay` (зелёный). `./gradlew -p targets/compose/runtime/ui test` — exit 0; `pnpm typecheck` — exit 0.

## Эмулятор

tv34, порт 5590, после пробы остановлен. Копия примера `route-default-fade` с отдельным хостом в `build/` (удалена): в logcat один `navigate from Start`, конечный снимок — вторая страница без затемнения, `FATAL EXCEPTION` нет. Сам момент смены снимками не пойман; его проверяют покадровые тесты.

## Осталось

- Зависимость `navigation3-ui` в `runtime/ui` больше не используется кодом (нужна только `navigation3-runtime`); не менялась.
- Физические устройства не проверялись. Полный `checks.sh` — за оркестратором.
