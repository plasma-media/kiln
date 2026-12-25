// KILN-41/9: calling or reading another prop on a component that accepts `children?: Children`
// must never inspect the `children` field type or trigger KLOG0012 on either target.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build } from "../src/index.ts";

const repo = resolve(import.meta.dirname, "../..");

function compile(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "kiln-41-children-"));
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
  return {
    composeErrors: compose.diagnostics.filter(d => d.level === "error"),
    domErrors: dom.diagnostics.filter(d => d.level === "error"),
  };
}

test("KILN-41/9: calling props.onClose() / props.onOpt?.() / projected.onClose() with children?: Children", context => {
  const { composeErrors, domErrors } = compile(context, {
    "Modal.tsx": `
import { useBackHandler, createEffect, omit, merge, type Children } from "@plasma-media/kiln";

export function Modal(props: {
  open: boolean;
  onClose: () => void;
  onOpt?: (n: number) => void;
  label?: string;
  children?: Children;
}) {
  const rest = omit(props, "open");
  const merged = merge({ label: "" }, props);
  useBackHandler(() => {
    if (props.open) {
      props.onClose();
      return true;
    }
    return false;
  }, 10);
  createEffect(() => props.open, (isOpen) => {
    if (isOpen) props.onOpt?.(1);
  });
  return (
    <div>
      <button onClick={() => { rest.onClose(); merged.onOpt?.(2); }}>{merged.label}</button>
      {props.children}
    </div>
  );
}

export function Home() {
  return <Modal open={true} onClose={() => {}}><span>{""}</span></Modal>;
}
`,
  });
  assert.deepEqual(composeErrors, []);
  assert.deepEqual(domErrors, []);
});
