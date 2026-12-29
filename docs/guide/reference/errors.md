# Errors

Messages are `file:line:column: error CODE: text`. CSS codes are in [styling](styling.md), logic codes (`KLOG`) in [logic](logic.md), translations and routes in [routes](routes.md), focus in [focus](focus.md) (`KFOC0005` is a warning: [a control which the arrows do not reach](focus.md#warning-the-arrows-do-not-reach-a-control)).

<!-- gen:codes-K-KTGT-KFR -->
| code | message | do this |
| --- | --- | --- |
| `K126` | JSX tag must resolve to a primitive or a function component. | use a listed tag, or a component with a capital name |
| `K127` | Unsupported JSX attribute. | see the attribute table; styles are classes |
| `K128` | Construct crosses the UI dialect boundary. | the message names the construct; simplify the markup |
| `K129` | &lt;{inner}> inside a &lt;button>: HTML does not allow it. The outer &lt;button> is at {outer}{through}. Hint: put the two side by side in a &lt;div>. | put them side by side in a `div`; a branch closed by a literal prop does not count |
| `K201` | Duplicate static list key. | give every item its own key |
| `K401` | Generated Kotlin compilation error. | read the TSX position in the Gradle output; if the TSX looks right, report a compiler bug |
| `KFR0001` | TS{code}: {message} | fix the TypeScript error |
| `KFR0002` | Invalid Kiln configuration: {reason} | fix `kiln.config.json` |
| `KFR0003` | Source file is missing from the TypeScript project. | add the file to `include` of tsconfig |
| `KFR0004` | CSS module {path} does not exist. | fix the import path of the CSS module |
| `KFR0005` (warning) | TS{code}: {message} | warning only: fix the TypeScript problem |
| `KFR0006` | Import from {specifier} is deprecated; use "@plasma-media/kiln". | import from `@plasma-media/kiln`, or use the tag from the hint |
| `KFR0007` | Import of {specifier} has no file in the output: {reason}. Use "import type" if only types are needed. | import a source file, or use `import type` |
| `KFR0008` | Modules {first} and {second} get the same output name; rename one of them. | rename one of the two files |
| `KTGT0001` | {what} is not supported by target {target}: {text} | remove it, or guard with `usePlatform()` |
<!-- /gen -->
