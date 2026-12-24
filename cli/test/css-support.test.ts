import assert from "node:assert/strict";
import test from "node:test";
import { compose } from "@plasma-media/kiln-target-compose";
import { dom } from "@plasma-media/kiln-target-web";

// KILN-18 поправка 2: cssSupport читает каталог, а не возвращает «implemented» всегда.
test("cssSupport: несуществующее свойство — unsupported у обеих целей", () => {
  const bad = "definitely-not-a-css-property";
  assert.deepEqual(compose.cssSupport(bad), { unsupported: `property ${bad} is not implemented by the compose target` });
  assert.deepEqual(dom.cssSupport(bad), { unsupported: `property ${bad} is not in the CSS catalog` });
});

test("cssSupport: свойство из каталога — implemented у обеих целей", () => {
  assert.equal(compose.cssSupport("animation"), "implemented");
  assert.equal(dom.cssSupport("animation"), "implemented");
});