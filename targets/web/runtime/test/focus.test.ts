import assert from "node:assert/strict";
import test from "node:test";
import { FocusController } from "../src/focus.ts";

test("placed() rejects a request whose revision does not match pending", () => {
  const groups = {
    row: {
      route: "home",
      scope: "page",
      kind: "shelf" as const,
      targets: ["home/row/a/card", "home/row/b/card"],
      edges: {},
    },
  };
  const targets = [
    { id: "home/row/a/card", zone: "row", rect: [0, 0, 100, 100] as const },
    { id: "home/row/b/card", zone: "row", rect: [120, 0, 100, 100] as const },
  ];
  let requested: string | null = null;
  const controller = new FocusController(groups, targets, "home", {
    request(id) {
      requested = id;
      controller.confirm(id);
    },
    clear() {
      requested = null;
      controller.confirm(null);
    },
  });
  controller.mount("home/row/a/card");
  controller.request("home/row/a/card");
  assert.equal(controller.focus, "home/row/a/card");

  controller.revision = 2;
  controller.arrow("right");
  assert.deepEqual(controller.pending, {
    target: "home/row/b/card",
    epoch: 1,
    revision: 2,
    generation: 1,
  });

  controller.mount("home/row/b/card");
  // Same target, epoch, and generation, but stale revision must be rejected.
  assert.equal(controller.placed({ target: "home/row/b/card", epoch: 1, revision: 1, generation: 1 }), false);
  assert.equal(controller.focus, "home/row/a/card");
  assert.equal(requested, "home/row/a/card");

  // Matching revision confirms focus.
  assert.equal(controller.placed({ target: "home/row/b/card", epoch: 1, revision: 2, generation: 1 }), true);
  assert.equal(controller.focus, "home/row/b/card");
  assert.equal(controller.pending, null);
});

test("group.edges pointing to a missing zone returns null without throwing", () => {
  const groups = {
    row: {
      route: "home",
      scope: "page",
      kind: "shelf" as const,
      targets: ["home/row/a/card"],
      edges: { right: "nonexistent-zone" },
    },
  };
  const targets = [{ id: "home/row/a/card", zone: "row", rect: [0, 0, 100, 100] as const }];
  const controller = new FocusController(groups, targets, "home", {
    request(id) { controller.confirm(id); },
    clear() { controller.confirm(null); },
  });
  controller.mount("home/row/a/card");
  controller.request("home/row/a/card");
  assert.doesNotThrow(() => controller.arrow("right"));
  assert.equal(controller.focus, "home/row/a/card");
});

test("registerGroup adds dynamic rail and shelf zones with column memory", () => {
  const controller = new FocusController({}, [], "home", {
    request(id) { controller.confirm(id); },
    clear() { controller.confirm(null); },
  });
  controller.registerGroup("rail", {
    route: "home", scope: "page", kind: "rail",
    targets: ["rail-0", "rail-1"], edges: { right: "row-r0" },
  });
  controller.registerGroup("row-r0", {
    route: "home", scope: "page", kind: "shelf",
    targets: ["r0i0", "r0i1", "r0i2"], edges: { left: "rail", down: "row-r1" },
  });
  controller.registerGroup("row-r1", {
    route: "home", scope: "page", kind: "shelf",
    targets: ["r1i0", "r1i1"], edges: { left: "rail", up: "row-r0" },
  });
  for (const id of ["rail-0", "rail-1", "r0i0", "r0i1", "r0i2", "r1i0", "r1i1"]) controller.mount(id);
  controller.request("r0i0");
  assert.equal(controller.focus, "r0i0");
  controller.arrow("right");
  assert.equal(controller.focus, "r0i1");
  controller.arrow("down");
  assert.equal(controller.focus, "r1i0");
  controller.arrow("up");
  assert.equal(controller.focus, "r0i1");
  controller.arrow("left");
  assert.equal(controller.focus, "r0i0");
  controller.arrow("left");
  assert.equal(controller.focus, "rail-0");
  controller.arrow("right");
  assert.equal(controller.focus, "r0i0");
  controller.unregisterGroup("row-r1");
  controller.arrow("down");
  assert.equal(controller.focus, "r0i0");
});

test("KILN-33/4: a target dropped by the screen before its group changes hands the focus to its neighbour", () => {
  const row = { route: "home", scope: "page", kind: "shelf" as const, targets: ["x1", "x2", "x3"], edges: {} };
  const controller = new FocusController({}, [], "home", {
    request: id => controller.confirm(id),
    clear: () => controller.confirm(null),
  });
  controller.scope = "page";
  controller.registerGroup("row", row);
  for (const id of row.targets) controller.mount(id);
  controller.request("x2");

  // The element goes first, the list of the group after it.
  controller.confirm(null);
  controller.registerGroup("row", { ...row, targets: ["x1", "x3"] });
  assert.equal(controller.focus, "x3");

  // The same when the element was turned off.
  controller.confirm(null);
  controller.updateTarget("x3", { disabled: true });
  assert.equal(controller.focus, "x1");
});
