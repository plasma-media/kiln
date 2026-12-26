import { cpSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** `fixtures/kiln45/src` as a project in `directory`, for the node test and for kotlinc. */
export function writeRouteProject(directory) {
  cpSync(resolve(import.meta.dirname, "../basic/node_modules"), join(directory, "node_modules"), { recursive: true });
  cpSync(join(import.meta.dirname, "src"), join(directory, "src"), { recursive: true });
  writeFileSync(join(directory, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", routeRoot: "src/pages" }));
  writeFileSync(join(directory, "tsconfig.json"),
    JSON.stringify({ extends: "@plasma-media/kiln/tsconfig", include: ["src"] }));
}
