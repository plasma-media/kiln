# Platform, TV mode, window

| hook | returns | changes |
| --- | --- | --- |
| `usePlatform()` | `"android"`, `"web"`, `"tizen"`, `"webos"` | never: constant of the build |
| `useTvMode()` | accessor of `boolean` | `setTvMode` |
| `useWindowClass()` | accessor of `"compact"` (< 600), `"medium"`, `"expanded"` (≥ 840), dp / CSS px | window size |
| `setTvMode(value)` | — | `null` returns to detection |

Types: `Platform`, `PlatformRegistry`, `WindowClass`. Android detects a TV by UI mode or `leanback`; on web `tizen` and `webos` are TVs.

```tsx
import { Show, usePlatform, useTvMode, useWindowClass } from "@plasma-media/kiln";

export function Example() {
  const platform = usePlatform();
  const tv = useTvMode();
  const size = useWindowClass();
  return <div>
    <Show when={platform === "tizen"}><div /></Show>
    <Show when={tv()} fallback={<div />}><div /></Show>
    <Show when={size() !== "compact"}><div /></Show>
  </div>;
}
```

- Sizes and spacing: use `@media`. Hooks are for different structure.
- Read `tv()` and `size()` in markup or a memo. A value read in the body is not updated on web.
- Branches of another platform are removed from the build, so platform-only features there are not errors. A branch stays when the condition comes from a memo, `let`, a child prop or a function parameter.
- Choose the platform: `kiln build --target dom --platform tizen`; Vite `kiln({ config, platform })`; Gradle always `android`.

## Logging

`logFrame(tag, message)` writes a timing line for measurements.

## Speed on a TV

- `VirtualList` with `itemSize` and `overscan` for long lists; `keyed` by id.
- Give images and lists a CSS size; do not animate `width`/`height`, prefer `transform` and `opacity`.
- Delay work that follows focus (a timer) instead of loading on every step.
- Avoid `filter`, `clip-path`, `mask-image` (`KCSS0011`).
- Split screens into components: recomposition is per component.
- On Android measure a release build after AOT compilation. Numbers from an emulator are not hardware numbers.

## Target errors

`KTGT0001`: the feature does not exist on the target being built. Guard it with `usePlatform()`.
