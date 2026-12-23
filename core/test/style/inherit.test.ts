import assert from "node:assert/strict";
import test from "node:test";
import { catalog, inheritedProperties } from "../../style/index.ts";

// KILN-25: one table of inherited properties, the catalog flags agree with it.
test("inherited properties are those the catalog marks", () => {
  const marked = Object.keys(catalog).filter(name => catalog[name]!.inherits && !catalog[name]!.expandsTo);
  assert.deepEqual(marked.sort(), [...inheritedProperties].sort());
});
