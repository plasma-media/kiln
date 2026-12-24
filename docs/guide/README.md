# Kiln guide

Kiln compiles screens written in a restricted TypeScript/TSX dialect (Solid-style signals, HTML tags, a CSS subset) into Jetpack Compose on Android (TV, phone, tablet: one APK) and Solid/DOM on web, Tizen and webOS. The app ships no JavaScript engine.

## Read in this order

1. [First screen](first-screen.md)
2. [Layout](layout.md)
3. [Focus and the remote](focus-and-remote.md)
4. [Scrolling and lists](scrolling-and-lists.md)
5. [Motion](motion.md)
6. [Data](data.md)
7. [Routes](routes.md)
8. [Speed](speed.md)
9. [Editor checks](editor.md)

## Reference

| topic | file |
| --- | --- |
| Tags and attributes | [elements](reference/elements.md) |
| Flex, block, scrolling | [layout](reference/layout.md) |
| CSS properties | [css](reference/css.md) |
| States, motion, CSS errors | [styling](reference/styling.md) |
| `FocusGroup` | [focus](reference/focus.md) |
| `VirtualList` | [lists](reference/lists.md) |
| `Show`, `For`, `Loading`, `Errored` | [control-flow](reference/control-flow.md) |
| Signals, hooks, context | [state](reference/state.md) |
| Queries, HTTP, native commands | [data](reference/data.md) |
| Routes, history, translations | [routes](reference/routes.md) |
| Platform and window | [platform](reference/platform.md) |
| The TypeScript subset | [logic](reference/logic.md) |
| Built-in functions | [js](reference/js.md) |
| Other error codes | [errors](reference/errors.md) |

For an LLM writing screens, start at [llms.txt](../../llms.txt).

## Status

Kiln is under development. It is not published as a package. Behaviour is checked with tests on Robolectric (Compose) and headless Chromium. Hardware runs were made on a Google TV, 4K HDR; web on a physical TV is not verified. Internals of the compiler are in `docs/dev/` (Russian).
