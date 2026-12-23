import assert from "node:assert/strict";
import test from "node:test";
import { JS_HINTS } from "@plasma-media/kiln-core/logic";

// KILN-19a пункт 5: подсказки в сообщениях об ошибках — на английском, как остальные сообщения.
// Никаких кириллических строк в JS_HINTS.
test("KILN-19a/5: JS_HINTS не содержит кириллицы", () => {
  const cyrillic = /[А-Яа-яЁё]/;
  for (const [key, hint] of Object.entries(JS_HINTS)) {
    assert.ok(!cyrillic.test(hint), `JS_HINTS[${key}] содержит кириллицу: ${JSON.stringify(hint)}`);
  }
});

test("KILN-19a/5: подсказки toSpliced и queueMicrotask на английском", () => {
  assert.equal(JS_HINTS.toSpliced, "copy the array and use splice");
  assert.equal(JS_HINTS.queueMicrotask, "use await or setTimeout");
});