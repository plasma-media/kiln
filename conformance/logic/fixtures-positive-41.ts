// KILN-41: logical fixtures verifying TS, web JS, and Kotlin produce identical results.
import type { Positive34Fixture } from "./fixtures-positive-34.ts";

export const POSITIVE_FIXTURES_41: Positive34Fixture[] = [
  {
    id: "41_void_last_exprs",
    source: `
function num(): number { return 7; }
function runCb(fn: () => void): void { fn(); }
export function run(): string {
  const log: string[] = [];
  const callOpt = (cb?: () => void): void => {
    runCb(() => { log.push("a"); cb?.(); });
    runCb(() => cb?.());
  };
  let x = 0;
  const sideBool = (): boolean => { log.push("and"); return true; };
  callOpt(() => { log.push("opt"); });
  callOpt(undefined);
  runCb(() => { num(); });
  runCb(() => { true && sideBool(); });
  runCb(() => { true ? num() : 0; });
  runCb(() => { const s: string | undefined = undefined; s ?? String(num()); });
  runCb(() => { x = 3; });
  const retOpt = (cb?: () => void): void => { return cb?.(); };
  function fnRetOpt(cb?: () => void): void { return cb?.(); }
  retOpt(() => { log.push("ro"); });
  fnRetOpt(() => { log.push("fro"); });
  return log.join(",") + ":" + String(x);
}`,
    expected: "a,opt,opt,a,and,ro,fro:3",
  },
  {
    id: "41_void_async_await",
    source: `
async function fetchNum(): Promise<number> { return 9; }
export async function run(): Promise<string> {
  let seen = 0;
  const step = async (): Promise<void> => { seen += 1; await fetchNum(); };
  const retAwait = async (): Promise<void> => { seen += 1; return await (async () => { await fetchNum(); })(); };
  await step();
  await retAwait();
  return String(seen);
}`,
    expected: "2",
  },
];
