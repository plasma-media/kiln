# KILN-32 — свои хуки, общее состояние, контекст, общий кеш запросов

> **Статус:** выполнено; отличия, оставшиеся вне объёма, — в §5
> **Дата:** 2026-12-23
> **Связанные:** [логика](../dev/logic.md), [интерфейс](../dev/ui.md), [данные](../dev/data.md)

## 1. Зонд до правок

`.ts` с `useCounter` и `.tsx` с локальным `useLocal`, `kiln build --target compose` на `8b376b1`:

```
hooks.ts:1:10: error KLOG0012: Union without a discriminant is not supported: no common literal tag field.
hooks.ts:4:17, 4:29, 5:30: error KLOG0012 (то же сообщение)
screens/Probe.tsx:5:23: error KLOG0023: Kiln hook createSignal() is not supported outside a component; call it in a component and pass the value as a parameter.
```

Настоящая причина `KLOG0012` — типы импортированных `createSignal`/`Setter` разбирались как переносимые.

## 2. Что сделано

| Пункт | Решение | Коммиты |
| --- | --- | --- |
| Свои хуки, `useQuery(options())` | `core/parse/hooks.ts` находит хуки по вызовам; тело понижается тем же путём, что установка компонента; Compose — `@Composable` (с результатом — без своей области пересборки, без результата — `@NonRestartableComposable`), веб — исходник | `dbbc2aa`, `bb4b425` |
| Состояние модуля | `kilnModule_createSignal`/`createMemo`; запись из фонового потока передаётся главному | `e4760c0` |
| Контекст | `createContext`/`useContext`/провайдер; `ContextNotFoundError` | `031a58a` |
| Общий кеш | один клиент на приложение, `useQueryClient` | `c9b63a1` |

Стоп-условие не сработало: анализатор расширен (режим «тело хука»), не переделан.

Проверено запуском Solid 2.0.6: без владельца сигнал и memo работают, `createEffect` живёт вечно (предупреждение), `useContext` бросает `NoOwnerError`; без провайдера и умолчания — `ContextNotFoundError`; `value` провайдера не реактивен; `undefined` даёт умолчание, `null` остаётся `null`.

Исправлено по пути (старые дефекты, без них приёмка не выполнялась):

- Compose: `setValue(() => next)` сохранял саму лямбду; Solid её вызывает.
- Веб: `<Errored>` печатал `function () { [native code] }` вместо сообщения (Solid 2 отдаёт ошибку аксессором).
- Таймер в установке компонента заводился заново на каждой пересборке Compose.

## 3. Отличия снимка вывода

`.orchestration/base32.json`, 447 записей, ошибок сборки 0: 6 отличий, все — `dom/ui-primitives.tsx` (починка `<Errored>` из §2). Тот же фрагмент — в `cli/test/golden/ui/ui-primitives.mjs`.

Изменены ожидания старых тестов, закреплявших запрет, который снят решением владельца: `item19a-r2` (верхний `createSignal` теперь состояние модуля), `item5` (функции с хуками — свои хуки; амбиентный `navigate` остаётся `KLOG0023`), `platform` (`usePlatform` в функции делает её хуком).

## 4. Проверки и мутации

Общий проект `conformance/hooks-project`: Compose — `CompiledHooksTest` (10 тестов, Robolectric), веб — `conformance/hooks.mjs` (Chromium через Vite, в `pnpm --dir conformance ui`). Диагностики — `cli/test/hooks.test.ts`. Пересборки `Inline` и `ViaHook` совпали по счётчикам.

| Мутация | Цель | Поймана |
| --- | --- | --- |
| нет запрета в условии; после раннего `return` | frontend | `hooks.test.ts` |
| клиент запросов на компонент | Compose | «один запрос на двух читателей» |
| запись из фона без главного потока | Compose | пропущенный запуск эффекта |
| `value` провайдера без `remember` | Compose | `second` вместо `first` |
| оператор хука без `once`; объявление без `once` | Compose | 127 тиков таймера; Compose не успокаивается |
| проверка контекста всегда успешна | Compose | `<Errored>` не получает ошибку |
| `String(accessor)` в `<Errored>` | DOM | текст ошибки |
| `close()` общего клиента чистит всё | DOM | `none none` |
| путь импорта модуля с хуками | DOM | экран не грузится |
| таймер хука без владельца | DOM | тики не идут |

Мутация «оператор без `once`» сначала выжила: хук с результатом `Unit` был пропускаемым composable. Исправлено, после этого ловится.

Полный прогон `checks.sh` — см. §6.

## 5. Осталось отличием или не сделано

- **Простое значение из параметра.** `useTitle(props.id)` или `const x = props.id` в установке: Solid берёт значение один раз, Compose — на каждой пересборке. То же с `queryKey`: на вебе литерал `useQuery({...})` читается один раз. Так было и до задачи; сборка это не запрещает.
- **Операторы-выражения в установке компонента** (не хука, не таймер) Compose повторяет на каждой пересборке.
- **Синхронная запись сигнала в `queryFn`** до первого `await`: на вебе `REACTIVE_WRITE_IN_OWNED_SCOPE` (запрос стартует во время установки), на Android проходит.
- **Модули с хуками на вебе** копируются из исходника: без проверок `Int` и неявного сигнала отмены. Передача скрытого сигнала из обычного модуля логики в такую async-функцию не проверялась.
- **Обобщённый хук с безымянным объектом** — `KLOG0014`; контекст без умолчания в условии, слоте или не по имени — `KLOG0026`.
- Устройства и эмулятор не использовались.

## 6. Полный прогон

`K=<worktree> bash .orchestration/checks.sh`, 21 строка `exit=0`:

```
install exit=0 0s
typecheck exit=0 1s
plasma exit=0 39s
rt-logic exit=0 53s
nodetest exit=0 55s
h-golden exit=0 5s
h-variants exit=0 79s
h-focus exit=0 1s
rt-compose exit=0 88s
h-contracts exit=0 2s
gplugin exit=0 4s
androidapp exit=0 30s
kilnhome exit=0 10s
testdiff exit=0 31s
h-ui exit=0 132s
h-scenario exit=0 3s
webapp exit=0 0s
why-ts exit=0 0s
why-lcss exit=0 1s
spec exit=0 0s
privacy exit=0 0s
```

Первый прогон дал `h-ui exit=1`: `plasma-row.mjs` (замер порядка анимации по времени) под нагрузкой параллельных сборок; отдельно прошёл 3 раза из 3, повторный полный прогон зелёный.
