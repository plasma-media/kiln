# Компилятор логики Kiln

> **Цель:** компилировать переносимые модули TypeScript (`.ts`) из профиля логики Kiln в Kotlin (Android/JVM) и JS (веб) с одинаковой семантикой, диагностикой профиля и картами исходников.
> **Статус:** действует
> **Обновлено:** 2026-12-25 · **Решения:** 2026-12-21, 2026-12-22, 2026-12-23
> **Связанные:** [решения](../decisions.md), [архитектура](../architecture.md), [сборка](build.md), [отчёт KILN-06](../reviews/KILN-06.md), [данные](data.md)

## 1. Поддерживаемый профиль и примеры понижения

Единственным источником типов выступает checker `tsrs` (`tsrs/sync`, `tsrs/ast`). Семантика операций выводится из типов и символов checker, а не из текста исходника.

| Конструкция TS | Kotlin (Android/JVM) | JS (веб) |
| --- | --- | --- |
| `const` / `let` | `val` / `var` | `const` / `let` |
| Деструктуризация объектов и массивов (объявления, параметры, `for…of`, умолчания, rest) | Дешугаринг в `val`/`var` с `?:` для умолчаний (запрещены для типов с `null`, `KLOG0019`) | Дешугаринг в `const`/`let` с `??` для умолчаний (запрещены для типов с `null`, `KLOG0019`) |
| Функции, стрелочные функции, замыкания, generics, опциональные/умолчания, rest/spread | `fun <T>`, `vararg` → `MutableList`, `?:` для умолчаний (запрещены для типов с `null`, `KLOG0019`), лямбды с `return@label`, per-iteration захват в `for` | Функции / стрелочные функции (`= null` + `??` для умолчаний; запрещены для типов с `null`, `KLOG0019`), rest/spread |
| Записи (`type User = { id: string; name: string }`), `Record<string, V>`, `{ ...u, name: "Bob" }` | `data class User(...)`, `LinkedHashMap<String, V>`, `u.copy(name = "Bob")` | Plain objects и object spread |
| Discriminated union и literal union + `switch` | `sealed interface` + `data class` варианты + exhaustive `when`, группировка пустых `case`, запрет fallthrough | Plain objects + `switch` (запрет fallthrough) |
| Циклы `for`, `while`, `for…of` (массив, `Map`, `Set`), метки `break`/`continue` | `for`/`while`, `label@`, `break@label` / `continue@label` | `for`/`while`/`for…of`, `label:`, `break label` / `continue label` |
| `?.`, `??`, `null` | Nullable `T?`, `?.`, `?:`, `?.getOrNull(...)` | `?.`, `??`, нормализация `undefined` → `null` на границах |
| Шаблонные строки и `String` | `kilnToString`, `replace`/`replaceAll`, `split(sep, limit?)`, `trim*` (JS-пробелы), `startsWith`/`endsWith`/`includes`/`indexOf`/`lastIndexOf`, `padStart`/`padEnd`, `at`/`substring`/`repeat`, `toLowerCase`/`toUpperCase` (`Locale.ROOT`), `localeCompare` (`kilnLocaleCompare`) | Шаблонные строки, нативные методы, `kilnLocaleCompare` |
| Массивы (`map`, `filter`, `reduce` с seed, `find`, `findLast`, `findIndex`, `findLastIndex`, `at`, `some`, `every`, `flatMap`, `slice`, `concat`, `includes`, `indexOf`, `lastIndexOf`, `join`, `sort`/`toSorted` с компаратором, `toReversed`) | `MutableList<T>`, `kilnArraySort`/`kilnArrayToSorted` (стабильный TimSort, `NaN` → `0`), `kilnSameValueZero` для `includes`, `kilnStrictEq` для `indexOf` | `Array`, `kilnArraySort`/`kilnArrayToSorted`, нормализация `undefined` → `null` |
| `Object.keys`/`values`/`entries`/`fromEntries` | Порядок объявления полей для записей и `LinkedHashMap` для `Record<string, V>` | `Object.keys`/`values`/`entries`/`fromEntries` |
| `Map<K, V>` / `Set<T>` | `LinkedHashMap` / `LinkedHashSet` с нормализацией ключа `-0.0 → 0.0`, `entries()`/`keys()`/`values()` | `Map` / `Set` |
| `number`, `Math.*`, `Number.*` | `Double` (IEEE 754, кратчайшая запись ECMAScript в `kilnFormatNumber` через порт Schubfach `DoubleFormatter` из Rhino, без `BigDecimal`; точный `kilnMathRound`, `floor`/`ceil`/`trunc`/`abs`/`min`/`max`/`sign`/`sqrt`/`pow`/`log`/`exp`/`clz32`, `kilnParseInt`/`kilnParseFloat`) | JS `number`, `Math.*`, `Number.*` |
| Явный `Int` (`import { int, intAdd, type Int } from "@plasma-media/kiln"`) | `kotlin.Int` + `kilnIntAdd`/`Sub`/`Mul`/`Div`/`Mod`/`Neg`; вывод `Int` для `+ - *` над двумя `Int` с проверкой переполнения и расширением в `Double` при ожидании `number` | Бренд-тип `Int` + проверка `[-2147483648, 2147483647]` (в т. ч. для `a + b`, `a - b`, `a * b` над двумя `Int`) |
| `JSON` (`jsonDecode<T>`, `jsonEncode<T>` из `@plasma-media/kiln`) | Типизированный декодер из `LogicType` поверх pure-Kotlin парсера `KilnJsonParser` (без отражения и без утечки payload в ошибки) | `kilnJsonDecode` с валидатором из `LogicType` с теми же кодами ошибок |
| `async` / `await`, `Promise.all`/`race`/`allSettled`, `AbortSignal` | `suspend fun`, `kilnPromiseAll`/`Race`/`AllSettled` с `CoroutineStart.UNDISPATCHED` и отменой проигравших, двусторонний `KilnAbortController`/`KilnAbortSignal` | `async`/`await`, `kilnPromiseAll`/`Race`/`AllSettled`, `AbortController` |
| `try` / `catch` / `finally` и `throw expr` | `KilnThrownException(expr)`, в `catch` обязательный проброс `CancellationException` | `throw expr`, в `catch` обязательный проброс `isKilnAbortError(e)` |
| Время (`now()`, `monotonicNow()`) | `kilnNow()` / `kilnMonotonicNow()` с подменяемым `KilnClock` | `now()` / `monotonicNow()` с подменяемым `KilnClock` |

### Правила семантики (строки, async/отмена, JSON, `Int`)

- **`switch` (KILN-35):** `when` в Kotlin не цель для `break`, и голый `break` внутри него прерывает цикл. Хвостовые `break` ветви (в скобках, в обеих ветвях `if`, в `try`/`catch`) снимаются; если остаётся `break` посреди ветви, `when` оборачивается в `<метка>@ do { … } while (false)`, а `continue` из него получает метку цикла. `default` печатается последним. Общее тело нескольких `case` не сужается до одного варианта объединения.
- **`props` как значение (KILN-35):** свойства компонента на Android — отдельные геттеры, объекта нет. `const p = props`, `omit`, `merge` — проекции на те же геттеры (`core/parse/ui.ts`, `propsFields`); любое другое употребление всего значения — `KLOG0014`. Копию на момент вызова Kiln не собирает: что вызываемая функция значение не сохраняет, без межпроцедурного анализа не доказать, а сохранённая копия в отличие от объекта Solid не обновляется.
- **Обобщённые функции-значения (KILN-35):** у лямбды Kotlin нет параметров типа. `const f = <T>…` уровня модуля понижается в `LogicFunctionDecl`, внутри функции и компонента — `varDecl` с `generic`, который Compose печатает локальным `fun <T>` (как и вложенную `function f<T>`). Вызов, у которого параметр типа называют только пропущенные аргументы, получает явные `<…>`. Ссылка как значение — `::f` и только там, где контекстный тип — одна конкретная функция с результатом не `void`; ограничение с объектом проверяется тем же правилом KILN-34. Остальное (в том числе тип `<T>(x: T) => T`, метод с параметрами типа, `typeof f`, стрелка не в `const`) — `KLOG0014`.
- **Записи без объявленного имени (KILN-34):** литерал без объявленного типа назначения, `{ … }` внутри типа и выведенный тип получают в Kotlin класс по **набору имён полей**, один на весь проект: `Shape_<имена по алфавиту>_<хеш набора>` в `kiln.generated.shapes` (`Shapes.kt`, печатаются только использованные; у проекта со своим `contractsPackage` — `<contractsPackage>.shapes`). Класс обобщён по типам всех полей (`data class Shape_x_y_…<out T0, out T1>`), поэтому типы, `null`, `?`, литеральные типы, дженерики и вложенность отдельных классов не требуют, а имя не зависит от мест и порядка файлов. Объявленные `interface`/`type` остаются своими классами. Разные наборы имён и смешение объявленного с безымянным (кроме литерала) — `KLOG0014`; литерал строится набором того места, куда идёт (`core/logic/destinations.ts`).
- **Порядок ключей:** поля класса формы расположены по алфавиту; `JSON.stringify`, `Object.keys`/`values`/`entries` берут порядок из типа выражения в этом месте — как у объявленных записей. Расхождение с вебом — в [compose-differences](compose-differences.md).
- **Регистр и сравнение строк:** `toLowerCase()` и `toUpperCase()` всегда выполняются без привязки к системной локали (`Locale.ROOT` на JVM, стандартный Unicode case mapping в JS). `localeCompare(other)` компилируется в детерминированный `kilnLocaleCompare(a, b)` на обеих целях: сначала сравнение в нижнем регистре (`Locale.ROOT`), при равенстве — посимвольное UTF-16, возврат `-1 | 0 | 1`.
- **Договор по `async` и отмене (решение владельца 2026-12-21):**
  1. **Промисы как в JS:** async-вызов стартует сразу, промис можно сохранить в переменную и дождаться позже, поддерживаются `Promise.all`, `Promise.race` и `Promise.allSettled` (в т. ч. поверх сохранённых и новых промисов). В Kotlin сохранённые промисы запускаются через `kilnLaunchDeferred` (`owner.async(start = CoroutineStart.UNDISPATCHED)`) в области владельца (`KilnOwnerScope` — экран, запрос или `withAbort`/`withScopeAbort`), а не функции: если функция вернулась, не дождавшись промиса, он продолжает работать и отменяется вместе с владельцем. Цепочки `.then`/`.catch`/`.finally` запрещены (`KLOG0015`, используйте `await` и `try`/`catch`). Порядок продолжений при одновременном завершении нескольких промисов не гарантируется (своей очереди микрозадач нет).
  2. **Неявный сигнал отмены:** автор не протягивает `AbortSignal` вручную через каждый `await`; явный `signal` передаётся только в `withAbort(signal, fn)` со своим `AbortController`. Компилятор автоматически протягивает `AbortSignal` через все пользовательские `async`-функции и границы Kiln (`delay`, `fetch`, запросы и `invoke`): в JS добавляет скрытый параметр `__kiln_signal = null`, передаёт его в `delay(ms, __kiln_signal)` и пользовательские `async`-вызовы, и вставляет `if (__kiln_signal) kilnThrowIfAborted(__kiln_signal);` после каждого `await` (карта исходников ведёт добавленную строку к соответствующему `await`). В Kotlin используется штатная структурированная отмена корутины.
- **Типизированный `JSON`:** нетипизированный `JSON.parse` запрещён (`KLOG0015`). Для декодирования используется `jsonDecode<T>(text): JsonResult<T>` (`{ ok: true; value: T } | { ok: false; error: string }`) из `@plasma-media/kiln`: схема валидатора генерируется на обеих целях напрямую из `LogicType` типа `T`, сырой JSON никогда не попадает в `error`.
- **Регулярные выражения (`RegExp`):** запрещены (`KLOG0014` на литерал `/…/`, `new RegExp(...)` и `RegExp(...)`) — инвентарь Главной Plasma не требует `RegExp`, а движки V8 и `java.util.regex` расходятся на сложных паттернах.
- **Арифметика `Int`:** для `+`, `-`, `*` над двумя операндами типа `Int` компилятор выводит проверку переполнения `Int32` (`intAdd`/`intSub`/`intMul` в JS, `kilnIntAdd`/`Sub`/`Mul` в Kotlin) и автоматически расширяет результат до `Double`, если контекст ожидает `number`. Поскольку TypeScript не поддерживает перегрузку операторов и `tsrs` типизирует `a + b` как `number`, для выражений, результат которых должен иметь TS-тип `Int`, сохраняются функции `intAdd`/`intSub`/`intMul`/`intDiv`/`intMod`/`intNeg` или обёртка `int(a + b)`.
- **Умолчания и `null` (решение владельца 2026-12-22):** в профиле нет `undefined`, поэтому умолчание в деструктуризации (объекта или массива) и в параметрах функций для поля/элемента/параметра, тип которого допускает `null`, запрещено с диагностикой `KLOG0019` и подсказкой `?? <default>`. Для типов без `null` умолчание разрешено.
- **Многофайловость:** поддерживаются импорты значений и типов (`import`, `import type`, `import { type T }`), алиасы (`as`), именованный реэкспорт (`export { a as b } from "./mod"`), generic DTO из других файлов (`Page<T>`, `Result<T, E>`). Циклические импорты значений и `export * from` запрещены с диагностикой `KLOG0014`; импорты значений через `.d.ts`-заглушки или `node_modules` запрещены с `KLOG0011`. Идентификаторы Kotlin экранируются взаимно однозначно (`$` → `__d1`, `__d` → `__d0`, ключевые слова Kotlin в обратных кавычках), исключая коллизии.

### Область `let` у `for`

Несколько объявлений или выражений в заголовке — прозрачный блок в `init`, `update` в IR — список; всё нижесказанное действует на каждую переменную. Функция в инициализаторе или обновлении, читающая `let` цикла, — `KLOG0014`: в JS она держит переменную своей итерации, а в Kotlin видела бы последнее значение. Запятая вне заголовка `for` — `KLOG0014`.

`var` переменной цикла попадает в окружающий блок Kotlin. Когда то же имя есть ещё где-то в функции или вокруг неё, цикл печатается внутри `run { … }`; без конфликта код прежний. Замыкание получает копию на итерацию; если тело присваивает переменную цикла, копия возвращается в неё в `finally` (иначе `continue` терял бы изменение). У `for … of` с изменяемой переменной тело, объявляющее то же имя, заворачивается в `run`.

### Сужение до «не null» (KILN-37)

TypeScript сужает `a.b.c`, `xs[0]`, `r["k"]` и переменную до «не null», Kotlin повторяет это не всегда: не через приведение к варианту объединения, не для элемента списка, свойства модуля, переменной, которую пишет лямбда, и не для проверки вида `a?.b === "x"`. Для каждого такого чтения анализатор решает (`core/logic/narrowing.ts`):

- **Kotlin сужает сам** (`const`, параметр или локальный `let` и поля записей, прямая проверка `=== null` / `!== null` на этом пути) — код прежний.
- **Значение с проверки не менялось** — в Kotlin добавляется `!!`. Выражение вычисляется столько же раз, сколько в исходнике.
- **Значение могли заменить** между проверкой и чтением (переменная, которую пишет другая функция; элемент массива или `Record`; поле пропсов; чтение из замыкания) — и там есть `await` или вызов кода программы: `KLOG0015` с подсказкой про `const`. `!!` здесь упал бы там, где JavaScript идёт дальше с `null`. Вызов встроенного метода без колбэка (`toUpperCase`, `join`) значение не меняет, `splice`, `pop`, `shift`, `sort`, `reverse`, `set`, `delete`, `clear`, `fill`, `copyWithin` — меняют. Где место принимает `null` (параметр `T | null`, строка в шаблоне), ошибки нет: читается текущее значение, как в JS.

Вариант объединения, суженный через поле пропсов (`props.step.kind === …`), — тоже `KLOG0015`: сначала `const step = props.step`.

**Веб.** Необязательное поле, пропущенное в литерале, в JS равно `undefined`; в модуле `.ts` чтение такого поля печатается с `?? null`, чтобы `=== undefined` отвечало так же, как в исходнике.

### Пример понижения

Исходник (`golden.ts`):

```ts
import { int, intAdd, type Int } from "@plasma-media/kiln";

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

## 2. Запреты профиля и диагностика (`KLOG0001`–`KLOG0028`)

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
| `KLOG0011` | Импорт произвольных сторонних npm-пакетов (разрешены локальные модули, пути из `tsconfig` на [файлы вне пакетов](build.md#модули-из-других-папок) и `@plasma-media/kiln`; старые внутренние пакеты дают `KFR0006` с подсказкой) |
| `KLOG0012` | Union без общего поля-дискриминанта с литеральными значениями (разрешены `T \| null`, литеральные объединения и discriminated unions) |
| `KLOG0013` | `Date`, `new Date()`, `Date.parse` |
| `KLOG0014` | Неподдержанные конструкции (`var`, `for..in`, `with`, `delete`, `in`, `arguments`, `yield`, `enum`, вычисляемые ключи, `RegExp`, `globalThis`, fallthrough в `switch`, `export *`, циклические импорты значений) |
| `KLOG0015` | Неподдержанные вызовы (`sort()`/`toSorted()` без компаратора, `reduce()` без начального значения, нетипизированный `JSON.parse`, цепочки `Promise.then`/`.catch`/`.finally`, неподдержанные методы `Object`/`Promise`, таймеры со строковым колбэком, лишними аргументами или async-колбэком) |
| `KLOG0016` | Неисчерпывающий `switch` по discriminated union или literal union |
| `KLOG0017` | `return` внутри `finally` |
| `KLOG0018` | Неподдержанные типы (`symbol`, `bigint`, несовместимые пересечения) |
| `KLOG0019` | Умолчание в деструктуризации (объект/массив) или параметре функции для типа, допускающего `null` (подсказка `?? <default>`) |
| `KLOG0020` | Операция Fetch API вне переносимого профиля |
| `KLOG0021` | Для `invoke` нужны три явных JSON-совместимых типа |
| `KLOG0022` | Асинхронный вызов или `await` в `onFocus`/`onBlur`/`onLoad`/`onError` и в `apply`/`compute` `createEffect` (подсказка: `setTimeout` или асинхронный `onClick`) |
| `KLOG0026` | Хук, `createContext` или эффект вызван там, где Solid и Compose разошлись бы ([правила](#свои-хуки-и-состояние-модуля)) |
| `KLOG0027` | Реактивное значение прочитано там, где берётся один раз ([правила](#чтение-в-теле-компонента)) |
| `KLOG0028` | Функция, читающая `const`, вызвана до его инициализации ([правила](#имена-раньше-объявления)) |

### Имена раньше объявления

В JS функция может называть то, что объявлено ниже; локальный `val` Kotlin — нет. Порядок кода Kiln не меняет: такое имя объявляется в начале блока (`var x: T by KilnLater<T>()`, в установке компонента — в `remember`), значение присваивается на прежнем месте, поэтому взаимная рекурсия и рекурсия стрелки тоже работают. Функцию-объявление, вызванную выше своего места, Kotlin получает первой в блоке, как поднимает её JS; остальные остаются на месте. Правила — `core/logic/forward.ts`, только цель Compose: веб исполняет исходный JS.

`KLOG0028` (`core/parse/initialization.ts`): вызов, который во время выполнения блока доходит до чтения ещё не инициализированного `const` (в JS это `ReferenceError`; TypeScript ловит только прямое чтение). Выполняемыми сразу считаются вызовы локальных функций, IIFE, колбэки методов массива, `createMemo`, `createEffect`, `untrack`; переданное таймеру, обработчику или чужой функции — нет. У `async` функции проверяется часть до первого `await`.

**Веб (KILN-35).** Модуль `.ts` печатается из IR: вложенная объявленная `function` выходит настоящей `function` (`varDecl.declared`), и подъём делает сам JS; `const`-стрелки остаются `const`. Фикстуры `35_order_*` сверяют исходный TS, веб-вывод и Kotlin; `generate-diff` применяет `declareForward`, как сборка Compose.

### Типы из файла с кодом

Файл с типами и кодом, на который ссылаются только за типами (`import type`, `export type`, `import("…")`), понижается в режиме «только типы»: объявления `type` и `interface` и нужные им импорты типов, без операторов и импортов значений. Цепочка таких ссылок проходится целиком, в том числе за пределы `sourceRoot`. Если файл где-то импортирован по значению, он понижается полностью, как раньше.

### Чтение в теле компонента

Решение владельца 2026-12-24: код работает как в Solid или даёт ошибку сборки. Solid 2.0.6 в dev-сборке предупреждает `STRICT_READ_UNTRACKED` о чтении вне отслеживания в теле компонента и колбэках управляющих элементов и советует `untrack` для намеренного снимка; `eslint-plugin-solid` (`reactivity`) ловит то же статически и не трогает `initial*`, `default*`, `static*`. Взято всё перечисленное; отличия от них названы ниже. Проверка — `core/parse/reactivity.ts`, по исходникам, поэтому она общая для обеих целей.

- **Где.** Тело компонента, слота (`{item => …}`, `fallback`) и своего хука, возвращаемое ими значение не из разметки и колбэки методов массива в теле.
- **Что чтение.** Вызов аксессора (сигнал, мемо, запрос, аксессор из контекста, хука или пропсов), поле пропсов, деструктуризация и spread пропсов, вызов функции проекта, которая читает сама, вызывает переданный аксессор или читает поля переданных пропсов.
- **Не чтение.** Разметка; любая функция (мемо, эффект, `onCleanup`, обработчик, таймер); `untrack`; `createSignal` (начальное значение: Solid в dev предупредил бы и здесь, но это принятый приём `createSignal(props.x)`); вызов колбэка из пропсов; `props.children`.
- **Аргументы хуков** (`useQuery`, `useInfiniteQuery`, `useTranslation`, `useBackHandler`, свои): читаются один раз. Пропсы и параметры маршрута разрешены: ими задаётся, для какого экземпляра запрос, и смена требует перемонтирования (`<Show keyed>`, маршрут). Сигнал, мемо и результат другого запроса запрещены: они меняются внутри живого компонента, а запрос этого не увидит (в Solid для этого настройки передают функцией, в Kiln такой формы нет).
- **Уровень** — ошибка: на `bench`, `fixtures`, `conformance` и примерах документов ложных срабатываний нет.
- **Границы.** Не проверяются значения уровня модуля (в вебе и на Android они одинаково берутся при загрузке) и чтения из пакетов вне проекта.

### Свои хуки и состояние модуля

API и поведение — Solid 2.0.6 (решение владельца 2026-12-23).

- **Свой хук** — функция верхнего уровня без JSX, которая вызывает хук или реактивный примитив Kiln (`createSignal`, `createMemo`, `createEffect`, `onCleanup`, `useContext`, `use*`) сама или через другой хук. Имя не важно. Функция только с таймерами — хук, когда её вызывают при установке компонента или хука. Хук может лежать в `.ts`, в `.tsx` и в [папке вне `sourceRoot`](build.md#модули-из-других-папок), принимать параметры, быть обобщённым и возвращать сигнал, кортеж, объект или функции. Безымянный объект в результате обобщённого хука запрещён (`KLOG0014`): объявите тип.
- **Срок жизни.** Сигналы, эффекты, запросы, таймеры и `onCleanup` принадлежат вызвавшему компоненту; два вызова — два состояния. В Compose хук с результатом не имеет своей области пересборки: пересобирается то же, что при записи кода в компоненте. [Установка выполняется один раз](ui.md#установка-выполняется-один-раз), аргументы хуков берутся один раз.
- **Где вызывать** — тело компонента, тело хука, слот (`For`, `Show`). В остальных местах `KLOG0026` с причиной: обработчик и колбэк (владельца нет), `async`, условие, цикл, после раннего `return`, `try`, JSX, верхний уровень модуля. Хуки, которые только читают (`useTvMode`, `useWindowClass`, `useTranslation`, `useNavigate`, `useQueryClient`, `useRouteParams`, `useContext` контекста со значением по умолчанию), разрешены в условии и JSX, `onCleanup` — в условии и цикле.
- **Состояние модуля.** `createSignal` и `createMemo` на верхнем уровне `.ts` и `.tsx` — одно значение на приложение; читают и пишут компоненты, хуки, функции и обработчики. Запись видна после `flush`, как у сигнала компонента; в Compose запись из фонового потока передаётся главному. Значение переживает поворот и пересоздание Activity, но не выгрузку процесса. `createEffect` на верхнем уровне — `KLOG0026`: Solid выполняет его при импорте и не снимает, а Kotlin-файл загружается при первом обращении.
- **Веб.** Модуль с хуками, состоянием или `createContext` печатается из исходника в `dom/ui/` (как компонентный `.tsx`), а не из IR логики: проверки `Int` и неявный сигнал отмены в него не добавляются. Отличия от обычного модуля: переполнение выведенного `a + b` двух `Int` не проверяется (явные `int`, `intAdd` и прочие — проверяются); отмена вызывающего не прерывает `await` внутри такой функции, вызывающий узнаёт о ней после своего `await`. Скрытый сигнал идёт после всех объявленных параметров (пропущенные — `undefined`), а в функцию с rest не передаётся, так что параметры автора он не занимает. На Android отмена и проверки действуют как в обычном модуле.

Async-функция, вызванная без `await` из кода, который не async (обычная функция, синхронный обработчик, установка компонента), запускается как в браузере: сразу, на главном потоке, и не отменяется вместе с экраном. Внутри async-функции незавершённый вызов по-прежнему принадлежит её владельцу.

## 3. IR логики и пакет `core/logic`

Пакет [`@plasma-media/kiln-core/logic`](../../core/logic/ir.ts) отделён от IR разметки (`core/ir`):

- `LogicType` — структурное представление типов из checker `tsrs` (без парсинга `typeToString`).
- `LogicSymbol` и `LogicScope` — лексические области, флаги изменяемости и списки захваченных переменных (`captures`, используются для per-iteration захвата в циклах `for`).
- `CallEffects` — `{ async, canThrow, cancellable }` на функциях и вызовах.
- `Span` и `lineStarts` — полуоткрытые смещения UTF-16 для карт исходников.
- `LogicProjectIr` сериализуется детерминированно в `logic-ir.json`.

## 4. Рантайм

- **Веб:** [`targets/web/runtime/src/logic.ts`](../../targets/web/runtime/src/logic.ts) — `Int` и арифметика с проверкой переполнения, `KilnClock` (`now`, `monotonicNow`, `setClock`, `resetClock`), `KilnAbortError`/`isKilnAbortError`, `delay`, `withAbort`, `withScopeAbort`, `kilnPromiseAll`/`Race`/`AllSettled`, `kilnArraySort`/`ToSorted`, `kilnLocaleCompare`, `kilnJsonDecode`/`Encode`, `errorMessage`.
- **Android/JVM (pure-JVM модуль `targets/compose/runtime/logic`):** [`targets/compose/runtime/logic/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt`](../../targets/compose/runtime/logic/src/main/kotlin/app/kiln/logic/KilnLogicRuntime.kt) (Gradle-артефакт `app.kiln:kiln-runtime-logic:0.1.0`, пакет `app.kiln.logic`).
  - **Модуль без Android и Compose (Q1 KILN-06 закрыт):** `targets/compose/runtime/logic` собирается плагином `org.jetbrains.kotlin.jvm` (Kotlin 2.4.21, `kotlinx-coroutines-core:1.11.0`, JUnit 4), без Android SDK, Compose и Robolectric. `targets/compose/runtime/ui` подключает его через `includeBuild("../logic")` и `api("app.kiln:kiln-runtime-logic:0.1.0")`.
  - **Двусторонняя отмена:** `kilnWithAbort(signal)` отменяет корутину при `controller.abort()`; `kilnWithScopeAbort` привязывает `KilnAbortController` к родительскому `Job` через `invokeOnCompletion`.
- **`untrack`, `flush`, `logFrame` в логике:** веб берёт `untrack`/`flush` из `solid-js` приложения, `logFrame` из `runtime-web`. На Android `kilnUntrack`/`kilnFlush`/`kilnLogFrame` (`KilnHost.kt`) обращаются к хосту, который `ServiceLoader` находит по классам приложения: рантайм интерфейса регистрирует `KilnUiHost`, без него `untrack` просто выполняет функцию, `flush` ничего не делает, `logFrame` печатает в stdout. `runtime/logic` от `runtime/ui` не зависит.
- **Имена API Kiln в выводе:** эмиттер логики печатает вызов только для встроенных из `KILN_BUILTINS`; прочий вызов и любая ссылка на функцию API без вызова — `KLOG0014`. Список экспортов перебирает `cli/test/kiln-api-logic.test.ts`: новая функция без записи в нём роняет тест.
- **Таймеры (`setTimeout`/`setInterval`/`clearTimeout`/`clearInterval`):** в экранах `.tsx` таймеры принадлежат компоненту (`rememberKilnTimers` + `onCleanup(clearAll)` при размонтировании). Таймер, созданный в `.ts`-функции логики, уходит в общий экземпляр модуля и **не снимается при уходе с экрана** — его снимают сами (`clearTimeout`/`clearInterval`). Правила задержки общие для обеих целей: не конечное число (NaN/±Infinity), отрицательное или > 2147483647 → 0, дробная часть усекается; минимальный период интервала — 4 мс (нулевой/отрицательный интервал не голодает диспетчер). Id уникальны на весь процесс, `clear(id)` чужого экземпляра — no-op.

## 5. Карты исходников

- **JS:** стандартный Source Map v3 (`*.mjs.map`, относительные пути в `sources`, VLQ `mappings` через `@jridgewell/gen-mapping`, `//# sourceMappingURL=...`).
- **Kotlin:** sidecar-карта (`*.kt.map.json`, формат `version: 1`, с полем `packageName`) с сопоставлением 1-based строки Kotlin → `{ sourceFile, sourceLine, sourceColumn }` в исходном `.ts`. Хелпер `resolveKotlinStackTrace` различает одноимённые файлы из разных пакетов по полному имени класса в кадре стектрейса JVM (`at pkg.CalcLogicKt.fn(CalcLogic.kt:12)`).

## 6. Интеграция в сборку

Новые соглашения о раскладке файлов не вводятся. В `core/parse` модули логики выбираются из `sourceRoot` по правилу:

1. Все `.ts`-файлы под `sourceRoot` и в [других папках](build.md#модули-из-других-папок) (кроме `.d.ts`, пакетов и файлов под `routeRoot`), транзитивно импортируемые **по значению** (не `import type`) из экранов `.tsx` или маршрутов `routeRoot`.
2. Плюс необязательный явный список `"logic": ["domain/calc.ts"]` в `kiln.config.json` (пути относительно `sourceRoot`).

CLI `kiln build` записывает `logic-ir.json`, для `compose` — `compose/<package>/<Name>Logic.kt` + `.kt.map.json`, для `dom` — `dom/logic/<module>.mjs` + `.mjs.map`. Gradle-плагин и Vite-плагин автоматически подхватывают эти файлы через `kiln build` и manifest.

### Уточнения профиля (KILN-41)

- **Пересекающиеся объединения и `T | null`:** два именованных объединения с общими вариантами (`AB = Xa | Xb`, `ABC = Xa | Xb | Xc`) компилируются в раздельные `sealed interface` и не конфликтуют при объявлении; `T | null` и `T | undefined` (включая обобщённые `Res<T> | null`) переиспользуют объявленное объединение. Перетекание значения одного объединения в другое (аргумент, присваивание, возврат, поле, элемент массива, тернарник, суженное `ABC` в `AB`) диагностируется `KLOG0014` с подсказкой в точке использования.
- **Присваивание параметрам и деструктурирующее присваивание:** переприсваиваемые параметры (включая деструктурированные, rest, `for…of`, `catch` и захваченные замыканием) получают изменяемый пролог `var` в Kotlin и `let` в JS. Инструкции деструктурирующего присваивания (`[a, b] = [b, a]`, `{ x } = obj`, значения по умолчанию, элементы массивов и словарей) вычисляют правую часть один раз до записей слева направо; запись в неизменяемое поле записи даёт `KLOG0015`, деструктурирующее присваивание как выражение — `KLOG0014`.
- **Изоляция имён в Compose:** пользовательские значения в `.tsx` печатаются с префиксом `u_`, все пользовательские типы (записи, объединения, варианты, параметры обобщений) во всех `.ts`/`.tsx` — с префиксом `T_`, лямбды-получатели (`drawBehind`, `graphicsLayer`, `semantics`) используют явный `this.`. Публичные имена параметров `Screen_*` и контрактов (`AppNavigation`, `Routes`, переводы, шрифты) сохраняются.

## 7. Дифференциальный стенд

Стенд содержит **149 позитивных фикстур** (62 базовых KILN-06 + 16 регрессий ревью KILN-06-R1 + 56 фикстур KILN-06b, включая синтаксис, stdlib, JSON-декодеры, вывод `Int`, многофайловость с generic DTO, 4 сценария owner-scoped Promise/отмены и **10 реальных фрагментов логики Главной Plasma** + 15 регрессий KILN-06b-R1/fix2) и **65 негативных фикстур** (все коды `KLOG0001`–`KLOG0019` с проверкой кода, строки и UTF-16 колонки). Дополнительно есть проверки HTTP, запросов и команд из [KILN-07](../reviews/KILN-07.md). Стенд также сверяет golden Kotlin/JS и стектрейс JVM через карту исходников.

Запуск из корня репозитория (чистый shell):

```sh
# Быстрый прогон в Node (149 позитивных + 65 негативных + golden + source maps)
node --test conformance/logic/differential.test.ts

# Полный дифференциальный прогон Node + pure-JVM (побайтное сравнение всех 149 фикстур + стектрейс JVM)
pnpm --dir core/logic run test:diff

# Только pure-JVM модуль runtime-logic (без Android, Compose и Robolectric)
./gradlew -p targets/compose/runtime/logic test --no-daemon
```

## 8. Ограничения и открытые вопросы

- **Вне текущего среза:** `RegExp` (запрещён с `KLOG0014`, для Главной не требуется); нетипизированный `JSON.parse` (запрещён с `KLOG0015`, заменён на `jsonDecode<T>`).
- **Открытые вопросы:**
  - Q1 (KILN-06) закрыт: `app.kiln.logic` вынесен в pure-JVM модуль `targets/compose/runtime/logic`.
  - Q2 (KILN-06) закрыт: стандартная библиотека профиля расширена по инвентарю Главной Plasma.
  - Q3 (новый): Понадобится ли ограниченное подмножество `RegExp` для экрана Browse (`subgenreLabel` с `\p{L}+`) в KILN-09, или капитализация поджанров останется в адаптере/таблице?
