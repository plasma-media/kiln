# Data

Load in a `.ts` file, show in a screen. A query has a key and a loading function; screens with the same key share one load and one cache.

```ts file=api.ts
import { fetch } from "@plasma-media/kiln";

export type Movie = { id: string; title: string };
export type Catalog = { items: Movie[] };

export async function loadCatalog(): Promise<Catalog> {
  const response = await fetch("https://example.org/catalog.json");
  if (!response.ok) throw "HTTP " + String(response.status);
  const decoded = await response.json<Catalog>();
  if (!decoded.ok) throw decoded.error;
  return decoded.value;
}
```

```json file=strings/en/app.json
{ "retry": "Retry" }
```

```css
.list { display: flex; flex-direction: column; row-gap: 8px; }
.skeleton { height: 120px; background-color: #222; }
```

```tsx
import { Errored, For, Loading, useQuery, useTranslation } from "@plasma-media/kiln";
import { loadCatalog, type Catalog, type Movie } from "./api";
import styles from "./Example.module.css";

export function Example() {
  const { t } = useTranslation("app");
  const catalog = useQuery<Catalog>({ queryKey: ["catalog"], queryFn: async () => await loadCatalog(), staleTime: 60000 });
  return <Errored error={catalog().error} onReset={() => catalog().refetch()}
    fallback={(message, reset) => <button onClick={reset}>{t("retry")}</button>}>
    <Loading when={catalog().isLoading} fallback={<div class={styles.skeleton} />}>
      <div class={styles.list}>
        <For each={catalog().data?.items} keyed={(movie: Movie) => movie.id}>
          {movie => <span>{movie().title}</span>}
        </For>
      </div>
    </Loading>
  </Errored>;
}
```

Three states to design: loading (`Loading`), error (`Errored`), empty (`For` `fallback`).

- Write `useQuery<T>` and an `async` `queryFn`, or Android gets untyped data.
- Put everything the answer depends on into the key (language, profile, page).
- Work the app already does in Kotlin or the host page goes through `invoke`, not a second copy in TypeScript.

Details: [data reference](reference/data.md), [logic](reference/logic.md).
