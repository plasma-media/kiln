import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test from "node:test";
import { analyze, constantProps } from "../../parse/index.ts";

const basic = resolve(import.meta.dirname, "../../../fixtures/basic");
const source = `import { createSignal, createMemo, merge } from "@plasma-media/kiln";

interface CardProps {
  literal: string; converted: string; number: number; flag?: boolean; absent?: string; differs: string;
  omittedOnce?: boolean; signal: number; memo: string; own: string; spread: string; handler?: () => void;
  unused?: () => void;
}
function Card(props: CardProps) { return <span>{props.literal}</span>; }

function Holder(props: { passed: string }) {
  const [count] = createSignal(1);
  const memo = createMemo(() => "m");
  const rest = merge({ passed: "s" }, props);
  return <>
    <Card literal="a" converted={String("b")} number={-1} flag={false} differs="x" omittedOnce={false}
      signal={count()} memo={memo()} own={props.passed} spread={rest.passed} handler={() => {}} />
    <Card literal={"a"} converted="b" number={Number("-1")} flag={!true} differs="y"
      signal={count()} memo="m" own={props.passed} spread="s" />
  </>;
}

export function Shown(props: { fixed: string }) { return <span>{props.fixed}</span>; }
export function Home() { return <><Holder passed="p" /><Shown fixed="f" /></>; }
`;

test("a prop is constant where every call of an internal component writes the same value or none", () => {
  const copy = mkdtempSync(resolve(tmpdir(), "kiln-constant-"));
  try {
    cpSync(basic, copy, { recursive: true });
    writeFileSync(resolve(copy, "src/screens/Home.tsx"), source);
    const result = analyze(resolve(copy, "kiln.config.json"), [new URL("../../../cli/types.d.ts", import.meta.url)]);
    assert.deepEqual(result.diagnostics.filter(item => item.level === "error"), []);
    const found = Object.fromEntries([...constantProps(result.ui ?? [])]
      .map(([component, names]) => [component.name, [...names].sort()]));
    // `Shown` is exported: whatever it is given here, its public entry takes anything.
    assert.equal(found.Shown, undefined);
    assert.deepEqual(found.Card, ["absent", "converted", "flag", "literal", "memo", "number", "unused"]);
    assert.deepEqual(found.Holder, ["passed"]);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});
