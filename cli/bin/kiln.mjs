#!/usr/bin/env node
import { parseArgs } from "node:util";
import { build, check, formatDiagnostic, inputs } from "../src/index.ts";

try {
  const [command, ...args] = process.argv.slice(2);
  const { values } = parseArgs({
    args,
    options: { config: { type: "string" }, target: { type: "string" }, platform: { type: "string" }, out: { type: "string" } },
  });
  const { config, target, platform, out } = values;
  if (command === "check") {
    if (!config) throw new Error("Usage: kiln check --config <path>");
    const result = check({ config });
    for (const diagnostic of result.diagnostics) console.error(formatDiagnostic(diagnostic));
    if (result.diagnostics.some(diagnostic => diagnostic.level === "error")) process.exitCode = 1;
  } else if (command === "inputs") {
    if (!config) throw new Error("Usage: kiln inputs --config <path>");
    for (const [file, hash] of Object.entries(inputs({ config }))) console.log(`${hash} ${file}`);
  } else if (command !== "build" || !config || !out || (target !== "compose" && target !== "dom")) {
    throw new Error("Usage: kiln build --config <path> --target compose|dom [--platform <name>] --out <dir>\n       kiln check --config <path>\n       kiln inputs --config <path>");
  } else {
    const result = build({ config, target, platform, out });
    for (const diagnostic of result.diagnostics) console.error(formatDiagnostic(diagnostic));
    if (!result.manifest) process.exitCode = 1;
  }
} catch (error) {
  // Keep host paths from filesystem errors out of build logs.
  console.error(`kiln: ${error.code ? error.code + ": " + (error.syscall ?? "build failed") : error.message}`);
  process.exitCode = 1;
}
