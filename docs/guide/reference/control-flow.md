# Control flow

`Show`, `Switch`/`Match`, `For`, `Loading`, `Errored` are imported from `@plasma-media/kiln`. A ternary and `&&` also work in markup. `.map()` in markup is not a list: use `For`.

## Show, Switch, Match

<!-- gen:props-Show -->
| name | type | default | meaning |
| --- | --- | --- | --- |
| `when` * | `T` | — | condition |
| `fallback` | `Children` | nothing | shown when `when` is falsy |
| `keyed` | `true or false` | `false` | `true`: content is rebuilt when the value changes and gets the value itself |
| `children` | `Children \| ((value: NonNullable<T>) => Children) or Children \| ((value: Accessor<NonNullable<T>>) => Children)` | — | content, or `(value) => …`; without `keyed` the value is a function |
<!-- /gen -->

<!-- gen:props-Switch -->
| name | type | default | meaning |
| --- | --- | --- | --- |
| `fallback` | `Children` | nothing | shown when no `Match` is true |
| `children` | `Children` | — | `Match` elements |
<!-- /gen -->

<!-- gen:props-Match -->
| name | type | default | meaning |
| --- | --- | --- | --- |
| `when` * | `T` | — | condition; the first true `Match` wins |
| `children` | `Children` | — | content |
<!-- /gen -->

Without `keyed`, a function child gets an accessor: `{user => <span>{user()}</span>}`.

```tsx
import { Match, Show, Switch } from "@plasma-media/kiln";

export function Example(props: { name: string | null; state: "a" | "b" }) {
  return <div>
    <Show when={props.name}>{name => <p>{name()}</p>}</Show>
    <Switch>
      <Match when={props.state === "a"}><p>{props.state}</p></Match>
      <Match when={props.state === "b"}><div /></Match>
    </Switch>
  </div>;
}
```

## For

<!-- gen:props-For -->
| name | type | default | meaning |
| --- | --- | --- | --- |
| `each` * | `readonly T[] \| null \| undefined` | — | items |
| `keyed` | `(item: T) => string \| number or false or true` | `true` | function: key of an item; `true`: the item itself; `false`: by position |
| `fallback` | `Children` | nothing | shown when `each` is empty |
| `children` * | `(item: Accessor<T>, index: Accessor<number>) => Children or (item: Accessor<T>, index: number) => Children or (item: T, index: Accessor<number>) => Children` | — | `(item, index)`; which one is a function depends on `keyed`, see above |
<!-- /gen -->

`For` accepts no `id` or `class`: wrap it in a `div`. What the callback receives:

| `keyed` | item | index |
| --- | --- | --- |
| omitted or `true` | value | function |
| function | function | function |
| `false` | function | number |

A repeated key logs `K201` and shows `fallback`.

```tsx
import { For } from "@plasma-media/kiln";

export function Example(props: { rows: { id: string; title: string }[] }) {
  return <div>
    <For each={props.rows} keyed={(row: { id: string; title: string }) => row.id}>
      {(row, index) => <p>{row().title + String(index())}</p>}
    </For>
  </div>;
}
```

## Loading and Errored

<!-- gen:props-Loading -->
| name | type | default | meaning |
| --- | --- | --- | --- |
| `when` | `boolean` | `false` | `true` shows `fallback` |
| `keepPrevious` | `boolean` | `true` | after the first content, keep it during the next load |
| `fallback` | `Children` | nothing | skeleton or spinner |
| `children` | `Children` | — | content |
<!-- /gen -->

<!-- gen:props-Errored -->
| name | type | default | meaning |
| --- | --- | --- | --- |
| `error` | `string \| null` | — | message of a data error; `null` hides it |
| `onReset` | `() => void` | — | called by `reset`: retry here |
| `fallback` * | `Children \| ((error: string, reset: () => void) => Children)` | — | markup, or `(message, reset) => …` |
| `children` | `Children` | — | content; errors thrown inside are caught too |
<!-- /gen -->

`Errored` catches errors of its content (async `onClick`, timers, missing context) and shows the `error` prop. `reset` clears it and calls `onReset`.

An error of `createMemo` read by the markup is caught too. Create the memo inside `Errored`: on Android the error goes to the boundary of the component which made the memo, not of the one which reads it. There the markup keeps the last value of the memo (without `Errored`, the error is only logged), and a part which has never had a value is not shown. On Android, do not let a memo of a module or of your own hook throw on its first run, or an expression written right in the markup: both crash the app.

```tsx
import { Errored, Loading, useQuery } from "@plasma-media/kiln";

export function Example() {
  const query = useQuery<string>({ queryKey: ["name"], queryFn: async () => "Kiln" });
  return <Errored error={query().error} onReset={() => query().refetch()}
    fallback={(message, reset) => <button onClick={reset}><span>{message}</span></button>}>
    <Loading when={query().isLoading} fallback={<div />}>
      <span>{query().data}</span>
    </Loading>
  </Errored>;
}
```

A compiler cannot show a spinner by itself: `Loading` only follows `when`. There is no Suspense.
