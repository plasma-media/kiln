# KILN-18-R1 — независимое ревью

- `core/target/usage.ts:115`: синтетический `Box` с атрибутом `callback`, содержащим `Button`: `collectUsage` вернул только `Box`.
  Ожидалось также `Button`; обходить узлы в callback-атрибутах и другие вложенные формы атрибутов.
- `cli/src/index.ts:157`: на `fixtures/basic` с `targets: ["compose"]` и временным `compose.capabilities.Box = {unsupported: "test"}`: `check` выдал `KTGT0001`, `build` — нет.
  Ожидалась одинаковая проверка возможностей; вызывать `checkTarget` и в `build`.
- `core/parse/type-files.ts:34`: временный `node_modules/@plasma-media/kiln/unrelated.ts` с пустым списком типов распознан как тип Kiln; после удаления тот же путь всё ещё распознаётся.
  Ожидалось `false` в обоих случаях; проверять принадлежность конкретным файлам и не кешировать устаревшее существование.
- `core/parse/type-files.ts:34`: симлинк `node_modules/@plasma-media/kiln` на внешний каталог с `index.d.ts`, пустой список типов: результат `false`.
  Ожидалось распознавание установленного пакета; проверять исходный путь пакета и его реальные разрешённые файлы.

Остальные случаи задания, включая псевдонимы, таймеры, CSS, сравнение KCSS и границы пакетов, не проверены запуском примеров; выводы о них не сделаны.

## Решения по находкам

- **Атрибут kind `callback` (находка 1) — не исправляется.** `UiValue` (в `core/parse/ui.ts`) имеет ровно три вида: `value`, `classes`, `node`; вида `callback` у атрибута не существует — проба ревью построена на невозможной форме. При этом правка 1 обходит все реальные формы атрибутов (`value` → выражение, `classes` → `entries[].test`, `node` → узел) и `callback`-узлы (`setup` + `body`), так что вложенные формы всё равно покрываются.
- **Устаревшее существование в кэше (находка 3, вторая часть) — не исправляется.** Файлы во время одного запуска не удаляются, так что кэш `realpath` не устаревает в рамках запуска.
- **Находка 3, первая часть (`unrelated.ts` под путём пакета):** после правки 3 файл внутри каталога пакета всё ещё распознаётся — расположение пакета (`node_modules/@plasma-media/kiln/…` с `package.json` именем `@plasma-media/kiln`) и есть правило принадлежности; это ожидаемое поведение, не баг.

## Правки (коммиты в ветке воркера)

1. **`fb67fbe` — правка 1.** `core/target/usage.ts`: обход `component.setup`; выражения `value`/`conditional.test`; `setup` у `callback`; все значения атрибутов `tag` (`value`, `classes[].test`, `node`). Поиск строки `__kiln_timers` в `view.edits` удалён — таймер находится по выражению с настоящей позицией. `walkExpr`/`walkStmt`: проверка полноты через `never` — новый вид выражения/оператора роняет typecheck. Псевдонимы импорта разворачиваются через импорты модуля. `routes`/`translations` получают точные строки/столбцы: `TargetInput.sources` (тексты файлов, ключ — путь из `span`) заполняется в `analyze`. Тест `core/test/target/usage.test.ts`: все 27 возможностей каталога с точной позицией (список сверяется с `capabilities` — пропуск роняет тест и typecheck); псевдоним импорта, таймер в обработчике и в `createEffect`, `useQuery` в теле компонента, `Image` в `fallback` у `Show`, `Button` в `VirtualList`, вызов в тернарном операторе JSX, условный класс (`classes[].test`), точные позиции маршрутов/переводов через `analyze`.
2. **`d8117cb` — правка 2.** `cli/src/index.ts`: общая часть `check`/`build` вынесена в `prepare(configPath)`; `checkTarget` вызывается и там, и там (раньше `build` звал только `target.check`). Тест `cli/test/check.test.ts`: цель с неподдержанной `Box` даёт одинаковые диагностики в `check` и `build`, при ошибке сборки ничего не записывается.
3. **`12166ea` — правка 3.** `core/parse/type-files.ts`: вместо подстроки `"/node_modules/@plasma-media/kiln/"` — имя ближайшего `package.json` вверх от реального пути файла (`@plasma-media/kiln` или `@plasma-media/kiln-core`); точный список остаётся первым условием. Тесты `core/test/parse/type-files.test.ts`: копия пакета в `node_modules` — `true`; симлинк `node_modules/@plasma-media/kiln` на внешний каталог — `true`; чужой `app/src/core/api/x.d.ts` — `false`.

## Правка 1 после повторной проверки (координатор, `task_d9ac4ecffd05`)

Первая версия правки 1 не работала: `walkNode` передавал выражения атрибутов, `UiNode.value` и `conditional.test` прямо в `logicVisit`, который смотрит только верхний узел выражения — внутрь `arrowFn` (обработчик `onClick`) никто не заходил. Зонд координатора (`logFrame` в `onClick`, `setTimeout` в той же стрелке) не находил `logFrame` и `timers`.

Фикс: в `walkNode` во всех четырёх местах (`value`, `classes[].test`, узел `value`, `conditional.test`) вызывается `walkExpr(выражение, visit)` вместо `visit(выражение)` — обход уходит в тела стрелочных функций и блочные операторы.

Тест `core/test/target/usage.test.ts` переписан: раньше он был собран на вручную написанном IR, поэтому ошибку не увидел. Теперь каждый случай — настоящий исходник через `analyze(config)`, затем `collectUsage`; строка и столбец сверяются. Фабрики IR удалены. Временные проекты — в один каталог, партии экранов разбираются одним `analyze` на несколько файлов.

Обязательные случаи: зонд координатора; вызов внутри вложенной стрелочной функции (`logFrame` в стрелке внутри `onClick`); таймер в `createEffect`; `logFrame` в тернарном операторе внутри `onClick`; `Button` внутри `VirtualList`; `Image` в `fallback` у `Show`; хук под псевдонимом (`useNavigate as nav`). Плюс все 27 возможностей каталога с точными позициями — список сверяется с `capabilities`, пропуск роняет тест и typecheck.

### Мутация

Возврат `visit(value.expression)` вместо `walkExpr` в ветке атрибутов (`value.kind === "value"`):

```
$ node --test core/test/target/usage.test.ts   # мутация применена
✖ зонд ревью: ... AssertionError [ERR_ASSERTION]: возможность «logFrame» не найдена
✖ все 27 возможностей каталога ... AssertionError: возможность «logFrame» не найдена через analyze
✖ обязательные случаи ... AssertionError: возможность «logFrame» не найдена
ℹ tests 3  pass 0  fail 3
$ # мутация откатана
ℹ tests 3  pass 3  fail 0
```

Проверки после правок: 180 тестов (старый usage-тест имел 9 тестов на фабриках IR, новый — 3 через `analyze`), снимок совпадает с `/tmp/k16/base18.json` (единственное отличие — прежнее, дом-лог `kiln-plasma`), `check-spec` OK, `check-privacy` — 0 хитов.
