/**
 * KILN-28: the documents for people and LLMs follow the compiler. Tables match the catalogs,
 * every example builds for both targets (or gives the error it names), links resolve and the
 * files for LLMs stay small.
 */
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { api, documents, generators, render, root } from "../../tools/docs.mjs";
import { build } from "../src/index.ts";

const read = (file: string) => readFileSync(join(root, file), "utf8");
const files = documents().filter(file => existsSync(join(root, file)));
const references = files.filter(file => file.startsWith("docs/guide/reference/"));

test("tables match the catalogs: node tools/docs.mjs", () => {
  for (const file of files) assert.equal(read(file), render(read(file), file), file);
});

test("every table is shown in a reference file", () => {
  const all = references.map(read).join("\n");
  const missing = Object.keys(generators).filter(name => !all.includes(`<!-- gen:${name} -->`));
  assert.deepEqual(missing, []);
});

test("every export of @plasma-media/kiln is in a reference file", () => {
  const all = references.map(read).join("\n");
  const names = [...api.matchAll(/^export (?:declare )?(?:function|class|interface|type) (\w+)/gm)].map(found => found[1]);
  assert.ok(names.length > 60, `${names.length}`);
  assert.deepEqual([...new Set(names)].filter(name => !new RegExp(`\\b${name}\\b`).test(all)), []);
});

test("relative links resolve", () => {
  for (const file of files) {
    for (const [, link] of read(file).replace(/```[\s\S]*?```/g, "").matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(https?:|#)/.test(link)) continue;
      assert.ok(existsSync(resolve(root, dirname(file), link.split("#")[0])), `${file}: ${link}`);
    }
  }
});

/** An estimate: no tokenizer is a dependency. English with code is about 4 characters a token. */
export const tokens = (text: string) => Math.ceil(text.length / 3.6);

test("the files an LLM reads stay small", context => {
  for (const file of [...references, "llms.txt"].filter(name => existsSync(join(root, name)))) {
    const size = tokens(read(file));
    context.diagnostic(`${file}: ${read(file).length} characters, about ${size} tokens`);
    assert.ok(size <= (file === "llms.txt" ? 2000 : 3000), `${file}: about ${size} tokens`);
  }
});

interface Block { lang: string; meta: Record<string, string>; text: string; line: number }
interface Example { main: Block; extra: Block[] }

function blocks(text: string): Block[] {
  const out: Block[] = [];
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
function examples(text: string): Example[] {
  const out: Example[] = [];
  let extra: Block[] = [];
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

const fixture = join(root, "fixtures/basic");

function compile({ main, extra }: Example, directory: string) {
  cpSync(join(fixture, "node_modules"), join(directory, "node_modules"), { recursive: true });
  const write = (name: string, text: string) => {
    mkdirSync(dirname(join(directory, name)), { recursive: true });
    writeFileSync(join(directory, name), text);
  };
  const config: Record<string, unknown> = { sourceRoot: "src" };
  const route = main.meta.route;
  const name = route ? `pages/${route}` : main.lang === "tsx" ? "Example.tsx" : "example.ts";
  if (route) config.routeRoot = "src/pages";
  else if (main.lang === "ts") config.logic = [name];
  write(`src/${name}`, main.text);
  const imported = /from "\.\/([\w-]+\.module\.css)"/.exec(main.text)?.[1];
  for (const block of extra) {
    if (block.lang === "css") {
      const file = block.meta.file ?? imported;
      assert.ok(file, "a css block needs file= or an import in the next example");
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
  return (["compose", "dom"] as const).map(target => {
    const result = build({ config: join(directory, "kiln.config.json"), target, out: join(directory, `out/${target}`) });
    return { target, ok: result.manifest !== undefined, diagnostics: result.diagnostics };
  });
}

/** `KILN_DOCS_OUT=<dir>` keeps the built projects, to compile their Kotlin by hand. */
const keep = process.env.KILN_DOCS_OUT;

for (const file of files) {
  for (const example of examples(read(file))) {
    const { main } = example;
    test(`${file}:${main.line} ${main.meta.error ? `gives ${main.meta.error}` : "builds"}`, context => {
      const directory = keep ? join(keep, `${file.replace(/\W+/g, "-")}-${main.line}`)
        : mkdtempSync(join(tmpdir(), "kiln-docs-"));
      if (keep) rmSync(directory, { force: true, recursive: true });
      else context.after(() => rmSync(directory, { force: true, recursive: true }));
      for (const result of compile(example, directory)) {
        const list = result.diagnostics.filter(d => d.level === "error" || d.code === "KFR0005");
        const shown = list.map(d => `${d.file}:${d.line} ${d.code} ${d.message}`).join("\n");
        if (main.meta.error) {
          assert.ok(list.some(d => d.code === main.meta.error), `${result.target}:\n${shown}`);
        } else {
          assert.equal(shown, "", result.target);
          assert.ok(result.ok, result.target);
        }
      }
    });
  }
}
