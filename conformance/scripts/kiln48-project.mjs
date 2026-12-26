// The screens of `fixtures/kiln48` as a project, for CompiledKiln48Test and `conformance/kiln48.mjs`.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export const CASES = JSON.parse(readFileSync(join(repo, "conformance/kiln48.cases.json"), "utf8"));
export const SCREENS = [...new Set(CASES.map(entry => entry.screen ?? entry.name))];

export function writeKiln48Project(directory) {
  mkdirSync(directory, { recursive: true });
  cpSync(join(repo, "fixtures/kiln48"), directory, { recursive: true });
  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", lib: ["ES2023", "DOM"], module: "ESNext", moduleResolution: "bundler", jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(directory, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }));
}
