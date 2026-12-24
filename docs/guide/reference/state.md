# State, hooks, context

The API follows Solid 2.0. Exports: `createSignal`, `createMemo`, `createEffect`, `onCleanup`, `untrack`, `flush`, `createContext`, `useContext`, `omit`, `merge`. Types: `Accessor`, `Setter`, `Context`, `Children`, `Class`, `Element`, `ElementRef`.

## The setup runs once

A component, a slot and a custom hook run once per instance; only markup and functions stay live. On Android the compiler remembers setup values to keep this rule.

- Live: expressions inside markup, `createMemo`, functions (`const label = () => props.id`).
- Not live: a read in the body (`const x = count()`, `const { id } = props`), hook arguments, a ternary or a value returned as the root. A build error `KLOG0027`, also through your functions and hooks.
- Deliberate one-time value: `untrack(() => …)`. Allowed without it: `createSignal(props.x)` and props named `initial*`, `default*`, `static*`.
- Hook arguments (the `queryKey` of `useQuery`) may read props and route parameters, not signals. To change them, remount: `<Show keyed>` or a keyed `For`.

```tsx
import { createMemo, createSignal } from "@plasma-media/kiln";

export function Example(props: { base: number }) {
  const [count, setCount] = createSignal(0);
  const total = createMemo(() => props.base + count());
  return <button onClick={() => setCount(value => value + 1)}><span>{total()}</span></button>;
}
```

- `createSignal` returns `[read, write]`; `write(value)` or `write(previous => next)`. The new value is visible after the handler or after `flush()`.
- `createEffect(compute, apply)`: `apply` gets the computed value and may return a cleanup. No `await` in either (`KLOG0022`).
- On Android `apply` does not run again for a prop change that leaves `compute` unchanged.
- Timers `setTimeout`/`setInterval` in a component are cleared on unmount. Timers made inside `.ts` logic functions are not: clear them yourself.
- `onClick={async (signal: AbortSignal) => …}` is cancelled on unmount; pass `signal` on.

## Custom hooks and module state

A hook is a top-level function without JSX that calls a hook or a signal primitive. Call it in a component body, a hook or a slot, never in a condition, loop, handler or after an early `return` (`KLOG0026`). A `createSignal` at module top level is one value for the whole app. It survives rotation, not process death.

```ts file=counter.ts
import { createSignal } from "@plasma-media/kiln";

export const [total, setTotal] = createSignal(0);

export function useCounter() {
  const [count, setCount] = createSignal(0);
  return { count, add: () => { setCount(value => value + 1); setTotal(value => value + 1); } };
}
```

```tsx
import { useCounter, total } from "./counter";

export function Example() {
  const counter = useCounter();
  return <button onClick={counter.add} aria-label={String(total())}><span>{counter.count()}</span><span>{total()}</span></button>;
}
```

`createEffect` at module top level is `KLOG0026`.

## Context

```tsx
import { createContext, useContext, type Accessor } from "@plasma-media/kiln";

const Theme = createContext<Accessor<string>>(() => "dark");

function Label() {
  const theme = useContext(Theme);
  return <span>{theme()}</span>;
}

export function Example(props: { theme: string }) {
  return <Theme value={() => props.theme}><Label /></Theme>;
}
```

- The context is its own provider. Declare it at module top level.
- A changed `value` of a live provider is not seen: put signals or functions inside.
- Without a default, a missing provider throws; `Errored` catches it. Then call `useContext` unconditionally in the component body (`KLOG0026`).

## Query cache

All `useQuery` calls share one client per app, so data is shared by key ([data](data.md)).
