// The examples of the documents, as projects the compiler can build. Used by
// cli/test/docs.test.ts and by the Android fixture, which compiles their Kotlin.
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { root } from "./docs.mjs";

function blocks(text) {
  const out = [];
  const lines = text.split("\n");
  for (let at = 0; at < lines.length; at++) {
    const open = /^```(\w+)(.*)$/.exec(lines[at]);
    if (!open) continue;
    const from = at + 1;
    while (++at < lines.length && lines[at] !== "```");
    const meta = Object.fromEntries(open[2].trim().split(/\s+/).filter(Boolean)
      .map(word => [word.split("=")[0], word.split("=")[1] ?? ""]));
    out.push({ lang: open[1], meta, text: lines.slice(from, at).join("\n") + "\n", line: from });
  }
  return out;
}

/** CSS, JSON and `file=` blocks belong to the next `tsx` or `ts` block without `file=`. */
export function examples(text) {
  const out = [];
  let extra = [];
  for (const block of blocks(text)) {
    const code = block.lang === "tsx" || block.lang === "ts";
    if (code && !("file" in block.meta) && !("config" in block.meta)) {
      out.push({ main: block, extra });
      extra = [];
    } else if (code && "file" in block.meta || block.lang === "css" || block.lang === "json" && "file" in block.meta) {
      extra.push(block);
    }
  }
  return out;
}

/** Writes the project of one example and returns the path of its `kiln.config.json`. */
export function writeExample({ main, extra }, directory) {
  cpSync(join(root, "fixtures/basic/node_modules"), join(directory, "node_modules"), { recursive: true });
  const write = (name, text) => {
    mkdirSync(dirname(join(directory, name)), { recursive: true });
    writeFileSync(join(directory, name), text);
  };
  const config = { sourceRoot: "src" };
  const route = main.meta.route;
  const name = route ? `pages/${route}` : main.lang === "tsx" ? "Example.tsx" : "example.ts";
  if (route) config.routeRoot = "src/pages";
  else if (main.lang === "ts") config.logic = [name];
  write(`src/${name}`, main.text);
  const imported = /from "\.\/([\w-]+\.module\.css)"/.exec(main.text)?.[1];
  for (const block of extra) {
    if (block.lang === "css") {
      const file = block.meta.file ?? imported;
      if (!file) throw new Error("a css block needs file= or an import in the next example");
      write(`src/${file}`, block.text);
    } else if (block.lang === "json") {
      config.translations = { root: "strings", locales: ["en"] };
      write(block.meta.file, block.text);
    } else {
      write(`src/${block.meta.file}`, block.text);
      if (block.meta.file.startsWith("pages/")) config.routeRoot = "src/pages";
    }
  }
  write("kiln.config.json", JSON.stringify(config));
  write("tsconfig.json", JSON.stringify({ extends: "@plasma-media/kiln/tsconfig", include: ["src"] }));
  return join(directory, "kiln.config.json");
}
