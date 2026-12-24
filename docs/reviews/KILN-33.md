# KILN-33: собралось — работает, четыре дыры

> **Цель:** отчёт исполнителя по KILN-33.
> **Статус:** действует
> **Обновлено:** 2026-12-24
> **Связанные:** [контракт фокуса](../../spec/focus/contract.md), [логика](../dev/logic.md), [фокус](../dev/focus.md)

Ветка `kiln-33`, база `e0d4856`. `spec/focus` не менялся.

## Что сделано

### 1. Чтение сигнала в теле компонента: `KLOG0027`

Ошибка сборки, не предупреждение: значение молча не обновляется, Solid предупреждает только во время работы. Проверка — `core/parse/reactivity.ts`: тела компонентов, своих хуков и слотов; аксессоры, поля пропсов (и через деструктуризацию, `omit`, `merge`), функции проекта, читающие сигналы. Не считаются: функции, разметка, `untrack`, пропсы `initial*`/`default*`/`static*`. В параметрах хуков (`useQuery`, `useBackHandler`, свои хуки) пропсы и параметры маршрута разрешены, сигналы, мемо и результаты запросов — нет.

Сработало на своих экранах и исправлено через `untrack` (вид не менялся): `bench/ui-proto/kiln-home` и `kiln-plasma` `Home.tsx` (`queryKey` от `baseUrl()`), `conformance/hooks-project/src/screens/Once.tsx`, `fixtures/basic/src/screens/Trace.tsx`, `fixtures/item5/app/screens/Helpers.tsx`. В `cli/test/ui.test.ts` вход случая F2 обёрнут в `untrack`.

### 2. Имя раньше объявления (Android) и `KLOG0028`

`core/logic/forward.ts` объявляет такое имя в начале блока (`var x by KilnLater<T>()`), присваивает на месте; функция-объявление поднимается, только если вызвана выше своего места. Вызов до инициализации (в JS `ReferenceError`) — `KLOG0028`, `core/parse/initialization.ts`.

По дороге нашёл и исправил свой же регресс: в `Screen_Home` обоих бенчмарков поднятая функция стояла раньше объявления сеттера, Kotlin не компилировался. Полный Kotlin до пункта 4 не гонялся. Теперь в `Home` нет ни одного `KilnLater`.

### 3. Типы из файла с кодом под `import type`

`core/parse/index.ts` собирает такие файлы, `core/logic/analyzer.ts` берёт из них только типы (`typesOnly`).

### 4. Пульт

Веб: `targets/web/runtime/src/screen-focus.ts` — один контроллер на документ; `FocusGroup` вынесен в `dom/ui-focus.tsx` и есть только у экранов с группами. `createDomFocus` помечает свой корень `data-kiln-focus-host`, группы внутри него контроллер пропускает.

Android: сверка показала, что форму из `fixtures/eval28` пультом пройти было нельзя. Исправлено в `targets/compose/runtime/ui`:

- поле ввода с `id` не было целью фокуса, его `initialFocus` не действовал, up/down из него не уходили;
- `spatial` не работал в скомпилированных экранах: центры целей никто не публиковал;
- открытый диалог переносил фоновую группу в свой слой;
- `initialFocus` диалога гасился правилом «один раз на экран»;
- left, right, Enter и пробел в поле ввода теперь остаются редактору.

Проверка: `conformance/remote.mjs` и `CompiledRemoteTest` идут по одному `conformance/remote.expected.json` (рецепт рядов из `docs/guide/reference/lists.md` как есть; форма и диалог `fixtures/eval28/profile`). Chromium отдельно проверяет Back, каретку, Tab, Shift+Tab, мышь и страницу без групп. `movies` из eval28 не проходился.

## Прогоны

`K=<worktree> bash .orchestration/checks.sh` (на коде `68f264b`):

| шаг | exit | с |
| --- | --- | --- |
| install, typecheck | 0 | 0 |
| nodetest (`pnpm test`, 422/422) | 0 | 113 |
| h-golden, h-variants, h-focus, h-contracts, h-ui, h-scenario, webapp | 0 | 5, 81, 1, 3, 150, 3, 1 |
| rt-logic, gplugin, androidapp, kilnhome, plasma, testdiff | 0 | 70, 84, 38, 42, 90, 32 |
| why-ts, why-lcss, spec (82 диагностики), privacy | 0 | 0, 0, 0, 2 |
| **rt-compose** | **1** | 97 |

`rt-compose`: упали `FocusScenarioTest` и `KilnFocusModifierTest` (2 из 161), примерно каждый третий прогон. На базовом рантайме 6/6 зелёные, без формы из нового теста — тоже. Причина в новом тесте: сфокусированное текстовое поле переживало тест в общем процессе Robolectric. После `@After`, убирающего экран: 6/6, после последних правок теста ещё 3/3 (`./gradlew -p targets/compose/runtime/ui testDebugUnitTest --rerun-tasks --no-daemon`). Механизм (вероятно, `InputMethodManager`) — предположение.

После `checks.sh` менялись только `CompiledRemoteTest.kt` и `remote.expected.json`; перепроверены три прогона выше и `PLAYWRIGHT_BROWSERS_PATH=/tmp/kiln04b-playwright node conformance/remote.mjs` (exit 0, 15 с). Полный `checks.sh` целиком на них не повторялся.

## Мутации

| мутация | упало |
| --- | --- |
| нет поиска чтений | случаи `KLOG0027` в `reactivity.test.ts` |
| нет объявления наперёд; нет подъёма функций | `KILN-33/2` в `forward.test.ts` |
| нет поиска ранних вызовов | случаи `KLOG0028` |
| типы не собираются | `KILN-33/3` |
| веб: нет слоя диалога; нет прокрутки списка; нет `initialFocus`; нет Back; стрелки забирают каретку | `conformance/remote.mjs` |
| `ui-focus.tsx` выдаётся всегда | `KILN-33/4` в `forward.test.ts` |
| Android: поле не цель; нет центров; один `initialFocus` на экран; редактор не держит клавиши | `CompiledRemoteTest` |

В круге 1 выжили две (стрелки на вебе при группах без доступной цели; слой группы на Android читается живым). В круге 2 обе убиты, см. ниже.

## Снимок против `base33.json`

477 записей, ошибок сборки 0. Отличия:

- `Trace`, оба `Home` (Compose, DOM, карты, `ir.json`): `untrack` из пункта 1;
- DOM всех конфигов с `FocusGroup`: новый `dom/ui-focus.tsx`, `FocusGroup` ушёл из `ui-primitives.tsx`, импорты и карты экранов.

Снимок снят до правки «поднимать только вызванные раньше»; она меняет Compose только там, где есть такие функции (`Home`, проверено: `KilnLater` — 0).

## Найдено, не исправлено

- Рецепт рядов, вызванный из компонента-обёртки (`<Example rows={rows}/>` внутри другого экрана), падает на Android: `Asking for intrinsic measurements of SubcomposeLayout` из `KilnFlex`. Как сам экран — работает. `KilnFlex.kt` не менялся.
- `const rows: Row[] = ids.map(id => ({ … }))` с локальным типом записи: Kotlin `MutableList<Row>` против `MutableList<Rec_2>`; аннотация колбэка в тесте не помогла, в тесте данные строятся в Kotlin.
- `VirtualList` в dev-сборке веба даёт предупреждения Solid `EFFECT_RELAY_TEAR`; в `remote.mjs` отфильтрованы.

## Круг 2

Полный прогон координатора на `f84884c` — 21/21; пробы нашли шесть дефектов.

1. `core/parse/reactivity.ts`: вместо `getParameters().length` читалась арность метода, вызов проп-функции с параметром давал ложный `KLOG0027`.
2. Android: имя раньше объявления в теле компонента и хуке давало `remember { KilnLater<T>() }`, Kotlin не выводил делегат. Теперь `remember<KilnLater<T>> { KilnLater() }`; все виды имён — `fixtures/kiln33` (`Later.tsx`, `use-later.ts`), их компилирует `android-app`.
3. Цель в фокусе удалена или выключена: фокус на соседе по тому же индексу (последняя — на предыдущей). Группа обновляется на месте (`updateGroup` в `focus.ts` и `KilnFocus.kt`), порядок групп и память не теряются. Если платформа успела сбросить фокус раньше, помнится его место (`released`). Следствие: фокус сняли щелчком мимо, затем цель исчезла — фокус придёт на соседа.
4. Android: `initialFocus` считается занятым, только пока жива хоть одна из групп, при которых он применён; замена экрана через `<Show>` даёт фокус на `n2`, как на вебе.
5. `useBackHandler` без маршрутов работает на обеих целях: больший `depth` раньше, при равном — последний зарегистрированный. Веб — `targets/web/runtime/src/back.ts` (`Escape`, `GoBack`, `BrowserBack`, коды 10009 и 461), Android — `OnBackPressedCallback`. Необработанный Back уходит системе или браузеру, слой фокуса при открытом диалоге не меняется. С маршрутами поведение прежнее. Обновлены `docs/guide/reference/focus.md`, `docs/dev/routes.md`, `llms.txt`.
6. Страница `paths` в `conformance/remote.expected.json` — одна на обе цели. Выжившие мутации: веб — экран `Idle` в `remote.mjs`; Android — шаги `paths` с `a1` (меняет `targets` фоновой группы при открытом диалоге).

Мутации круга 2 (упали все):

| мутация | упало |
| --- | --- |
| снова арность вместо числа параметров | `reactivity.test.ts` |
| веб: группа не обновляется на месте; нет регистрации Back; нет `depth`; нет порядка; `preventDefault` всегда; стрелки при недоступных целях | `conformance/remote.mjs` |
| веб: нет `released` | `targets/web/runtime/test/focus.test.ts` (страница `paths` её не ловит) |
| Android: группа не на месте; нет `released`; `initialFocus` не следит за живыми группами; нет `depth`; нет порядка; Back снимает слой диалога; слой группы читается живым | `CompiledRemoteTest` |

Прогоны круга 2: `K=<worktree> bash .orchestration/checks.sh` на коде `b8ce0e2` — 21/21, exit 0 (`pnpm test` 425/425; `rt-compose` 106 с, `h-ui` 159 с, `nodetest` 116 с).

Падение `h-ui` у координатора (`page.reload: net::ERR_ABORTED`): плагин Vite слал `full-reload` из `buildStart`, когда клиентов нет, Vite отдавал его первой странице, и та перезагружала себя наперегонки с `reload()`. Оптимизация зависимостей ни при чём. Стартовая сборка больше не шлёт `full-reload`; `remote.mjs` берёт холодный `cacheDir` внутри `.remote-generated`. Без правки на холодном кэше упали 2 прогона из 3, с правкой — 10/10 (5 под gradle), `h-ui` целиком exit 0.

Не проверено в круге 2: жест «назад» и кнопка Back на устройстве (в тесте — `dispatchKeyEvent` в Robolectric), коды Tizen/webOS.

## Не проверено

Физические ТВ и эмулятор; клавиши Tizen/webOS (коды по памяти, не сверены с документацией); экранная клавиатура на ТВ при `initialFocus` на поле; цена `spatial` (перекомпозиция при смене центров).

## Версии и файлы

Node v26.15.0, Chromium 145 (Playwright 1.58.2), Robolectric 4.16.1. Изменено 67 файлов: `git diff --stat e0d4856..HEAD`.
