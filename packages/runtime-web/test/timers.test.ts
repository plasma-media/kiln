import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createKilnTimers, kilnTimerMs } from "../src/logic.ts";

describe("kilnTimerMs normalization", () => {
  it("normalizes delays: non-finite, negative and over-cap to 0; truncates fractions", () => {
    assert.equal(kilnTimerMs(NaN), 0);
    assert.equal(kilnTimerMs(Infinity), 0);
    assert.equal(kilnTimerMs(-Infinity), 0);
    assert.equal(kilnTimerMs(-5), 0);
    assert.equal(kilnTimerMs(2147483648), 0);
    assert.equal(kilnTimerMs(5.7), 5);
    assert.equal(kilnTimerMs(2147483647), 2147483647);
    assert.equal(kilnTimerMs(0), 0);
    assert.equal(kilnTimerMs(700), 700);
  });
});

describe("createKilnTimers", () => {
  it("returns unique increasing ids", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
    const timers = createKilnTimers();
    const first = timers.setTimeout(() => {});
    const second = timers.setInterval(() => {});
    const third = timers.setTimeout(() => {});
    assert.ok(second > first && third > second, "id должны быть уникальны и возрастать");
    t.mock.timers.reset();
  });

  it("fired timeouts leave the registry empty", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const timers = createKilnTimers();
    for (let i = 0; i < 1000; i++) timers.setTimeout(() => {}, 1);
    assert.equal(timers.pendingCount(), 1000);
    t.mock.timers.tick(1000);
    assert.equal(timers.pendingCount(), 0, "сработавшие таймеры должны удаляться из реестра");
    t.mock.timers.reset();
  });

  it("ids are unique process-wide; clearing a foreign id touches nothing", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const a = createKilnTimers();
    const b = createKilnTimers();
    let aFired = false;
    let bFired = false;
    const idA = a.setTimeout(() => { aFired = true; }, 10);
    const idB = b.setTimeout(() => { bFired = true; }, 10);
    assert.notEqual(idA, idB, "id должны быть уникальны между экземплярами");
    b.clear(idA);
    t.mock.timers.tick(100);
    assert.equal(aFired, true, "таймер a не должен сниматься чужим clear");
    assert.equal(bFired, true, "чужой clear не должен снимать таймер b");
    t.mock.timers.reset();
  });

  it("fires setTimeout at the delay boundary, never synchronously", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const timers = createKilnTimers();
    let fired = false;
    timers.setTimeout(() => { fired = true; }, 700);
    assert.equal(fired, false, "callback must not run synchronously");
    t.mock.timers.tick(699);
    assert.equal(fired, false);
    t.mock.timers.tick(1);
    assert.equal(fired, true);
    t.mock.timers.reset();
  });

  it("normalizes missing, NaN and negative ms to 0 (fires immediately on tick)", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const timers = createKilnTimers();
    const fired: string[] = [];
    timers.setTimeout(() => fired.push("missing"));
    timers.setTimeout(() => fired.push("nan"), NaN);
    timers.setTimeout(() => fired.push("negative"), -10);
    assert.deepEqual(fired, [], "none fire before tick");
    t.mock.timers.tick(0);
    assert.deepEqual(fired, ["missing", "nan", "negative"]);
    t.mock.timers.reset();
  });

  it("truncates fractional ms", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const timers = createKilnTimers();
    let fired = false;
    timers.setTimeout(() => { fired = true; }, 5.7);
    t.mock.timers.tick(4);
    assert.equal(fired, false, "5.7 truncates to 5, not fired at 4");
    t.mock.timers.tick(1);
    assert.equal(fired, true);
    t.mock.timers.reset();
  });

  it("clear tolerates null, unknown and repeated ids without throwing", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const timers = createKilnTimers();
    timers.clear(null);
    timers.clear(undefined);
    timers.clear(999);
    const id = timers.setTimeout(() => {}, 10);
    timers.clear(id);
    timers.clear(id);
    t.mock.timers.tick(100);
    t.mock.timers.reset();
  });

  it("clear cancels an interval (clearTimeout/clearInterval both map to clear)", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
    const timers = createKilnTimers();
    let count = 0;
    const id = timers.setInterval(() => { count++; }, 50);
    timers.clear(id);
    t.mock.timers.tick(200);
    assert.equal(count, 0);
    t.mock.timers.reset();
  });

  it("interval repeats until cleared", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
    const timers = createKilnTimers();
    let count = 0;
    const id = timers.setInterval(() => { count++; }, 50);
    t.mock.timers.tick(50);
    assert.equal(count, 1);
    t.mock.timers.tick(50);
    assert.equal(count, 2);
    timers.clear(id);
    t.mock.timers.tick(150);
    assert.equal(count, 2, "cleared interval must not fire again");
    t.mock.timers.reset();
  });

  it("clearing from inside its own callback stops the interval", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
    const timers = createKilnTimers();
    let count = 0;
    let id = 0;
    id = timers.setInterval(() => {
      count++;
      if (count >= 1) timers.clear(id);
    }, 50);
    t.mock.timers.tick(50);
    assert.equal(count, 1);
    t.mock.timers.tick(150);
    assert.equal(count, 1, "self-clear must stop further ticks");
    t.mock.timers.reset();
  });

  it("clearAll cancels every pending timer", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
    const timers = createKilnTimers();
    let timeoutFired = false;
    let intervalCount = 0;
    timers.setTimeout(() => { timeoutFired = true; }, 10);
    timers.setInterval(() => { intervalCount++; }, 10);
    timers.clearAll();
    t.mock.timers.tick(100);
    assert.equal(timeoutFired, false);
    assert.equal(intervalCount, 0);
    t.mock.timers.reset();
  });
});