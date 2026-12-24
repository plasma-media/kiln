# Editor checks

TypeScript (through the package `tsconfig`) underlines unknown tags and attributes. `oxlint`, `oxfmt` and `stylelint` add messages with Kiln codes; their settings ship in `@plasma-media/kiln` and are built from the same catalogs as the compiler.

```sh
pnpm add -D oxlint@1.99.0 oxfmt@0.84.0 stylelint@18.2.0
```

```js
// oxlint.config.ts
import kiln from "@plasma-media/kiln/oxlint";
export default { extends: [kiln] };
```

```js
// oxfmt.config.mjs
import kiln from "@plasma-media/kiln/oxfmt";
export default kiln;
```

```js
// stylelint.config.mjs
export default { extends: ["@plasma-media/kiln/stylelint"] };
```

```sh
pnpm exec oxlint -c oxlint.config.ts src/screens
pnpm exec oxfmt -c oxfmt.config.mjs --check src/screens
pnpm exec stylelint 'src/**/*.module.css'
```

For an app that builds one target: `kilnStylelint({ targets: ["compose"] })`.

Extensions: VS Code `oxc.oxc-vscode` and `stylelint.vscode-stylelint`; JetBrains Oxc plugin and built-in Stylelint. The editors were not tried by hand; the command line was.

## What only the build sees

Value shapes (colours, lengths, shorthand parts, unknown tokens), links between CSS and TSX (block and scroll rules `KCSS0026`/`KCSS0027`, `absolute` without a positioned parent), types, translations, routes and the logic profile. Run `kiln check` before committing.
