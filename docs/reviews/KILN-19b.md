# KILN-19b: новые функции каталога JS

> **Цель:** отчёт исполнителя по пунктам задания KILN-19b.
> **Статус:** на приёмке
> **Обновлено:** 2026-12-23
> **Связанные:** [каталог функций](../dev/js-catalog.md), [решения](../decisions.md)

## По пунктам задания

| Пункт | Состояние | Где проверено |
| --- | --- | --- |
| Остаток раунда 3 (первый коммит) | сделано | `fixtures/item19b`, `cli/test/item19b.test.ts`, фикстуры `19b_*` |
| 1. Числа | сделано | `19b_to_fixed*`, `19b_to_string`, `19b_number_*`, `19b_random`, `19b_sin_cos` |
| 2. Массивы | сделано | `19b_splice*`, `19b_shift_unshift`, `19b_reverse_flat`, `19b_fill`, `19b_array_from`, `19b_index_callbacks`, матрица 19a |
| 3. Строки | сделано | `19b_char_at`, `19b_from_char_code`, `19b_uri_*` |
| 4. `console`, `Date.now`, `structuredClone` | сделано | `19b_console`, `19b_date_now`, `19b_structured_clone*`, негативные `19b_clone_*` |
| 5. Несколько spread и `Object.assign` | сделано | `19b_spread_*`, негативные `19b_assign_*`, `19b_spread_optional_nullable` |
| Чтение по индексу за границей | сделано; проверка через переменную — на приёмке | `19b_index_*`, `19b_maybe_*` |
| `docs/dev/js-catalog.md`, этот отчёт | сделано | разделы 7 и 8 каталога |

## Решения исполнителя, которые стоит проверить

- `charAt()` и `charCodeAt()` без аргумента: ошибка TypeScript, фикстуры на этот случай нет (в задании `i?`).
- `console.log`: веб для `.ts` соединяет аргументы сам, чтобы `%s` не подставлялся. `undefined` в аргументах — ошибка с подсказкой `x ?? null`; spread — ошибка.
- `Date.now()` в `.tsx`: веб берёт исходник, поэтому вызов заменяется правкой на часы Kiln.
- «Проверяемое» чтение по индексу — список форм в разделе 7 каталога. Контекстный тип аргумента не учитывается: необязательный параметр с умолчанием получил бы `Double?` и перестал бы компилироваться.
- IR: у `objectLiteral` поле `parts` вместо `spread` и `fields`; у `structuredClone` — `cloneShapes`; у `index` — `safe`.

## Изменённые существующие проверки

Конструкции стали разрешены заданием:

- негативные: `58_object_assign_unsupported` → `58_object_assign_target`; `106_number_to_string` теперь `toString(2)`; `119_console_log` → `119_console_warn`; `125_math_random` → `125_math_tan`; `132_find_ident_two_params` → `132_find_ident_three_params`;
- `cli/test/item19a-r3.test.ts`: у случая «скобки» три параметра колбэка.

## Исправлено попутно (ошибки были до задачи)

- `delay` и `now()` в коде компонентов Compose оставались неразрешёнными именами.
- Запись `d[k] = v` в словарь: веб выдавал неразбираемый JS, Compose — некомпилируемый Kotlin.

## Найдено и не исправлено (было до задачи)

Список первой сдачи закрыт в разделе «Приёмка». Что осталось — там же.

## Проверки

- Полный набор: `K=<worktree> bash <main>/.orchestration/checks.sh` — все строки `exit=0`. Первый прогон дал `rt-logic exit=1` с оборванным логом (две строки от демона Gradle); отдельный запуск и повтор полного набора прошли, причина не установлена.
- Снимок: `node .orchestration/snapshot.mjs . <out>.json`, 446 записей, ошибок сборки 0. Отличия от `/tmp/k16/base19b.json`:
  - `logic-ir.json` у `kiln-home`, `kiln-plasma`, `kiln-flex` — новая форма `objectLiteral` (`parts`) и пометка `safe`;
  - `FixtureLogic.kt` и `fixture.mjs` у `kiln-home` и `kiln-plasma` — `rows[0].items[0]` в функции с результатом `… | null` читается без исключения.
- Android-модуль фикстур: `./gradlew -p fixtures/android-app compileDebugKotlin` — успешно.

### Мутации

Каждая вносилась по одной, `pnpm --dir conformance run test:diff` падал, исходник восстановлен.

| Мутация | Где | Что упало |
| --- | --- | --- |
| `HALF_EVEN` в `toFixed` | Kotlin | `19b_to_fixed` |
| `toDouble` без проверки формы | Kotlin | `19b_number_string` |
| `splice` без обрезки | Kotlin | `19b_splice`, `IndexOutOfBoundsException` |
| `encodeURIComponent` через `URLEncoder` | Kotlin | `19b_uri_encode`, `19b_uri_decode` |
| spread в обратном порядке | анализатор | `19_rec_spread` |
| `structuredClone` без копии вложенного массива | эмиттер Compose | `19b_structured_clone` |
| индекс без пометки `safe` | анализатор | `19b_index_number` |
| дробный индекс округляется | Kotlin | `19b_index_*` |

Аппаратной проверки не было: задание её не требует.

## Приёмка

| № | Состояние | Что сделано | Где проверено |
| --- | --- | --- | --- |
| 1 | сделано | приёмник и аргументы вычисляются один раз на обеих целях; тест строится из каталога, метод без шаблона его роняет | `fixtures-positive-19b-receivers.ts` |
| 2 | сделано | переменная от чтения по индексу, которую проверяют, становится nullable | `19b_maybe_*`, `fixtures/item19b` |
| 3 | сделано | `new Map` / `new Set` из пар, массива, `Map`, `Set`, строки; порядок и повтор ключа как в JS | `19b_new_map`, `19b_new_set`, `19b_set_from_tuple` |
| 4 | сделано | запись поля — `KLOG0015`; фикстуры, bench и макеты полей не пишут (собраны все `*kiln.config.json`), спрашивать не о чем | `19b_field_*`, `19b_array_length` |
| 5 | сделано | `+=`, `++`, `??=` по словарю; заодно `d.a` | `19b_dict_compound*` |
| 6 | сделано | сужение по пути приводит к варианту; общее поле читается по варианту | `19b_narrow_*` |
| 7 | сделано | см. ниже | `19b_tuple_*` |
| 8 | сделано | литералы берутся из исходного текста; в типе и имени поля — ошибка | `19b_lone_surrogate`, `19b_surrogate_*` |
| 9 | сделано | одна ошибка `KLOG0023` на литерал объекта или массива | `19b_console_object`, `19b_console_array` (поле `only`) |
| 10 | сделано | тексты V8; счётчик усекается (`repeat(-0.5)` раньше бросал) | `19b_repeat_errors` |

Найдено по тем же классам и закрыто:

- кортежи были сломаны не только с четырёх элементов: `[number]`, `[number, ...number[]]`, `[number, string?]` не компилировались; пара или тройка молча попадала туда, где ждут массив; `JSON.stringify` и шаблон печатали её по-котлиновски;
- сырой `\r` из шаблона веб читал как `\n`;
- разовый `rt-logic exit=1` первой сдачи: вероятная причина — нехватка памяти `kotlinc` на растущем наборе фикстур (`GC overhead limit exceeded` воспроизвёлся). Добавлен `targets/compose/runtime/logic/gradle.properties` с `-Xmx2g`. Что в тот раз упало именно по этой причине, не доказано.

Изменённое поведение: `KilnError` получил имя (по умолчанию `Error`), его задаёт только `repeat()`.

Найдено и не исправлено:

- запись и `Map` в шаблоне или `String()` принимаются, а Compose печатает не `[object Object]` — тот же класс «молча неверно», в пункты не входил; решить, делать ли ошибкой;
- `Set` / `Map` с ключами-записями: по содержимому в Compose, по ссылке в JS;
- `1 + v` при отсутствующем `v` — исключение на обеих целях вместо `NaN`.

Снимок (`/tmp/k16/base19b.json` и перед приёмкой): от снимка перед приёмкой отличий нет.

Проверки приёмки: `K=/path/to/worktree bash <main>/.orchestration/checks.sh`, результат — ниже.

- Первый полный прогон: все строки `exit=0`, кроме `rt-logic exit=1`. В логе только `LogicDifferentialTest.allDifferentialFixturesMatchExpectedOnJvm` и `AssertionError at LogicDifferentialTest.kt:70`; `testdiff` того же прогона — `exit=0`.
- Отдельный `./gradlew -p targets/compose/runtime/logic test --no-daemon --rerun-tasks` — успешно; ещё пять раз под нагрузкой процессора — успешно.
- Повторный полный прогон: все строки `exit=0`.
- Причина разового падения не установлена: какая фикстура разошлась, в логе не было. Это не нехватка памяти (компиляция прошла). Предположение, не проверено: асинхронная фикстура зависит от нагрузки. В `build.gradle.kts` включён `testLogging.exceptionFormat = FULL`, следующий раз расхождение останется в логе.

## После слияния `main` (KILN-21)

- Свёртка платформ (`core/target/platform.ts`) читала прежнюю форму `objectLiteral` — это роняло `nodetest` (два теста платформ) и `rt-compose`. Других обходов старой формы в `core`, `targets`, `cli` не найдено.
- В формы `conformance/scripts/platform-screens.mjs` добавлены `h-spread`, `h-source`, `h-assign` и сокращённая запись рядом со `...`; `CompiledPlatformTest` ждёт три новые метки.
- `h-ui` (`Execution context was destroyed`): после исправления полный прогон дал `exit=0`. Не воспроизвёлся в 3 обычных прогонах, 3 с удалённым кэшем `.vite` и 6 параллельно с тестом платформ. Связь с ошибкой свёртки не найдена (`ui.mjs` не использует `usePlatform`); причина не установлена.
- Шаблонная строка и `String()` от записи, объединения, словаря, массива, кортежа, `Map`, `Set` — `KLOG0023`. Кортеж считается массивом, поэтому из фикстуры `19b_tuple_forms` убраны `String(pair)` и шаблон от тройки. `join()` по записям, `Map`, `Set` печатался так же неверно — тоже ошибка.
- Полный `checks.sh` после этих правок: все строки `exit=0`; `pnpm test` — 216 из 216.
