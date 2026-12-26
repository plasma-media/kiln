// KILN-41/4: every optional string and boolean attribute on every tag accepts undefined and null
// without emitting a Kotlin String? -> String mismatch.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const repo = resolve(import.meta.dirname, "../..");

function compile(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-41-attrs-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", lib: ["ES2023", "DOM"], module: "ESNext", moduleResolution: "bundler",
      jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(root, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, "src", name), text);
  const out = join(root, "out");
  const compose = build({ config: join(root, "kiln.config.json"), target: "compose", out: join(out, "compose") });
  const dom = build({ config: join(root, "kiln.config.json"), target: "dom", out: join(out, "dom") });
  const kt = () => readdirSync(join(out, "compose"), { recursive: true }).map(String)
    .filter(f => f.endsWith(".kt")).map(f => readFileSync(join(out, "compose", f), "utf8")).join("\n");
  return {
    composeErrors: compose.diagnostics.filter(d => d.level === "error"),
    domErrors: dom.diagnostics.filter(d => d.level === "error"),
    kt,
  };
}

test("KILN-41/4: nullable/optional string and boolean attributes on every tag guard testTag and contentDescription", context => {
  const { composeErrors, domErrors, kt } = compile(context, {
    "All.module.css": `.col { display: flex; flex-direction: column; }\n.icon { width: 24px; height: 24px; }\n`,
    "All.tsx": `
import { FocusGroup, VirtualList } from "@plasma-media/kiln";
import styles from "./All.module.css";

interface Props {
  idOpt?: string;
  idNull: string | null;
  labelOpt?: string;
  labelNull: string | null;
  altOpt?: string;
  altNull: string | null;
  phOpt?: string;
  phNull: string | null;
  disOpt?: boolean;
  disNull: boolean | null;
  value: string;
  src: string;
}

export function All(props: Props) {
  return (
    <div class={styles.col} id={props.idOpt} aria-label={props.labelOpt}>
      <section id={props.idNull} aria-label={props.labelNull} />
      <nav id={undefined} aria-label={null} />
      <header id={props.idOpt} aria-label={props.labelNull} />
      <main id={props.idNull} aria-label={props.labelOpt} />
      <span id={props.idOpt} aria-label={props.labelOpt}>{props.value}</span>
      <p id={props.idNull} aria-label={props.labelNull}>{props.value}</p>
      <h1 id={props.idOpt} aria-label={props.labelOpt}>{props.value}</h1>
      <h2 id={props.idNull} aria-label={props.labelNull}>{props.value}</h2>
      <h3 id={props.idOpt} aria-label={props.labelOpt}>{props.value}</h3>
      <h4 id={props.idNull} aria-label={props.labelNull}>{props.value}</h4>
      <h5 id={props.idOpt} aria-label={props.labelOpt}>{props.value}</h5>
      <h6 id={props.idNull} aria-label={props.labelNull}>{props.value}</h6>
      <img id={props.idOpt} aria-label={props.labelOpt} src={props.src} alt={props.altOpt} />
      <img id={props.idNull} aria-label={props.labelNull} src={props.src} alt={props.altNull} />
      <svg class={styles.icon} id={props.idOpt} role="img" aria-label={props.labelOpt} viewBox="0 0 24 24"><path d="M0 0L24 24" /></svg>
      <button id={props.idOpt} aria-label={props.labelOpt} disabled={props.disOpt}>{props.value}</button>
      <button id={props.idNull} aria-label={props.labelNull} disabled={props.disNull}>{props.value}</button>
      <input id={props.idOpt} aria-label={props.labelOpt} value={props.value} placeholder={props.phOpt} disabled={props.disOpt} />
      <input id={props.idNull} aria-label={props.labelNull} value={props.value} placeholder={props.phNull} disabled={props.disNull} />
      <dialog id={props.idOpt} aria-label={props.labelOpt}>{props.value}</dialog>
      <FocusGroup id={props.idOpt} aria-label={props.labelOpt}><p>{props.value}</p></FocusGroup>
      <VirtualList id={props.idOpt} items={[1]} keyed={x => x}>{item => <p>{String(item())}</p>}</VirtualList>
    </div>
  );
}
export function Home() {
  return <All idNull={null} labelNull={null} altNull={null} phNull={null} disNull={null} value="" src="" />;
}
`,
  });
  assert.deepEqual(composeErrors, []);
  assert.deepEqual(domErrors, []);
  const code = kt();
  // Every .testTag(__kiln_e_N) and contentDescription = __kiln_e_N in All.tsx (all nullable!) must be null-guarded.
  assert.doesNotMatch(code, /(?<!it)\.testTag\(__kiln_e_\d+\)/, `unguarded .testTag in:\n${code}`);
  assert.doesNotMatch(code, /(?<!it)\.semantics \{ contentDescription = __kiln_e_\d+ \}/, `unguarded contentDescription in:\n${code}`);
});
