# Routes, history, translations

## Routes

Set `"routeRoot"` in `kiln.config.json`. The file path is the URL: `pages/index.ts` → `/`, `pages/title/$id.ts` → `/title/$id`. A static segment beats a parameter.

<!-- gen:type-FileRouteConfig -->
| name | type | default | meaning |
| --- | --- | --- | --- |
| `component` * | `((props: {}) => unknown) \| ((props: { children: any }) => unknown)` | — | the screen component |
| `search` | `Readonly<Record<string, "string" \| "string?" \| "number" \| "number?" \| "boolean" \| "boolean?">>` | none | query parameters and their types; `?` marks optional ones |
| `history` | `boolean` | `true` | `false`: a temporary screen which Back and Forward skip |
<!-- /gen -->

`search` types: `"string"`, `"number"`, `"boolean"`, each with optional `?`.

```tsx file=Details.tsx
export function Details() {
  return <div />;
}
```

```ts route=title/$id.ts
import { createFileRoute } from "@plasma-media/kiln";
import { Details } from "../../Details";

export const Route = createFileRoute("/title/$id")({
  component: Details,
  search: { from: "string?" },
});
```

## Search parameters

`useSearch<T>()` returns an accessor of the `search` of the page: `search().page`. Values have their own kinds: `"number"` is a number, `"boolean"` a boolean. `T` is written in the call, and the build checks it against the routes from which the call is reached (`KROUTE0005`, with the call to write as its hint).

```tsx file=Listing.tsx
import { useSearch } from "@plasma-media/kiln";

export function Listing() {
  const search = useSearch<{ from?: string; page?: number }>();
  return <div>
    <span>{`${search().from ?? ""} ${search().page ?? 1}`}</span>
  </div>;
}
```

```ts route=listing.ts
import { createFileRoute } from "@plasma-media/kiln";
import { Listing } from "../Listing";

export const Route = createFileRoute("/listing")({
  component: Listing,
  search: { from: "string?", page: "number?" },
});
```

- `T` is an object of `string`, `number` and `boolean` fields: a `type`, an `interface`, an intersection, also imported. No `any`, `Record`, union of types or of literals: an address can give any string.
- A field is required only if every reaching route declares it without `?`. What the build cannot follow (a component passed as a value, or one no route reaches) is checked against all routes.
- The value belongs to the history entry of the page: `navigate` or `replace` to the same path with another `search` shows a new page with it, and a page which is left still reads its own. Outside a page it follows the current entry. Without a router, optional fields are `undefined`, required ones `""`, `0`, `false`.
- An address with a value of another kind (`?page=abc`) or a repeated key matches no route; unknown keys are ignored.
- `Object.keys`, `values`, `entries`, `JSON.stringify` and `invoke` do not take a value with optional fields: read the fields by name.
- In a logic `.ts` module compare an absent field with `?? null`, not with `undefined`.

## Navigation

<!-- gen:type-RouteDestinationInput -->
| name | type | default | meaning |
| --- | --- | --- | --- |
| `to` * | `string` | — | path of the route, a string literal |
| `params` | `Readonly<Record<string, string>>` | — | values of `$name` segments |
| `search` | `Readonly<Record<string, string \| number \| boolean>>` | — | query parameters |
| `replace` | `boolean` | `false` | replace the current history entry |
<!-- /gen -->

```tsx file=pages/index.ts
import { createFileRoute } from "@plasma-media/kiln";
import { Example } from "../Example";

export const Route = createFileRoute("/")({ component: Example });
```

```tsx file=pages/title/$id.ts
import { createFileRoute } from "@plasma-media/kiln";
import { Details } from "../../Details";

export const Route = createFileRoute("/title/$id")({ component: Details });
```

```tsx file=Details.tsx
export function Details() {
  return <div />;
}
```

```tsx
import { useNavigate, useGoBack, useBackHandler, useRouteParams } from "@plasma-media/kiln";

export function Example() {
  const navigate = useNavigate();
  const goBack = useGoBack();
  const params = useRouteParams();
  useBackHandler(() => false);
  return <div>
    <button onClick={() => navigate({ to: "/title/$id", params: { id: "7" } })}>
      <span>{params().id}</span>
    </button>
    <button onClick={goBack} aria-label={params().id} />
  </div>;
}
```

Screens get parameters with `useRouteParams()`, not props: every prop of a route component except `children` is optional. Types: `FileRoute`, `RouteNavigateFn`.

## History

One history, browser semantics: a new navigation drops forward entries; `replace` and leaving a `history: false` screen replace the slot. The host creates the router (`createRouter()` + `RouteOutlet` on web, `rememberKilnRouter` + `AppNavigation` on Android). Android saves history and scroll/focus keys across process death (up to 50 entries); text fields and dialogs are not saved. A web reload starts clean.

`useRouteContext()` keeps the position of a history entry. The screen saves it and passes it back to the list:

<!-- gen:type-RouteContextHandle -->
| name | type | default | meaning |
| --- | --- | --- | --- |
| `scrollAnchor` * | `Accessor<string \| null>` | — | saved scroll key of this history entry |
| `focusKey` * | `Accessor<string \| null>` | — | saved focus target of this entry |
| `save` * | `(scrollAnchor: string \| null, focusKey: string \| null) => void` | — | store both |
<!-- /gen -->

## Translations

Config: `"translations": { "root": "strings", "locales": ["en", "ru"] }`. One JSON file per namespace per locale; the first locale defines the keys. `useTranslation("app").t(key, args)`; `{{name}}` parameters; plural forms `_one`, `_few`, `_many`, `_other` chosen by numeric `count`. Text written in markup is `KI18N0008`. The host switches the language with `setLocale`. Types: `Translator`.

```json file=strings/en/app.json
{ "title": "Movies", "count_one": "{{count}} movie", "count_other": "{{count}} movies" }
```

```tsx
import { useTranslation } from "@plasma-media/kiln";

export function Example(props: { n: number }) {
  const { t } = useTranslation("app");
  return <div><h1>{t("title")}</h1><span>{t("count", { count: props.n })}</span></div>;
}
```

## Errors

<!-- gen:codes-KI18N-KROUTE -->
| code | message | do this |
| --- | --- | --- |
| `KI18N0001` | Missing translation. | add the key to every locale |
| `KI18N0002` | Unexpected translation. | remove the key, or add it to the first locale |
| `KI18N0003` | Different translation parameters across locales. | use the same `{{name}}` parameters in all locales |
| `KI18N0004` | Missing required plural form. | add the plural forms of the language |
| `KI18N0005` | Unknown translation namespace. | the namespace is the file name in the locale folder |
| `KI18N0006` | Unknown translation key. | use a key of the catalog |
| `KI18N0007` | Invalid translation parameter. | pass only parameters of the message |
| `KI18N0008` | Use a translation for text in markup. | move the text to the catalog: `t("key")` |
| `KI18N0009` | Invalid translation catalog. | fix the JSON of the catalog |
| `KROUTE0001` | Invalid route declaration. | `createFileRoute(path)({ component, … })` in a file under `routeRoot` |
| `KROUTE0002` | Unknown route. | navigate only to a declared path, written as a literal |
| `KROUTE0003` | Invalid route parameters. | match `params` and `search` with the route |
| `KROUTE0004` | A route component requires props. | make the props optional, or wrap the component; read parameters with `useRouteParams()` or `useSearch()` |
| `KROUTE0005` | The type of useSearch() does not fit the routes. | write the `T` of the hint: its fields must fit every route which reaches the call |
<!-- /gen -->
