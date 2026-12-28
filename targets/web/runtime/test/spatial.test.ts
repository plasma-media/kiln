import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { FocusController, type Direction, type FocusGroup, type FocusTarget, type Rect } from "../src/focus.ts";

type Placed = [string, Rect][];
interface Scenario {
  id: string; zone: Placed; other?: Placed; edges?: Partial<Record<Direction, boolean>>; rtl?: boolean;
  disabled?: string[]; hidden?: string[]; leaving?: string[]; moves: [string, Direction, string][];
}

const contract = JSON.parse(readFileSync(new URL("../../../../spec/focus/spatial-geometry-scenarios.json", import.meta.url), "utf8")) as
  { version: number; scenarios: Scenario[] };

// The same moves run in SpatialGeometryTest of the Compose runtime.
test("spatial groups choose the shared targets", () => {
  assert.equal(contract.version, 1);
  const failures: string[] = [];
  for (const scenario of contract.scenarios) {
    const zones: [string, Placed][] = [["zone", scenario.zone], ["other", scenario.other ?? []]];
    const groups: Record<string, FocusGroup> = {};
    for (const [zone, placed] of zones) {
      groups[zone] = {
        route: "r", scope: "page", kind: "spatial", targets: placed.map(([id]) => id), rtl: scenario.rtl,
        edges: zone === "zone" ? Object.fromEntries(Object.keys(scenario.edges ?? {}).map(edge => [edge, "other"])) : {},
      };
    }
    const targets: FocusTarget[] = zones.flatMap(([zone, placed]) => placed.map(([id, rect]) => ({
      id, zone, rect, disabled: scenario.disabled?.includes(id), hidden: scenario.hidden?.includes(id),
      leaving: scenario.leaving?.includes(id),
    })));
    for (const [from, direction, to] of scenario.moves) {
      const controller: FocusController = new FocusController(groups, targets, "r",
        { request: id => controller.confirm(id), clear: () => controller.confirm(null) });
      for (const target of targets) controller.mount(target.id);
      controller.request(from);
      assert.equal(controller.focus, from, `${scenario.id}: no start at ${from}`);
      controller.arrow(direction);
      if (controller.focus !== to) failures.push(`${scenario.id}: ${from} ${direction} gave ${controller.focus}, not ${to}`);
    }
  }
  assert.deepEqual(failures, []);
});
