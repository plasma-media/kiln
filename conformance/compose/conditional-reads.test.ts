// KILN-50: what Compose composes must not stand in a condition of an expression. A composable call,
// a `LocalX.current`, or a lambda the compiler memoizes, in an `if` nested in the `then` of another,
// disposes the content of the node which takes the value. Every generated Kotlin file of every
// fixture is read here.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

const files = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap(entry =>
  entry.name === "node_modules" || entry.name === "build" ? []
    : entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)]);

/** Every `@Composable` function of the runtime, and those of Compose the emitter writes. */
const composable = new Set(["remember", "rememberUpdatedState", "rememberCoroutineScope",
  "collectIsHoveredAsState", "collectIsPressedAsState"]);
for (const file of files(join(root, "targets/compose/runtime/ui/src/main"))) {
  const declared = /@Composable\s*(?:@\w+(?:\([^)]*\))?\s*)*(?:(?:internal|public|private|inline)\s+)*fun\s+(?:<[^>]*>\s*)?(?:[\w<>?.]+\.)?(\w+)\s*\(/g;
  for (const [, name] of readFileSync(file, "utf8").matchAll(declared)) composable.add(name);
}
const call = new RegExp(`\\b(?:${[...composable].join("|")})\\s*[({<]|\\bLocal\\w+\\.current\\b|\\.composed\\s*[({]`);

/** Conditions which may hold such a call, each with the reason why it is harmless. */
const allowed: { pattern: RegExp; reason: string }[] = [];

/** The index where the expression which starts at `from` ends: a `,`, `;`, line end or closing bracket of its level. */
function end(code: string, from: number): number {
  let depth = 0;
  for (let at = from; at < code.length; at++) {
    const char = code[at];
    if (char === "(" || char === "{" || char === "[") depth++;
    else if (char === ")" || char === "}" || char === "]") {
      if (depth === 0) return at;
      depth--;
    } else if (depth === 0 && (char === "," || char === ";" || char === "\n")) return at;
  }
  return code.length;
}

/** The `then` of an `if` whose condition has ended: up to the `else` of the same level. */
function thenBranch(code: string): string {
  let depth = 0;
  for (let at = 0; at < code.length; at++) {
    if ("({[".includes(code[at])) depth++;
    else if (")}]".includes(code[at])) depth--;
    else if (depth === 0 && code.startsWith(" else ", at)) return code.slice(0, at);
  }
  return code;
}

/** KILN-49: `kilnPlain` is not composed, so what it holds is left out. */
function composed(code: string): string {
  const opening = "kilnPlain(@androidx.compose.runtime.DontMemoize {";
  for (let at = code.indexOf(opening); at >= 0; at = code.indexOf(opening)) {
    const close = end(code, at + opening.length);
    code = `${code.slice(0, at)}plain${code.slice(close + 2)}`;
  }
  return code;
}

export function offences(source: string): string[] {
  // Literals of the program may say anything.
  const code = composed(source.replace(/"(?:[^"\\\n]|\\.)*"/g, '""'));
  const found: string[] = [];
  // An `if` or a `when` which is a value: something stands before it on its line.
  for (const match of code.matchAll(/(?<=\S[ \t]*)\b(?:if \(|when \{)/g)) {
    const from = match.index;
    if (/\belse $/.test(code.slice(0, from))) continue; // A link of a chain: the chain is read from its start.
    const expression = code.slice(from, end(code, from));
    const report = (what: string) => {
      if (!allowed.some(each => each.pattern.test(expression))) found.push(`${what}: ${expression.slice(0, 200)}`);
    };
    if (call.test(expression)) report("composable call");
    if (expression.startsWith("when")) continue;
    let condition = 3, depth = 0;
    for (; condition < expression.length; condition++) {
      if (expression[condition] === "(") depth++;
      else if (expression[condition] === ")" && --depth === 0) break;
    }
    const then = thenBranch(expression.slice(condition + 1));
    if (/\bif \(/.test(then) && then.includes("{")) report("lambda in a nested `if`");
  }
  return found;
}

test("the reader of conditions sees the forms which break", () => {
  const broken = [
    "x = (if (a) (if (b) Modifier else Modifier.drawBehind { d() }) else Modifier)",
    "x = (if (a) (if (b) red else kilnColor(Set, 0)) else red)",
    "x = (if (a) (if (b) red else LocalKilnTextStyle.current.color) else red)",
    "x = when { a -> kilnTheme(Set); else -> null }",
  ];
  for (const code of broken) assert.notDeepEqual(offences(code), [], code);
  assert.deepEqual(offences("x = kilnPlain(@androidx.compose.runtime.DontMemoize { (if (a) (if (b) f({ d() }) else g) else h) })"), []);
  assert.notDeepEqual(offences("x = kilnPlain(@androidx.compose.runtime.DontMemoize { f }) + (if (a) (if (b) m({ d() }) else g) else h)"), []);
  assert.deepEqual(offences("x = when { a && b -> Modifier.drawBehind { d() }; else -> Modifier }"), []);
  assert.deepEqual(offences("x = (if (a) Modifier.drawBehind { d() } else if (b) m else n)"), []);
  assert.deepEqual(offences("    if (a) {\n        kilnText(b)\n    }"), []);
});

test("no generated Kotlin of a fixture composes inside a condition", { timeout: 600_000 }, () => {
  const out = mkdtempSync(join(tmpdir(), "kiln-conditions-"));
  try {
    const run = (name: string, args: string[]) => {
      const result = spawnSync(process.execPath, args, { encoding: "utf8" });
      assert.equal(result.status, 0, `${name}\n${result.stdout}${result.stderr}`);
    };
    const generators = readdirSync(join(root, "conformance/scripts")).filter(name => /^generate-compiled-.*\.mjs$/.test(name));
    for (const name of generators) run(name, [join(root, "conformance/scripts", name), join(out, name)]);
    const configs = ["fixtures/basic/kiln.config.json", "fixtures/basic/scenario.kiln.config.json", "fixtures/basic/ui.kiln.config.json",
      "fixtures/contracts/kiln.config.json", "fixtures/effect-return/kiln.config.json", "fixtures/prop-lazy/kiln.config.json",
      "fixtures/paint-cover/kiln.config.json", "conformance/hooks-project/kiln.config.json",
      "bench/ui-proto/kiln-home/kiln.config.json", "bench/ui-proto/kiln-plasma/kiln.config.json", "bench/kiln-flex/kiln.config.json"];
    for (const [at, config] of configs.entries()) {
      run(config, [join(root, "cli/bin/kiln.mjs"), "build", "--config", join(root, config), "--target", "compose", "--out", join(out, `config-${at}`)]);
    }
    const sources = files(out).filter(file => file.endsWith(".kt"));
    assert.ok(sources.length > 200, `only ${sources.length} files`);
    const found = sources.flatMap(file => offences(readFileSync(file, "utf8")).map(each => `${relative(out, file)}: ${each}`));
    assert.equal(found.length, 0, `${found.length}\n${found.slice(0, 20).join("\n")}`);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
