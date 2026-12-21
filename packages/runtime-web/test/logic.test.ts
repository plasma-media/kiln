import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  int,
  intAdd,
  intSub,
  intMul,
  intDiv,
  intMod,
  intNeg,
  intToNumber,
  now,
  monotonicNow,
  setClock,
  resetClock,
  delay,
  withAbort,
  withScopeAbort,
  isKilnAbortError,
} from "../src/logic.ts";

describe("runtime-web logic helpers", () => {
  it("checks Int32 range and overflow", () => {
    assert.equal(intToNumber(intAdd(int(10), int(20))), 30);
    assert.equal(intToNumber(intSub(int(5), int(12))), -7);
    assert.equal(intToNumber(intMul(int(6), int(7))), 42);
    assert.equal(intToNumber(intDiv(int(-7), int(2))), -3);
    assert.equal(intToNumber(intMod(int(-7), int(2))), -1);
    assert.equal(intToNumber(intNeg(int(5))), -5);

    assert.throws(() => int(1.5), /IntOverflow/);
    assert.throws(() => int(2147483648), /IntOverflow/);
    assert.throws(() => intAdd(int(2147483647), int(1)), /IntOverflow/);
    assert.throws(() => intNeg(int(-2147483648)), /IntOverflow/);
    assert.throws(() => intDiv(int(1), int(0)), /IntDivideByZero/);
  });

  it("supports injectable clock", () => {
    setClock({ now: () => 1700000000000, monotonicNow: () => 123.5 });
    try {
      assert.equal(now(), 1700000000000);
      assert.equal(monotonicNow(), 123.5);
    } finally {
      resetClock();
    }
    assert.ok(now() > 0);
  });

  it("cancels delay and withAbort on AbortSignal", async () => {
    const ac = new AbortController();
    setTimeout(() => ac.abort("stop"), 10);
    let caught: unknown;
    try {
      await delay(5000, ac.signal);
    } catch (e) {
      caught = e;
    }
    assert.ok(isKilnAbortError(caught));

    const ac2 = new AbortController();
    ac2.abort();
    await assert.rejects(() => withAbort(ac2.signal, async () => 42), err => isKilnAbortError(err));

    let observedSignal: AbortSignal | undefined;
    const val = await withScopeAbort(async sig => {
      observedSignal = sig;
      assert.equal(sig.aborted, false);
      return 99;
    });
    assert.equal(val, 99);
    assert.equal(observedSignal?.aborted, true);
  });
});
