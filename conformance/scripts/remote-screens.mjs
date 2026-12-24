// The project of KILN-33/4, walked by the remote on both targets: the recipe «Rows of focusable cards» of
// docs/guide/reference/lists.md as written there, and the form with its dialog of fixtures/eval28/profile.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(fileURLToPath(new URL(".", import.meta.url)), "../..");

export function writeRemoteProject(directory) {
  const recipe = readFileSync(join(repo, "docs/guide/reference/lists.md"), "utf8").split("## Rows of focusable cards")[1];
  const block = language => recipe.split("```" + language + "\n")[1].split("```")[0];
  const profile = join(repo, "fixtures/eval28/profile");
  cpSync(join(profile, "src"), join(directory, "src"), { recursive: true });
  cpSync(join(profile, "strings"), join(directory, "strings"), { recursive: true });
  mkdirSync(join(directory, "src/screens"), { recursive: true });
  writeFileSync(join(directory, "src/screens/Example.module.css"), block("css"));
  writeFileSync(join(directory, "src/screens/Example.tsx"), block("tsx"));
  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", module: "ESNext", moduleResolution: "bundler", jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(directory, "kiln.config.json"),
    JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json", translations: { root: "strings", locales: ["en"] } }));
}
