# Kiln

Declarative UI written in a restricted TypeScript/TSX dialect and compiled at build time to native targets:
Jetpack Compose (Android TV, Android) and DOM (web). No JavaScript engine ships with the app.

Status: design stage. The proof of concept lives in the Plasma app repository (`tools/tsx-ui-compiler`).

Planned scope:

- Fully declarative markup with a CSS-like property subset, interpreted per platform.
- One navigation and input model with adapters for D-pad, mouse and touch.
- Frontend on the oxc toolchain and tsrs for types and diagnostics; no legacy TypeScript compiler.
- Source maps and golden tests for every emitter.
