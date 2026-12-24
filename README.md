# Kiln

Write screens once in a restricted TypeScript/TSX dialect — Solid-style signals, HTML tags, a CSS subset — and compile them at build time to Jetpack Compose (Android TV, phone, tablet: one APK) and to Solid/DOM (web, Tizen, webOS). No JavaScript engine ships with the app.

```json file=strings/en/app.json
{ "play": "Play", "like": "Like", "liked": "Liked" }
```

```css
.row { display: flex; column-gap: 12px; padding: 48px; }
.button { padding: 8px 16px; border: 2px solid transparent; border-radius: 8px; justify-content: center; }
.button:focus-visible { border-color: white; }
```

```tsx
import { FocusGroup, createSignal, useTranslation } from "@plasma-media/kiln";
import styles from "./Example.module.css";

export function Example() {
  const { t } = useTranslation("app");
  const [liked, setLiked] = createSignal(false);
  return <FocusGroup id="actions" class={styles.row} targets={["play", "like"]} initialFocus="play">
    <button id="play" class={styles.button}>{t("play")}</button>
    <button id="like" class={styles.button} onClick={() => setLiked(!liked())}>
      {liked() ? t("liked") : t("like")}
    </button>
  </FocusGroup>;
}
```

## Quick start

Needs Node (see `.nvmrc`), pnpm 12.5.1, and for Android JDK 21 with the Android SDK.

```sh
pnpm install --frozen-lockfile
pnpm typecheck && pnpm test
node cli/bin/kiln.mjs build --config fixtures/basic/kiln.config.json --target compose --out build/kiln/compose
node cli/bin/kiln.mjs build --config fixtures/basic/kiln.config.json --target dom --out build/kiln/dom
./gradlew -p fixtures/android-app assembleDebug
pnpm --dir fixtures/web-app dev
```

## Documentation

- [Guide](docs/guide/README.md): first screen, layout, focus, lists, motion, data, routes, speed, editor.
- [Reference](docs/guide/README.md#reference): tags, CSS, components, hooks, errors.
- [llms.txt](llms.txt): the short entry for an LLM writing screens.
- Compiler internals and decisions: `docs/dev/`, `docs/decisions.md` (Russian).

## Status

Under development; the API may change. Not published as a package. Tested with Robolectric and headless Chromium; hardware runs on a Google TV, 4K HDR. Known gaps: arrow-key navigation on web needs the host app ([focus](docs/guide/reference/focus.md)); grid and `sticky` are not supported. The first proof of concept, `poc/tsx-ui-compiler`, is kept for reference only.

## License

[Apache-2.0](LICENSE). Third-party components: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md); the bundled Inter font is under the [SIL OFL 1.1](targets/compose/runtime/ui/src/main/assets/inter/OFL.txt). The benchmark in `bench/ui-proto` contains code from the Plasma app, is under [GPL-3.0](bench/ui-proto/LICENSE), and is not part of the library.
