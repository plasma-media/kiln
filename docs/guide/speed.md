# Speed

The goal is a screen that reacts like hand-written Compose on a cheap TV. What matters:

1. **Lists:** `VirtualList` with a stable key and, for equal cards, `itemSize`.
2. **Components:** split big screens. A change recomposes the component that reads it, and one component larger than about 500 nodes may not compile.
3. **Signals:** read them where they are shown, not in the body.
4. **Images:** give a CSS size; use the right resolution.
5. **Effects:** `filter`, `clip-path`, `mask-image` cost GPU time; test on the TV.
6. **Focus:** delay heavy work until focus rests.

## Measure

Measure a release build, AOT-compiled, on the real device. An emulator or a test does not show TV performance. `logFrame(tag, message)` writes timing marks. Benchmark screens live in `bench/ui-proto`.
