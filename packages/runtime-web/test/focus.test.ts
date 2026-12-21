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
