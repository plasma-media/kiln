import assert from "node:assert/strict";
import test from "node:test";
import { position, rules, split, tokenize } from "../../style/syntax.ts";

test("CSS boundaries ignore comments, strings and balanced component values", () => {
  const source = '/* 👋 */ .a { font-family: "In;ter🐈"; width: calc(1px + 2%); }\r\n.b {}';
  const [first, second] = rules(tokenize(source));
  assert.deepEqual(position(source, first.range.start), { line: 1, column: 10 });
  assert.deepEqual(position(source, second.range.start), { line: 2, column: 1 });
  const [font, width] = split(first.body!, ";");
  assert.equal(font[2].text, "In;ter🐈");
  assert.deepEqual(width[2].children?.map(token => token.text), ["1", "+", "2"]);
});

test("CSS escapes decode in identifiers, including astral characters", () => {
  const source = String.raw`.\1f408 -card`;
  const [, name] = tokenize(source);
  assert.equal(name.text, "🐈-card");
  assert.equal(name.end, source.length);
});
