# Logic: the TypeScript subset

`.ts` files compile to Kotlin and JavaScript with the same behaviour. A file enters the build when a screen or route imports it by value (or `"logic"` in `kiln.config.json`). Only own modules and `@plasma-media/kiln` can be imported. Built-in functions: [js](js.md).

## Works

`const`/`let`, destructuring, functions, closures, generics, records and `Record`, spread, discriminated unions with exhaustive `switch`, `for`/`while`/`for of`, `?.`, `??`, template strings, arrays, `Map`, `Set`, `async`/`await`, `Promise.all/race/allSettled`, `try`/`catch`, `throw`.

```ts
export type Shape = { kind: "circle"; r: number } | { kind: "square"; side: number };

export function area(shape: Shape): number {
  switch (shape.kind) {
    case "circle": return 3.14 * shape.r * shape.r;
    case "square": return shape.side * shape.side;
  }
}

export function names(items: ReadonlyArray<{ name: string | null }>): string {
  return items.map(item => item.name ?? "?").toSorted((a, b) => a.localeCompare(b)).join(", ");
}

export function last(values: number[]): number {
  return values.toReversed().findLast(value => value > 0) ?? 0;
}
```

## Does not

No classes, `this`, getters, `==`, implicit coercion (`"a" + 1`, `if (text)`), `any`, unchecked `as` or `!`, `undefined`, `Date`, `RegExp`, `enum`, `var`, `for in`, `delete`, `.then`, `sort()` without comparator, `reduce` without seed, `JSON.parse`, npm packages.

```ts error=KLOG0005
export function label(count: number): string {
  return "Items: " + count;
}
```

Write `"Items: " + String(count)`.

## Semantics to remember

- `number` is a double on both targets. `Int` is explicit: `int`, `intAdd`, `intSub`, `intMul`, `intDiv`, `intMod`, `intNeg`, `intToNumber`; overflow throws.
- Async calls start at once, like promises; cancellation travels automatically to `delay`, `fetch`, queries and `invoke`. Own cancellation: `withAbort(signal, fn)`, `withScopeAbort`.
- An async function called without `await` from non-async code runs on and is not cancelled with the screen.
- Time: `now()`, `monotonicNow()`, `delay(ms)` (`KilnClock` can be replaced in tests). Errors: `errorMessage(e)`.
- JSON: `jsonDecode<T>(text)` validates the shape, `jsonEncode<T>(value)`.
- `untrack`, `flush` and `logFrame(tag, message)` work in any function of a `.ts` module, as in Solid; `untrack` takes a synchronous callback.
- The rest of the API is not for logic: hooks and reactive primitives make a function a hook (`KLOG0026`), `omit` and `merge` take the props of a component in its setup (elsewhere write `{ ...defaults, ...value }`), `createFileRoute` belongs to a route. A function of the API is called where it is named: `const f = int` or `items.map(int)` is `KLOG0014`, write `x => int(x)`. `import * as` and re-exports of `@plasma-media/kiln` are `KLOG0014`.
- Case mapping ignores the system locale.
- The header of a `for` takes several declarations and lists (`for (let i = 0, j = 3; i < j; i += 1, j -= 1)`); a function written in its initializer or update must not read the loop's `let`. Elsewhere the comma operator is `KLOG0014`.
- Inside a function you may name what is declared below, as in JavaScript. A call which reads a `const` before its line is `KLOG0028`.
- A file may hold types and code. Named only with `import type`, it gives its types; its code is not built.
- An object literal becomes the type which is declared for the place it goes to, also through `map`, `?:`, `??`, returns, arguments and generics. Two declared types with the same fields are two classes on Android: passing one as the other, or one literal into both, is `KLOG0014`. Build the second field by field.
- Overlapping unions: `KLOG0014` across them; `T | null` reuses `T`. Destructuring assignment: `KLOG0015` on field.
- A record without a declared name (a literal with no declared destination, `{ … }` written inside a type, an inferred type) is one class per set of field names in the whole project: field types, `null` and `?` may differ. Another set of names is another class, so `{ a, b }` where `{ a }` is expected is `KLOG0014`, and so is a declared record given where an unnamed one is expected, or the reverse. A literal is built with all the fields of the place it goes to.
- `JSON.stringify` and `Object.keys`/`values`/`entries` of a record follow the order of the fields in its type at that place. On the web the order is the one the object was created with, so write literals in the order of the type when the order matters.
- A call may leave out optional parameters (`fn?: (n?: number) => string`, `(n = 1) => …`) and `fn?.()` works. A `...rest` parameter is supported only by a declared top-level function.
- `const f = <T>(a: T) => …` and a `function f<T>` inside a function are compiled to a Kotlin `fun` when `f` is called, also from another file, `async`, with several or constrained type parameters and optional parameters. As a value `f` needs a concrete function type at that place (`items.map(f)`, `const g: (s: string) => string = f`): Kotlin has no generic function value. Without one (`const g = f`, a record or signal field without a declared type, a `<T>(x: T) => T` type, `typeof f`), in a slot returning `void`, or for an inline `<T>(…) =>` it is `KLOG0014`; write `x => f(x)` or drop the type parameter. Inside a function a generic `const` or `function` must not be named above its declaration (a `function` which is only hoisted is fine).
- `break` and `continue` target the nearest `switch` or loop as in JavaScript, also from braces, `if` and `try`, with or without a label (a `switch` may have one). A `case` which has statements must end in `break`, `return`, `throw` or `continue` on every path.
- `props` of a component is not an object on Android. Read its fields (`props.id`), or use `const p = props`, `omit` and `merge`: the copy stays live. Any other use of the whole value — `title(props)`, `[props]`, `{ ...props }`, `return props`, an argument of a hook, a context value, `const { id } = props` in a handler, `props["id"]`, `Object.keys(props)` — is `KLOG0014`; write `title({ id: props.id })`, or pass a getter `() => props.id` where the value must stay live. A copy has no `children`: write `props.children`.
- A computed key (`{ ...counts, [id]: n }`) writes an entry of a `Record<string, …>`; a record with declared fields has no computed field.
- A type parameter with an object constraint (`<T extends Item>`) takes that type only: another record with the same fields is `KLOG0014`, because on Android it is another class. Take what you read as a function: `(item: T) => string`.
- Null checks narrow as in TypeScript. If the value may be replaced before the read (another function assigns it, array element, prop) across an `await` or a call, `KLOG0015`: check a `const` copy. The same for a union variant reached through `props`.
- `toSorted`, `toReversed`, `findLast` need `"lib": ["ES2023", "DOM"]` in `tsconfig.json`.

## Errors

<!-- gen:codes-KLOG -->
| code | message | do this |
| --- | --- | --- |
| `KLOG0001` | Classes and inheritance are not supported in the Kiln logic profile. | plain objects and functions |
| `KLOG0002` | Using this is not supported in the Kiln logic profile. | pass the object as a parameter |
| `KLOG0003` | Getters and setters are not supported in the Kiln logic profile. | use a function |
| `KLOG0004` | Non-strict equality {operator} is not supported; use === or !==. | `===`, `!==` |
| `KLOG0005` | Implicit type coercion is not supported: {reason}. | convert explicitly: `String(n)`, `n > 0`, `s !== ""` |
| `KLOG0006` | The any type is not supported in the Kiln logic profile. | write the type |
| `KLOG0007` | Unchecked type assertion {operator} is not supported. | narrow with a check instead of `as` or `!` |
| `KLOG0008` | Proxy is not supported in the Kiln logic profile. | plain objects |
| `KLOG0009` | Dynamic code evaluation ({name}) is not supported. | write the code |
| `KLOG0010` | Dynamic import() is not supported. | static `import` |
| `KLOG0011` | Importing external npm package {specifier} is not supported in the Kiln logic profile. | only own files and `@plasma-media/kiln`; native work goes through `invoke` |
| `KLOG0012` | Union without a discriminant is not supported: {reason}. | add a literal `kind` field to every member |
| `KLOG0013` | Date and Date.parse are not supported; use the Kiln time API. | `now()`, or parse dates in the host behind `invoke` |
| `KLOG0014` | Construct {construct} is not supported in the Kiln logic profile. | rewrite without the construct; see logic |
| `KLOG0015` | Operation {name} is not supported for type {type}. | see logic and js: comparator for `sort`, seed for `reduce`, `jsonDecode`, `await` |
| `KLOG0016` | Switch over union {type} is not exhaustive. | handle every `case` |
| `KLOG0017` | Return inside finally is not supported. | return after the `finally`; inside `try` write `return await` |
| `KLOG0018` | Type {type} is not supported in the Kiln logic profile: {reason}. | use `number`, `string`, records, arrays |
| `KLOG0019` | Default value for a nullable type is not supported in the Kiln logic profile; use ?? {fallback}. | `value ?? fallback` in the body |
| `KLOG0020` | Fetch operation is outside the Kiln profile. | see data: only method, headers, string body |
| `KLOG0021` | invoke requires three JSON-compatible types. | `invoke<Args, Result, Error>(…)` with JSON types |
| `KLOG0022` | Async call in {place} is not supported; use setTimeout or an async onClick handler. | start async work from `<button onClick>`; a component prop that takes it returns `Promise<void>` |
| `KLOG0023` | Built-in function {name} is not supported by the Kiln profile. | use a function of the js list |
| `KLOG0024` | Function {name} returns JSX but has a lowercase name: it is not a component. Make it a component — use an uppercase first letter. | name the component with a capital letter |
| `KLOG0025` | Property {name} takes markup, and a component receives markup only as children. Pass it as children, or choose it at the call site with Show or Switch. | pass markup as `children` |
| `KLOG0026` | {what} can not be called {place} | call hooks at the top of the component body; see state |
| `KLOG0027` | {what} is read once here: {place} runs its body one time, so the value never updates (Solid warns STRICT_READ_UNTRACKED). Hint: read it in markup, wrap it in createMemo(() => …) or a function; for a deliberate one-time value write untrack(() => …). | read in markup or `createMemo`; `untrack` for a one-time value; see state |
| `KLOG0028` | {call} runs before {name} is initialized: JavaScript throws ReferenceError here. Hint: move this line below the declaration of {name}. | call the function below the declarations it uses |
| `KLOG0029` | Name {name} is reserved: names which start with __kiln belong to Kiln. Rename it. | rename: `__kiln…` belongs to Kiln |
<!-- /gen -->
