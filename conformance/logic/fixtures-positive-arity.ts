import type { PositiveFixture } from "./fixtures-positive.ts";

export const POSITIVE_FIXTURES_ARITY: PositiveFixture[] = [
  {
    id: "arity_200_startsWith",
    source: "export function run(): string {\n  const s = \"hello world\";\n  return String(s.startsWith(\"llo\"));\n}",
    expected: "false",
  },
  {
    id: "arity_201_endsWith",
    source: "export function run(): string {\n  const s = \"hello world\";\n  return String(s.endsWith(\"world\"));\n}",
    expected: "true",
  },
  {
    id: "arity_202_includes",
    source: "export function run(): string {\n  const s = \"hello world\";\n  return String(s.includes(\"lo\"));\n}",
    expected: "true",
  },
  {
    id: "arity_203_indexOf",
    source: "export function run(): string {\n  const s = \"hello world\";\n  return String(s.indexOf(\"l\"));\n}",
    expected: "2",
  },
  {
    id: "arity_204_lastIndexOf",
    source: "export function run(): string {\n  const s = \"hello world\";\n  return String(s.lastIndexOf(\"l\"));\n}",
    expected: "9",
  },
  {
    id: "arity_205_substring",
    source: "export function run(): string {\n  const s = \"hello world\";\n  return String(s.substring(1));\n}",
    expected: "ello world",
  },
  {
    id: "arity_206_split",
    source: "export function run(): string {\n  const s = \"a-b-c\";\n  return String(s.split(\"-\").join(\"|\"));\n}",
    expected: "a|b|c",
  },
  {
    id: "arity_207_padStart",
    source: "export function run(): string {\n  const s = \"42\";\n  return String(s.padStart(5));\n}",
    expected: "   42",
  },
  {
    id: "arity_208_padEnd",
    source: "export function run(): string {\n  const s = \"42\";\n  return String(s.padEnd(5));\n}",
    expected: "42   ",
  },
  {
    id: "arity_209_startsWith",
    source: "export function run(): string {\n  const s = \"hello world\";\n  return String(s.startsWith(\"llo\", 3));\n}",
    expected: "false",
  },
  {
    id: "arity_210_endsWith",
    source: "export function run(): string {\n  const s = \"hello world\";\n  return String(s.endsWith(\"world\", 11));\n}",
    expected: "true",
  },
  {
    id: "arity_211_includes",
    source: "export function run(): string {\n  const s = \"hello world\";\n  return String(s.includes(\"lo\", 3));\n}",
    expected: "true",
  },
  {
    id: "arity_212_indexOf",
    source: "export function run(): string {\n  const s = \"hello world\";\n  return String(s.indexOf(\"l\", 4));\n}",
    expected: "9",
  },
  {
    id: "arity_213_lastIndexOf",
    source: "export function run(): string {\n  const s = \"hello world\";\n  return String(s.lastIndexOf(\"l\", 9));\n}",
    expected: "9",
  },
  {
    id: "arity_214_substring",
    source: "export function run(): string {\n  const s = \"hello world\";\n  return String(s.substring(1, 5));\n}",
    expected: "ello",
  },
  {
    id: "arity_215_split",
    source: "export function run(): string {\n  const s = \"a-b-c\";\n  return String(s.split(\"-\", 2).join(\"|\"));\n}",
    expected: "a|b",
  },
  {
    id: "arity_216_padStart",
    source: "export function run(): string {\n  const s = \"42\";\n  return String(s.padStart(5, \"0\"));\n}",
    expected: "00042",
  },
  {
    id: "arity_217_padEnd",
    source: "export function run(): string {\n  const s = \"42\";\n  return String(s.padEnd(5, \"0\"));\n}",
    expected: "42000",
  },
  {
    id: "arity_218_slice",
    source: "export function run(): string {\n  const s = \"hello world\";\n  return String(s.slice());\n}",
    expected: "hello world",
  },
  {
    id: "arity_219_slice",
    source: "export function run(): string {\n  const s = \"hello world\";\n  return String(s.slice(2));\n}",
    expected: "llo world",
  },
  {
    id: "arity_220_slice",
    source: "export function run(): string {\n  const s = \"hello world\";\n  return String(s.slice(2, 7));\n}",
    expected: "llo w",
  },
  {
    id: "arity_221_slice",
    source: "export function run(): string {\n  const a = [10, 20, 30, 40];\n  return String(a.slice().join(\"|\"));\n}",
    expected: "10|20|30|40",
  },
  {
    id: "arity_222_concat",
    source: "export function run(): string {\n  const a = [1, 2];\n  return String(a.concat().join(\"|\"));\n}",
    expected: "1|2",
  },
  {
    id: "arity_223_slice",
    source: "export function run(): string {\n  const a = [10, 20, 30, 40];\n  return String(a.slice(1).join(\"|\"));\n}",
    expected: "20|30|40",
  },
  {
    id: "arity_224_concat",
    source: "export function run(): string {\n  const a = [1, 2];\n  return String(a.concat([3]).join(\"|\"));\n}",
    expected: "1|2|3",
  },
  {
    id: "arity_225_slice",
    source: "export function run(): string {\n  const a = [10, 20, 30, 40];\n  return String(a.slice(1, 3).join(\"|\"));\n}",
    expected: "20|30",
  },
  {
    id: "arity_226_concat",
    source: "export function run(): string {\n  const a = [1, 2];\n  return String(a.concat([3], [4, 5]).join(\"|\"));\n}",
    expected: "1|2|3|4|5",
  },
  {
    id: "arity_227_join",
    source: "export function run(): string {\n  const a = [1, 2, 3];\n  return String(a.join());\n}",
    expected: "1,2,3",
  },
  {
    id: "arity_228_join",
    source: "export function run(): string {\n  const a = [1, 2, 3];\n  return String(a.join(\"-\"));\n}",
    expected: "1-2-3",
  },
  {
    id: "arity_229_indexOf",
    source: "export function run(): string {\n  const a = [5, 6, 7];\n  return String(a.indexOf(6));\n}",
    expected: "1",
  },
  {
    id: "arity_230_lastIndexOf",
    source: "export function run(): string {\n  const a = [5, 6, 6, 7];\n  return String(a.lastIndexOf(6));\n}",
    expected: "2",
  },
  {
    id: "arity_231_includes",
    source: "export function run(): string {\n  const a = [5, 6, 7];\n  return String(a.includes(6));\n}",
    expected: "true",
  },
  {
    id: "arity_232_indexOf",
    source: "export function run(): string {\n  const a = [5, 6, 7];\n  return String(a.indexOf(6, 0));\n}",
    expected: "1",
  },
  {
    id: "arity_233_lastIndexOf",
    source: "export function run(): string {\n  const a = [5, 6, 6, 7];\n  return String(a.lastIndexOf(6, 1));\n}",
    expected: "1",
  },
  {
    id: "arity_234_includes",
    source: "export function run(): string {\n  const a = [5, 6, 7];\n  return String(a.includes(6, 0));\n}",
    expected: "true",
  },
  {
    id: "arity_235_reduce",
    source: "export function run(): string {\n  const a = [1, 2, 3];\n  return String(a.reduce((s, x) => s + x, 100));\n}",
    expected: "106",
  },
  {
    id: "arity_236_reduce",
    source: "export function run(): string {\n  const a = [1, 2, 3];\n  return String(a.reduce((s, x, i) => s + x + i, 100));\n}",
    expected: "109",
  },
  // KILN-19a/4: maxArgs=Infinity → фикстура с тремя аргументами.
  {
    id: "arity_237_push_three",
    source: "export function run(): string {\n  const a = [1, 2];\n  const n = a.push(3, 4, 5);\n  return String(n);\n}",
    expected: "5",
  },
  {
    id: "arity_238_concat_three",
    source: "export function run(): string {\n  const a = [1, 2];\n  return String(a.concat([3], [4], [5]).join(\"|\"));\n}",
    expected: "1|2|3|4|5",
  },
];
