// KILN-94: a frame which does not come out is taken back and the element written anew. That must cost one
// try for each element, however deep they nest, and leave nothing of the try in the output.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { framing } from "@plasma-media/kiln-target-compose";
import { build } from "../src/index.ts";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const levels = 24;

/** A screen of nested containers which read a signal; `inside` is what each of them holds before the next. */
function project(context: TestContext, inside: (level: number) => string, css: (level: number) => string) {
  const root = mkdtempSync(join(tmpdir(), "kiln-framing-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  mkdirSync(join(root, "node_modules/@plasma-media"), { recursive: true });
  symlinkSync(join(repo, "cli"), join(root, "node_modules/@plasma-media/kiln"), "dir");
  const each = Array.from({ length: levels }, (_, level) => level);
  const open = each.map(level => `<div class={[s.level, s.l${level}, { [s.on]: on() }]}>${inside(level)}`).join("\n");
  const files = {
    "kiln.config.json": JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }),
    "tsconfig.json": readFileSync(join(repo, "conformance/hooks-project/tsconfig.json"), "utf8"),
    "src/screens/Nested.tsx": `import { createSignal } from "@plasma-media/kiln";
import s from "./Nested.module.css";

export function Nested() {
  const [on, setOn] = createSignal(false);
  return <div>
${open}
<span>{String(on())}</span>
${"</div>".repeat(levels)}
  </div>;
}
`,
    "src/screens/Nested.module.css": `.level { display: flex; flex-direction: column; flex-wrap: wrap; }
.on { padding-left: 4px; }
.faded { mask-image: linear-gradient(black, transparent); }
${each.map(level => `.l${level} { row-gap: 1px; }`).join("\n")}
${each.map(css).join("\n")}
`,
  };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return (disabled: boolean) => {
    const out = join(root, disabled ? "plain" : "out");
    framing.attempts = 0;
    framing.disabled = disabled;
    try {
      const { diagnostics, manifest } = build({ config: join(root, "kiln.config.json"), target: "compose", out });
      assert.deepEqual(diagnostics.filter(found => found.level === "error"), []);
      assert.ok(manifest);
      const written = Object.fromEntries((readdirSync(out, { recursive: true }) as string[]).sort()
        .filter(file => /\.(kt|map\.json)$/.test(file) && statSync(join(out, file)).isFile())
        .map(file => [file, readFileSync(join(out, file), "utf8")]));
      return { attempts: framing.attempts, written, warnings: diagnostics.map(found => `${found.code}:${found.line}`) };
    } finally {
      framing.disabled = false;
    }
  };
}

function check(run: ReturnType<typeof project>) {
  const tried = run(false), plain = run(true);
  assert.equal(tried.attempts, levels);
  assert.doesNotMatch(Object.values(tried.written).join(""), /KilnColumnFrame|KilnFlexFrame|__KILN_FRAME__/);
  // The names of locals and functions, the constants of the file and the source maps.
  assert.deepEqual(tried.written, plain.written);
  assert.deepEqual(tried.warnings, plain.warnings);
  assert.equal(new Set(tried.warnings).size, tried.warnings.length);
  assert.ok(tried.warnings.some(warning => warning.startsWith("KCSS0011")));
}

// An early `return` gives the function a numbered label.
const button = `<button class={s.faded} onClick={() => { if (on()) return; setOn(true); }} />`;

test("an absolute child refuses the frame before the content is printed", context => {
  check(project(context, () => `<span class={s.above}>{String("x")}</span>${button}`,
    level => level ? "" : ".above { position: absolute; top: 0; }"));
});

test("a content which names a value of its container is tried once for each element", context => {
  // Which shows only once the content is written: without memory every level would print the next twice.
  check(project(context, level => `<span class={s.m${level}}>{String("x")}</span>${button}`,
    level => `.l${level}:focus-within .m${level} { color: #448822; }`));
});
