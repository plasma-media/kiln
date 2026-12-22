import assert from "node:assert/strict";
import test from "node:test";
import { serialize } from "../../ir/index.ts";

test("serializes rotated key insertion order to identical bytes and preserves JSX order", () => {
  const first = { version: 1, roots: [{ name: "Box", span: { end: 5, start: 0 } }, { name: "Button" }] };
  const second = { roots: [{ span: { start: 0, end: 5 }, name: "Box" }, { name: "Button" }], version: 1 };
  const bytes = Buffer.from(serialize(first));
  assert.deepEqual(bytes, Buffer.from(serialize(second)));
  assert.deepEqual(JSON.parse(bytes.toString()).roots.map((node: { name: string }) => node.name), ["Box", "Button"]);
});
