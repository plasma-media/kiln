# First screen

## Project

A Kiln project is a folder with `kiln.config.json`:

```json
{ "sourceRoot": "src", "translations": { "root": "strings", "locales": ["en"] } }
```

and a `tsconfig.json`:

```json
{ "extends": "@plasma-media/kiln/tsconfig", "include": ["src"] }
```

Optional config fields: `routeRoot` ([routes](routes.md)), `tokens` (a theme file for CSS variables), `logic` (extra `.ts` entry files), `targets`.

## Screen

Three files: strings, styles, screen. Text in markup always comes from strings.

```json file=strings/en/app.json
{ "title": "Hello", "add": "Add", "count_one": "{{count}} item", "count_other": "{{count}} items" }
```

```css
.screen { display: flex; flex-direction: column; row-gap: 16px; padding: 48px; }
.title { font-size: 32px; font-weight: 700; }
.button { padding: 8px 16px; border: 2px solid transparent; border-radius: 8px; justify-content: center; }
.button:focus-visible { border-color: white; }
```

```tsx
import { createSignal, useTranslation } from "@plasma-media/kiln";
import styles from "./Example.module.css";

export function Example() {
  const { t } = useTranslation("app");
  const [count, setCount] = createSignal(0);
  return <div class={styles.screen}>
    <h1 class={styles.title}>{t("title")}</h1>
    <span>{t("count", { count: count() })}</span>
    <button class={styles.button} onClick={() => setCount(value => value + 1)}>{t("add")}</button>
  </div>;
}
```

The body of `Example` runs once; `count()` in the markup stays live ([state](reference/state.md)).

## Build

The compiler runs from the repository checkout with Node:

```sh
node cli/bin/kiln.mjs check --config path/to/kiln.config.json
node cli/bin/kiln.mjs build --config path/to/kiln.config.json --target compose --out build/kiln/compose
node cli/bin/kiln.mjs build --config path/to/kiln.config.json --target dom --out build/kiln/dom
```

`check` verifies every target without writing. In an app you use the plugins: Gradle plugin `app.kiln.android` for Android, `@plasma-media/kiln-vite-plugin` for web. Working setups: `fixtures/android-app` and `fixtures/web-app`. Setup details: `docs/dev/build.md` (Russian).

## Put it in the app

- **Android:** each exported component `Name` becomes the composable `Screen_Name`. Call it inside `setContent`. It brings its own focus host.
- **Web:** `screens["screens/Home.tsx#Home"]` from `virtual:kiln/screens`, mounted with `render`.

## Errors

A message names file, line, column and code. Every code is in the reference; the [errors page](reference/errors.md) says where.
