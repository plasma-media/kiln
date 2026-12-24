# Built-in JavaScript

Only these built-ins compile, with the same behaviour on both targets. Another one is `KLOG0023`. Callbacks take at most the element and index (`reduce`: also the index). `flat` goes one level. `Array.from` with a callback only as `Array.from({ length: n }, (_, i) => …)`.

<!-- gen:js -->
- Global: `parseInt` `parseFloat` `String` `Number` `encodeURIComponent` `decodeURIComponent` `structuredClone` `setTimeout` `setInterval` `clearTimeout` `clearInterval`
- `String`: `fromCharCode` `length` `trim` `trimStart` `trimEnd` `toLowerCase` `toUpperCase` `startsWith` `endsWith` `includes` `indexOf` `lastIndexOf` `slice` `substring` `split` `replace` `replaceAll` `padStart` `padEnd` `at` `repeat` `localeCompare` `charAt` `charCodeAt`
- `console`: `log` `error`
- `Date`: `now`
- `Promise`: `all` `race` `allSettled`
- `Array`: `from` `length` `push` `splice` `shift` `unshift` `reverse` `flat` `fill` `pop` `slice` `concat` `join` `indexOf` `lastIndexOf` `includes` `map` `filter` `reduce` `find` `findLast` `findIndex` `findLastIndex` `at` `sort` `toSorted` `toReversed` `some` `every` `forEach` `flatMap`
- `JSON`: `stringify`
- `Object`: `assign` `keys` `values` `entries` `fromEntries`
- `Number`: `parseInt` `parseFloat` `isNaN` `isFinite` `isInteger` `MAX_SAFE_INTEGER` `MIN_SAFE_INTEGER` `POSITIVE_INFINITY` `NEGATIVE_INFINITY` `NaN` `toFixed` `toString`
- `Math`: `floor` `ceil` `round` `abs` `trunc` `sign` `sqrt` `log` `exp` `clz32` `pow` `min` `max` `random` `sin` `cos` `PI` `E` `LN2` `LN10` `SQRT2`
- `Map`: `size` `get` `set` `has` `delete` `clear` `keys` `values` `entries`
- `Set`: `size` `add` `has` `delete` `clear` `values`
- `Error`: `message`
- `AbortSignal`: `aborted` `throwIfAborted`
- `AbortController`: `signal` `abort`
- `new`: `Map` `Set` `Error` `AbortController`

| not supported | write |
| --- | --- |
| `isNaN` | `Number.isNaN(x)` |
| `isFinite` | `Number.isFinite(x)` |
| `toSpliced` | copy the array and use splice |
| `JSON.parse` | `jsonDecode<T>(text)` |
| `Boolean.toString` | `String(x)` |
| `queueMicrotask` | use await or setTimeout |
<!-- /gen -->

Kiln's own functions (`delay`, `fetch`, `jsonDecode`, …) are in [logic](logic.md) and [data](data.md).

```ts
export function summary(values: readonly number[]): string {
  const total = values.reduce((sum, value) => sum + value, 0);
  return String(Math.max(0, Math.round(total))).padStart(4, "0");
}
```

```ts error=KLOG0023
export function wrong(value: number): boolean {
  return isNaN(value);
}
```

Write `Number.isNaN(value)`.
