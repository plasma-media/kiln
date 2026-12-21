#!/usr/bin/env node
import { parseArgs } from "node:util";
import { build, formatDiagnostic } from "../src/index.ts";

try {
  const [command, ...args] = process.argv.slice(2);
  const { values } = parseArgs({
    args,
    options: { config: { type: "string" }, target: { type: "string" }, out: { type: "string" } },
  });
  const { config, target, out } = values;
  if (command !== "build" || !config || !out || (target !== "compose" && target !== "dom")) {
    throw new Error("Usage: kiln build --config <path> --target compose|dom --out <dir>");
  }
  const result = build({ config, target, out });
  for (const diagnostic of result.diagnostics) console.error(formatDiagnostic(diagnostic));
  if (!result.manifest) process.exitCode = 1;
} catch (error) {
  // Keep host paths from filesystem errors out of build logs.
  console.error(`kiln: ${error.code ? error.code + ": " + (error.syscall ?? "build failed") : error.message}`);
  process.exitCode = 1;
}
