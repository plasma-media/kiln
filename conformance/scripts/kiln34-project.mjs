// The screens of `fixtures/kiln34` as a project, for CompiledKiln34Test and `conformance/kiln34.mjs`.
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export const SCREENS = ["Rows", "Details", "Form", "Queries", "Nested", "Fill", "Page", "Tabs", "Data", "Lists", "Scrolls", "Edit", "Todo", "Profile", "Filter", "Feed", "Cart", "Mix", "Shapes", "Frame", "Narrow", "Rich", "Percent", "Focusing", "Caret", "Dialogs", "RootFull", "RootHalf", "RootBounds", "RootCalc", "RootCentred", "RootWrapped", "Words", "WordsBare", "WordsLater", "Slots", "AbsFill", "AbsCorner", "AbsStretchW", "AbsStretchH", "AbsSized", "AbsWrapped", "RootChain", "RootShown", "RootShared", "RootCaller", "RootHigh", "RootHighHalf", "RootLeast", "RootMost", "Ambient", "AmbientLayers", "BuildFixes", "Sized"];

/** Buttons pressed after the first look; the screen is read again as `Name!`. */
export const CLICKS = {
  Edit: ["fill"], Todo: ["add", "toggle", "bump", "remove"], Profile: ["fill", "save"], Filter: ["sort", "hide"],
  Feed: ["more", "pick"], Cart: ["tea", "milk", "tea"], Mix: ["go"], Shapes: ["go"], Frame: ["commit", "bump", "loop", "later"], Narrow: ["pick", "wait"],
  WordsLater: ["open", "change", "inner"],
  Rich: ["bump"],
  Dialogs: ["n1", "n2", "n3", "n4", "n5"],
  Focusing: ["a", "b", "a", "go"],
  BuildFixes: ["go"],
  Sized: ["grow"],
};

export function writeKiln34Project(directory) {
  mkdirSync(directory, { recursive: true });
  cpSync(join(repo, "fixtures/kiln34"), directory, { recursive: true });
  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", lib: ["ES2023", "DOM"], module: "ESNext", moduleResolution: "bundler", jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(directory, "kiln.config.json"),
    JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json", translations: { root: "strings", locales: ["en"] } }));
}
