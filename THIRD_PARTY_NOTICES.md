# Third-Party Notices

This repository includes or depends on the following third-party components.

## Mozilla Rhino — `DoubleFormatter` & `MathUtils` (Schubfach)

- **Repository:** https://github.com/mozilla/rhino
- **Commit:** `24ff6229c145e61dba66c9d4743b1dca17c75158` (2026-12-20)
- **Upstream paths:**
  - `rhino/src/main/java/org/mozilla/javascript/dtoa/DoubleFormatter.java`
  - `rhino/src/main/java/org/mozilla/javascript/dtoa/MathUtils.java`
- **Local paths:**
  - `targets/compose/runtime/logic/src/main/java/app/kiln/logic/DoubleFormatter.java`
  - `targets/compose/runtime/logic/src/main/java/app/kiln/logic/MathUtils.java`
- **License:** MIT (only these two MIT-licensed files were ported; no MPL-2.0 files from Rhino were copied)
- **Copyright:** Copyright 2018-2020 Raffaello Giulietti

```text
Copyright 2018-2020 Raffaello Giulietti

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## `@jridgewell/gen-mapping`

- **Repository:** https://github.com/jridgewell/sourcemaps (каталог `gen-mapping` монорепозитория)
- **Version:** `0.3.13`
- **Usage:** `core/package.json` (`core/logic/src/source-map.ts`)
- **License:** MIT
- **Copyright:** Copyright 2024 Justin Ridgewell

```text
Copyright 2024 Justin Ridgewell <justin@ridgewell.name>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## `@solidjs/compiler`

Kiln uses the MIT-licensed `@solidjs/compiler@2.0.5` for the JavaScript UI
golden tests. The Vite integration already uses this version through
`@solidjs/vite-plugin`. The package includes its MIT license with copyright
2016–2025 Ryan Carniato.

## Coil 3 (`coil-compose`, `coil-network-okhttp`)

- **Repository:** https://github.com/coil-kt/coil
- **Version:** `3.6.3`
- **Usage:** `targets/compose/runtime/ui/build.gradle.kts` (`KilnImage.kt`)
- **License:** Apache-2.0
