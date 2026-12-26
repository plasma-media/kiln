# KILN-56: `onContextMenu`

> **Цель:** отчёт о втором действии кнопки по удержанию OK, касанию, правой кнопке и клавише меню.
> **Статус:** сделано
> **Обновлено:** 2026-12-26
> **Связанные:** [решение 2026-12-26](../decisions.md), [контракт фокуса](../../spec/focus/contract.md), [элементы](../guide/reference/elements.md#context-menu), [расхождения](../dev/compose-differences.md)

## Сделано

- `<button onContextMenu={() => …}>`: синхронный; асинхронный — `KLOG0022`; на другом элементе — `K127` с позицией; проп компонента передаётся как `onClick`.
- Общий механизм — контроллер фокуса: `hold()` и предикат `holds` (веб `focus.ts`, Compose `KilnFocus.kt`). Отпускание после `hold()` ничего не доставляет; стрелка и Back отменяют press только у цели с удержанием.
- Веб: `context-menu.ts` (компилированный экран); `createDomFocus` меряет время сам и зовёт `controller.hold()`. Кнопка с обработчиком — отдельный `ContextButton`, файл `ui-context-menu.tsx` появляется только там, где событие есть.
- Compose: `KilnContextMenu.kt`. Кнопка в `FocusGroup` — таймер поверх контроллера; вне группы — свой press целиком.
- Выбор, которого задача не называла: долгое удержание кнопки мыши ничего не открывает (для мыши — правая кнопка).

## Проверки

| Что | Где | Результат |
| --- | --- | --- |
| Общий сценарий `context-menu.json` (36 состояний), 26 сценариев | `pnpm --dir conformance focus`, `FocusScenarioTest` | зелёные |
| Поведение в Chromium: удержание и повторы в открытый `<dialog>`, 6 отмен, клавиши, правая кнопка, касание CDP и синтетические события без `contextmenu` | `conformance/behaviour.mjs`, случаи `menu*` | зелёные |
| То же на скомпилированном Kotlin, плюс `:active` и accessibility | `CompiledBehaviourTest.menu*` | зелёные |
| Диагностики и проп компонента | `cli/test/ui.test.ts`, `KILN-56` | зелёный |
| Снимок против `base56.json` | `.orchestration/snapshot.mjs` | 471 запись, 0 отличий |
| Мутации | 12 поломок по одной строке | 11 пойманы; 12-я показала лишнее условие в `context-menu.ts`, оно убрано |
| Полный прогон | `.orchestration/checks.sh` | FULLRUN |
| privacy | `tools/check-privacy.py` | FULLPRIV |

Эмулятор tv34 (порт 5590, временное приложение в `local/`, не в git): `input keyevent --longpress DPAD_CENTER` — меню один раз, кнопка в `<dialog>` не нажата; Back возвращает фокус на карточку; `KEYCODE_MENU` открывает меню; `input swipe x y x y 800` — меню один раз, отпускание не нажимает; тап нажимает; свайп в сторону ничего не делает; кнопка без меню при `--longpress` ведёт себя как обычное нажатие; `FATAL EXCEPTION` нет. Телефонного AVD нет: касание проверено на TV-образе. Физические устройства, iOS Safari, Tizen и webOS не проверялись; iOS имитирован событиями без `contextmenu`.

## Найдено по пути (не менялось)

- На скомпилированном Android-экране кнопка **вне** `FocusGroup` не нажимается по OK: клавиши забирает хост экрана (проба в Robolectric, код `kilnFocusKeys` на `main`). Кнопка с `onContextMenu` вне группы по OK работает.
- Тест с касанием в `CompiledBehaviourTest` оставлял в главном цикле Robolectric работу, после которой `FocusScenarioTest` и `KilnFocusModifierTest` той же JVM не получали кадры. Цикл прокручивается внешним правилом после закрытия активности.
- В режиме касания Android первое `DPAD_CENTER` после запуска из `adb` ничего не нажимает, пока не нажата стрелка.
