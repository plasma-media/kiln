# Компилятор логики Kiln

> **Цель:** компилировать переносимые модули TypeScript (`.ts`) из профиля логики Kiln в Kotlin (Android/JVM) и JS (веб) с одинаковой семантикой, диагностикой профиля и картами исходников.
> **Статус:** действует
> **Обновлено:** 2026-12-21 · **Решения:** 2026-12-21
> **Связанные:** [решения](../decisions.md), [архитектура](../architecture.md), [сборка](build.md), [отчёт KILN-06](../reviews/KILN-06.md)

## 1. Поддерживаемый профиль и примеры понижения

Единственным источником типов выступает checker `tsrs` (`tsrs/sync`, `tsrs/ast`). Семантика операций выводится из типов и символов checker, а не из текста исходника.

| Конструкция TS | Kotlin (Android/JVM) | JS (веб) |
| --- | --- | --- |
| `const` / `let` | `val` / `var` | `const` / `let` |
| Функции, стрелочные функции, замыкания, generics | `fun <T>`, лямбды с именованным `return@label`, per-iteration захват в `for` | Функции / стрелочные функции (типы стёрты) |
| Записи (`type User = { id: string; name: string }`) и `{ ...u, name: "Bob" }` | `data class User(...)` и `u.copy(name = "Bob")` | Plain objects и object spread |
| Discriminated union + `switch (s.kind)` | `sealed interface` + `data class` варианты + exhaustive `when` | Plain objects + `switch` |
| `?.`, `??`, `null` | Nullable `T?`, `?.`, `?:` | `?.`, `??`, нормализация `undefined` → `null` на границах |
| Шаблонные строки | Конкатенация с `kilnToString(...)` (`1` → `"1"`, не `"1.0"`) | Шаблонные строки |
| Массивы (`map`, `filter`, `reduce` с seed, `find`, `sort` с компаратором) | `MutableList<T>`, `kilnArraySort` (стабильный TimSort, `NaN` → `0`) | `Array`, `kilnArraySort`, `find(...) ?? null` |
| `Map<K, V>` / `Set<T>` | `LinkedHashMap` / `LinkedHashSet` с нормализацией ключа `-0.0 → 0.0` | `Map` / `Set` |
| `number` | `Double` (IEEE 754: `NaN`, `-0`, `/ 0`, `%`, `kilnFormatNumber` по ECMAScript) | JS `number` |
| Явный `Int` (`import { int, intAdd, type Int } from "@kiln/logic"`) | `kotlin.Int` + `kilnIntAdd` (`Math.addExact`, исключение `IntOverflow`) | Бренд-тип `number & { readonly __kilnBrand: "Int" }` + проверка `[-2147483648, 2147483647]` |
| `async` / `await` и `AbortSignal` | `suspend fun`, `coroutineScope`/`async`, `KilnAbortController`/`KilnAbortSignal` (двусторонняя отмена) | `async`/`await`, `AbortController`, `kilnDeferred` для не-awaited задач |
| `try` / `catch` / `finally` и `throw expr` | `KilnThrownException(expr)`, в `catch` обязательный проброс `CancellationException` | `throw expr`, в `catch` обязательный проброс `isKilnAbortError(e)` |
| Время (`now()`, `monotonicNow()`) | `kilnNow()` / `kilnMonotonicNow()` с подменяемым `KilnClock` | `now()` / `monotonicNow()` с подменяемым `KilnClock` |

### Пример понижения

Исходник (`golden.ts`):

```ts
import { int, intAdd, type Int } from "@kiln/logic";

export type Shape =
  | { kind: "circle"; r: number }
  | { kind: "rect"; w: number; h: number };

export function area(s: Shape): number {
  switch (s.kind) {
    case "circle":
      return 3.14 * s.r * s.r;
    case "rect":
      return s.w * s.h;
  }
}

export function nextPage(p: Int): Int {
  return intAdd(p, int(1));
}
```

Сгенерированный Kotlin (`GoldenLogic.kt`, фрагмент):

```kotlin
sealed interface Shape {
    val kind: String
}

data class Shape_circle(
    override val kind: String = "circle",
    val r: Double
) : Shape

data class Shape_rect(
    val h: Double,
    override val kind: String = "rect",
    val w: Double
) : Shape

fun area(s: Shape): Double {
    when (s) {
        is Shape_circle -> {
            return ((3.14 * (s as Shape_circle).r) * (s as Shape_circle).r)
        }
        is Shape_rect -> {
            return ((s as Shape_rect).w * (s as Shape_rect).h)
        }
    }
}

fun nextPage(p: Int): Int {
    return kilnIntAdd(p, kilnInt(1.0))
}
```

## 2. Запреты профиля и диагностика (`KLOG0001`–`KLOG0018`)

Все коды зарегистрированы в [`spec/diagnostics.json`](../../spec/diagnostics.json) и выводятся в формате `file:line:col: error KLOGxxxx: ...` (позиции UTF-16, нумерация с 1):

| Код | Что запрещено |
| --- | --- |
| `KLOG0001` | Классы (`class`), наследование (`extends`, `super`) |
| `KLOG0002` | `this` |
| `KLOG0003` | `get` / `set` аксессоры |
| `KLOG0004` | Нестрогое сравнение `==` / `!=` |
| `KLOG0005` | Неявные приведения: `+` строки с не-строкой, не-`boolean` в условиях `if`/`while`/`for`/`?:`/`!`/`&&`/`||`, арифметика и унарный `+`/`-` над не-числами |
| `KLOG0006` | Тип `any` (явный или выведенный checker) |
| `KLOG0007` | Непроверенные `as` (кроме `as const`), `<T>x` и non-null `!` |
| `KLOG0008` | `Proxy` |
| `KLOG0009` | `eval` и `Function` |
| `KLOG0010` | Динамический `import()` |
| `KLOG0011` | Импорт произвольных сторонних npm-пакетов (разрешены локальные модули, пути из `tsconfig` внутри проекта и `@kiln/logic` / `@plasma-media/kiln-runtime-web`) |
| `KLOG0012` | Union без общего поля-дискриминанта с литеральными значениями (разрешены `T \| null`, литеральные объединения и discriminated unions) |
| `KLOG0013` | `Date`, `new Date()`, `Date.parse` |
| `KLOG0014` | Неподдержанные конструкции (`var`, `for..in`, `with`, `delete`, `in`, `arguments`, `yield`, `enum`, деструктуризация параметров, вычисляемые ключи) |
| `KLOG0015` | Неподдержанные вызовы (`sort()` без компаратора, `reduce()` без начального значения) |
| `KLOG0016` | Неисчерпывающий `switch` по discriminated union |
| `KLOG0017` | `return` внутри `finally` |
| `KLOG0018` | Неподдержанные типы (`symbol`, `bigint`, несовместимые пересечения) |

## 3. IR логики и пакет `packages/logic`

Пакет [`@plasma-media/kiln-logic`](../../packages/logic/src/ir.ts) отделён от IR разметки (`packages/ir`):

- `LogicType` — структурное представление типов из checker `tsrs` (без парсинга `typeToString`).
- `LogicSymbol` и `LogicScope` — лексические области, флаги изменяемости и списки захваченных переменных (`captures`, используются для per-iteration захвата в циклах `for`).
- `CallEffects` — `{ async, canThrow, cancellable }` на функциях и вызовах.
- `Span` и `lineStarts` — полуоткрытые смещения UTF-16 для карт исходников.
- `LogicProjectIr` сериализуется детерминированно в `logic-ir.json`.

## 4. Рантайм

- **Веб:** [`packages/runtime-web/src/logic.ts`](../../packages/runtime-web/src/logic.ts) — `Int` и арифметика с проверкой переполнения, `KilnClock` (`now`, `monotonicNow`, `setClock`, `resetClock`), `KilnAbortError`/`isKilnAbortError`, `delay`, `withAbort`, `withScopeAbort`, `kilnDeferred`, `kilnArraySort`, `errorMessage`.
- **Android/JVM:** [`packages/runtime-compose/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt`](../../packages/runtime-compose/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt) (пакет `app.kiln.logic`).
  - **Выбор размещения:** хелперы размещены в отдельном пакете `app.kiln.logic` внутри `packages/runtime-compose` (с явной зависимостью `kotlinx-coroutines-core:1.11.0`, совпадающей с Plasma), а не в отдельном Gradle-модуле `runtime-logic`. Это избавляет приложения (`fixtures/android-app`, Plasma) от дополнительного `includeBuild` при сохранении чистой границы пакета без зависимостей от Compose UI; при необходимости вынести `app.kiln.logic` в отдельный pure-JVM модуль можно без смены импортов сгенерированного кода.
  - **Двусторонняя отмена:** `kilnWithAbort(signal)` отменяет корутину при `controller.abort()`; `kilnWithScopeAbort` привязывает `KilnAbortController` к родительскому `Job` через `invokeOnCompletion`, так что отмена `CoroutineScope` вызывает `signal.aborted = true`.

## 5. Карты исходников

- **JS:** стандартный Source Map v3 (`*.mjs.map`, относительные пути в `sources`, VLQ `mappings`, `//# sourceMappingURL=...`).
- **Kotlin:** sidecar-карта (`*.kt.map.json`, формат `version: 1`) с сопоставлением 1-based строки Kotlin → `{ sourceFile, sourceLine, sourceColumn }` в исходном `.ts`. Хелпер `resolveKotlinStackTrace` переводит стектрейс JVM (`Stack_probeLogic.kt:12`) в позицию исходного TS (`stack_probe.ts:3:5`).

## 6. Интеграция в сборку

Новые соглашения о раскладке файлов не вводятся. В `packages/frontend` модули логики выбираются из `sourceRoot` по правилу:

1. Все `.ts`-файлы под `sourceRoot` (кроме `.d.ts` и файлов под `routeRoot`), транзитивно импортируемые **по значению** (не `import type`) из экранов `.tsx` или маршрутов `routeRoot`.
2. Плюс необязательный явный список `"logic": ["domain/calc.ts"]` в `kiln.config.json` (пути относительно `sourceRoot`).

CLI `kiln build` записывает `logic-ir.json`, для `compose` — `compose/<package>/<Name>Logic.kt` + `.kt.map.json`, для `dom` — `dom/logic/<module>.mjs` + `.mjs.map`. Gradle-плагин и Vite-плагин автоматически подхватывают эти файлы через `kiln build` и manifest.

## 7. Дифференциальный стенд

Стенд содержит **62 позитивные фикстуры** (числа на краях, `Int`-переполнение, стабильная сортировка, `Map`/`Set`, замыкания в циклах, `sealed`/`when`, nullable-цепочки, `async`/`AbortSignal`/гонка с abort/`finally`, ошибки и rethrow, подменяемые часы) и **35 негативных фикстур** (все коды `KLOG0001`–`KLOG0017` с проверкой кода, строки и колонки), плюс golden Kotlin/JS и проверку стектрейса JVM через карту исходников.

Запуск из корня репозитория (чистый shell):

```sh
# Быстрый прогон в Node (62 позитивные + 35 негативных + golden + source maps)
node --test packages/logic/test/differential.test.ts

# Полный дифференциальный прогон Node + JVM (побайтное сравнение всех 62 фикстур + стектрейс JVM)
pnpm --dir packages/logic run test:diff

# Только JVM-часть (компиляция всех 62 .kt модулей Kotlin 2.4.21 + JUnit)
./gradlew -p packages/runtime-compose testDebugUnitTest --tests app.kiln.logic.LogicDifferentialTest --no-daemon
```

## 8. Ограничения и открытые вопросы

- **Ограничения первого среза:** нет сигналов Solid внутри модулей логики (отложено до KILN-08); нет `fetch`/TanStack Query/моста ядра (KILN-07); нет `RegExp`, `JSON.parse` со схемой, rest-параметров, деструктуризации параметров и замыканий, мутирующих `for`-счётчик изнутри с синхронизацией обратно в условие цикла.
- **Арифметика `Int`:** из-за правил TypeScript оператор `+` над branded `Int` расширяет результат до `number`, поэтому для типизированной арифметики `Int` используются функции `intAdd`, `intSub`, `intMul`, `intDiv`, `intMod`, `intNeg` из `@kiln/logic` (сравнения `<`, `<=`, `>`, `>=`, `===`, `!==` работают напрямую).
- **Открытые вопросы:**
  - Q1: Нужен ли отдельный pure-JVM Gradle-модуль `runtime-logic` (для серверных/CLI тестов без Android library plugin), или пакета `app.kiln.logic` внутри `runtime-compose` достаточно до KILN-09?
  - Q2: Какие дополнительные встроенные методы (`Object.keys`, `String.prototype.replace`, `Promise.all`) потребуются при переносе главной Plasma в KILN-07/KILN-09?
