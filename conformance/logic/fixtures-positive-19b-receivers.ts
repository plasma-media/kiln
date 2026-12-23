// KILN-19b, приёмка: приёмник и каждый аргумент вычисляются ровно один раз слева направо.
// Строится из каталога: новый метод без шаблона здесь роняет набор.
// Ожидаемое значение считает настоящий JS (тот же текст без типов).
import { stripTypeScriptTypes } from "node:module";
import { JS_CATALOG, type JsBuiltinSpec } from "@plasma-media/kiln-core/logic";

/** Аргументы — вызовы с номером: `n(1, …)` число, `s(2, …)` строка, `f(3, …)` любое значение своего типа. */
interface Call {
  /** Текст вызова после приёмника, начиная с точки. */
  call: string;
  /** Метод ничего не возвращает: значение в переменную не кладётся. */
  noValue?: boolean;
}

const calls = (...list: string[]): Call[] => list.map(call => ({ call }));
const statements = (...list: string[]): Call[] => list.map(call => ({ call, noValue: true }));
const predicate = `.METHOD(test(1))`;
const pred = (method: string): Call[] => calls(predicate.replace("METHOD", method));

const SHAPES: Record<string, Call[]> = {
  "Number.toFixed": calls(".toFixed()", ".toFixed(n(1, 1))"),
  "Number.toString": calls(".toString()"),
  "Array.push": calls(".push()", ".push(n(1, 9))", ".push(n(1, 8), n(2, 9))", ".push(...list(1), n(2, 9))", ".push(...list(1))"),
  "Array.splice": calls(".splice(n(1, 1))", ".splice(n(1, 0), n(2, 1), n(3, 7), n(4, 8))"),
  "Array.shift": calls(".shift()"),
  "Array.unshift": calls(".unshift(n(1, 7), n(2, 8))"),
  "Array.reverse": calls(".reverse()", ".reverse().push(n(1, 3))"),
  "Array.flat": calls(".flat()", ".flat(1)"),
  "Array.fill": calls(".fill(n(1, 7))", ".fill(n(1, 7), n(2, 0), n(3, 2))"),
  "Array.pop": calls(".pop()"),
  "Array.slice": calls(".slice(n(1, 0), n(2, 2))"),
  "Array.concat": calls(".concat(list(1), list(2))"),
  "Array.join": calls(".join(s(1, \"-\"))"),
  "Array.indexOf": calls(".indexOf(n(1, 2), n(2, 0))"),
  "Array.lastIndexOf": calls(".lastIndexOf(n(1, 2), n(2, 2))"),
  "Array.includes": calls(".includes(n(1, 2), n(2, 0))"),
  "Array.map": calls(".map(keep(1))", ".map(pair(1))"),
  "Array.filter": pred("filter"),
  "Array.reduce": calls(".reduce(add(1), n(2, 100))", ".reduce((acc, x) => acc + x, n(1, 100))"),
  "Array.find": pred("find"),
  "Array.findLast": pred("findLast"),
  "Array.findIndex": pred("findIndex"),
  "Array.findLastIndex": pred("findLastIndex"),
  "Array.some": pred("some"),
  "Array.every": pred("every"),
  "Array.at": calls(".at(n(1, -1))"),
  "Array.sort": calls(".sort(order(1))"),
  "Array.toSorted": calls(".toSorted(order(1))"),
  "Array.toReversed": calls(".toReversed()"),
  "Array.forEach": statements(".forEach(use(1))"),
  "Array.flatMap": calls(".flatMap(twice(1))"),
  "Map.get": calls(".get(s(1, \"a\"))"),
  "Map.set": calls(".set(s(1, \"b\"), n(2, 2))"),
  "Map.has": calls(".has(s(1, \"a\"))"),
  "Map.delete": calls(".delete(s(1, \"a\"))"),
  "Map.clear": statements(".clear()"),
  "Map.keys": calls(".keys()"),
  "Map.values": calls(".values()"),
  "Map.entries": calls(".entries()"),
  "Set.add": calls(".add(s(1, \"b\"))"),
  "Set.has": calls(".has(s(1, \"a\"))"),
  "Set.delete": calls(".delete(s(1, \"a\"))"),
  "Set.clear": statements(".clear()"),
  "Set.values": calls(".values()"),
  "String.trim": calls(".trim()"),
  "String.trimStart": calls(".trimStart()"),
  "String.trimEnd": calls(".trimEnd()"),
  "String.toLowerCase": calls(".toLowerCase()"),
  "String.toUpperCase": calls(".toUpperCase()"),
  "String.startsWith": calls(".startsWith(s(1, \"a\"), n(2, 0))"),
  "String.endsWith": calls(".endsWith(s(1, \"a\"), n(2, 2))"),
  "String.includes": calls(".includes(s(1, \"a\"), n(2, 0))"),
  "String.indexOf": calls(".indexOf(s(1, \"a\"), n(2, 0))"),
  "String.lastIndexOf": calls(".lastIndexOf(s(1, \"a\"), n(2, 2))"),
  "String.slice": calls(".slice(n(1, 0), n(2, 2))"),
  "String.substring": calls(".substring(n(1, 0), n(2, 2))"),
  "String.split": calls(".split(s(1, \"b\"))"),
  "String.replace": calls(".replace(s(1, \"a\"), s(2, \"x\"))"),
  "String.replaceAll": calls(".replaceAll(s(1, \"a\"), s(2, \"x\"))"),
  "String.padStart": calls(".padStart(n(1, 6), s(2, \".\"))"),
  "String.padEnd": calls(".padEnd(n(1, 6), s(2, \".\"))"),
  "String.at": calls(".at(n(1, 0))"),
  "String.repeat": calls(".repeat(n(1, 2))"),
  "String.charAt": calls(".charAt(n(1, 1))"),
  "String.charCodeAt": calls(".charCodeAt(n(1, 1))"),
  "String.localeCompare": calls(".localeCompare(s(1, \"b\"))"),
  "AbortController.abort": statements(".abort()", ".abort(s(1, \"why\"))"),
  "AbortSignal.throwIfAborted": statements(".throwIfAborted()"),
};

/** Приёмник по владельцу: тип, начальное значение и то, что видно после вызова. */
const OWNERS: Record<string, { type: string; init: string; state: string }> = {
  Number: { type: "number", init: "2.5", state: "String(store)" },
  Array: { type: "number[]", init: "[1, 2, 3]", state: "store.join(\",\")" },
  Map: { type: "Map<string, number>", init: "new Map<string, number>()", state: "String(store.size)" },
  Set: { type: "Set<string>", init: "new Set<string>([\"a\"])", state: "String(store.size)" },
  String: { type: "string", init: "\" abab \"", state: "store" },
  AbortController: { type: "AbortController", init: "new AbortController()", state: "String(store.signal.aborted)" },
  AbortSignal: { type: "AbortSignal", init: "new AbortController().signal", state: "String(store.aborted)" },
};

const HELPERS = `let log = "";
const n = (at: number, value: number): number => { log += String(at); return value; };
const s = (at: number, value: string): string => { log += String(at); return value; };
const list = (at: number): number[] => { log += String(at); return [5, 6]; };
const keep = (at: number): ((x: number) => number) => { log += String(at); return (x: number) => x * 2; };
const pair = (at: number): ((x: number, i: number) => number) => { log += String(at); return (x: number, i: number) => x + i; };
const test = (at: number): ((x: number) => boolean) => { log += String(at); return (x: number) => x > 1; };
const add = (at: number): ((acc: number, x: number) => number) => { log += String(at); return (acc: number, x: number) => acc + x; };
const order = (at: number): ((a: number, b: number) => number) => { log += String(at); return (a: number, b: number) => b - a; };
const use = (at: number): ((x: number) => void) => { log += String(at); return (x: number) => { log += "u" + String(x); }; };
const twice = (at: number): ((x: number) => number[]) => { log += String(at); return (x: number) => [x, x]; };
`;

/** Значение из настоящего JS; `r` и номера аргументов обязаны идти по порядку и по разу. */
function evaluate(id: string, source: string): string {
  const js = stripTypeScriptTypes(source).replace(/^import .*$/m, "const int = (x) => x;").replace("export function run", "function run");
  return (new Function(`${js}\nreturn run();`) as () => string)();
}

function fixture(id: string, body: string, head: string, order?: string): { id: string; source: string; expected: string } {
  const source = `${HELPERS}${head}export function run(): string {\n${body}\n}\n`;
  const expected = evaluate(id, source);
  if (order !== undefined && expected.split("/")[0].replace(/u\d/g, "") !== order) {
    throw new Error(`KILN-19b: ${id}: порядок вычисления ${expected}, ожидался ${order}`);
  }
  return { id, source, expected };
}

const methodIds = Object.entries(JS_CATALOG as Record<string, JsBuiltinSpec>)
  .filter(([, spec]) => spec.kind === "method")
  .map(([id]) => id);

function methodFixture(id: string): { id: string; source: string; expected: string } {
  const [owner, method] = id.split(".");
  const shape = SHAPES[id];
  const receiver = OWNERS[owner];
  if (!shape || !receiver) throw new Error(`KILN-19b: нет шаблона приёмника для ${id}`);
  const head = `const store: ${receiver.type} = ${receiver.init};
const recv = (): ${receiver.type} => { log += "r"; return store; };
const maybe = (): ${receiver.type} | null => { log += "r"; return store; };
`;
  const lines: string[] = [];
  let order = "";
  let at = 0;
  for (const { call, noValue } of shape) {
    const numbers = [...call.matchAll(/\b(?:n|s|list|keep|pair|test|add|order|use|twice)\((\d)/g)].map(m => m[1]).join("");
    // Оператор, значение и `a?.m()`: у каждого свой путь вывода. Цепочке после `?.` он не нужен.
    const forms = [`recv()${call};`, ...(noValue ? [] : [`const v${at++} = recv()${call};`]),
      ...(call.includes(").") ? [] : [`maybe()?${call};`])];
    for (const form of forms) {
      lines.push(`  ${form}\n  log += "|";`);
      order += `r${numbers}|`;
    }
  }
  return fixture(`19b_once_${owner}_${method}`, `${lines.join("\n")}\n  return log + "/" + ${receiver.state};`, head, order);
}

const EXTRA = [
  fixture("19b_once_int_index", `  const a: Int[] = [int(1), int(2), int(3)];
  const arr = (): Int[] => { log += "a"; return a; };
  const i = (): number => { log += "i"; return 0; };
  arr()[i()]--;
  arr()[i()]++;
  const after = arr()[i()]++;
  const before = ++arr()[i()];
  return log + "/" + a.join(",") + ":" + String(after) + ":" + String(before);`,
    'import { int, type Int } from "@plasma-media/kiln";\n', "aiaiaiai"),
  fixture("19b_once_number_index", `  const a = [1, 2, 3];
  const arr = (): number[] => { log += "a"; return a; };
  const i = (): number => { log += "i"; return 1; };
  arr()[i()] += n(1, 2);
  arr()[i()]--;
  const after = arr()[i()]++;
  const assigned = arr()[i()] = n(2, 7);
  let x = 0;
  const y = x = 5;
  return log + "/" + a.join(",") + ":" + String(after) + ":" + String(assigned) + ":" + String(x + y);`, "", "ai1aiaiai2"),
  fixture("19b_once_statics", `  const rec = (): R => { log += "r"; return { b: 1, a: 2 }; };
  const len = (): number => { log += "l"; return 2; };
  const made = (): ((_: unknown, i: number) => number) => { log += "f"; return (_: unknown, i: number) => i; };
  const keys = Object.keys(rec()).length;
  const values = Object.values(rec()).join(",");
  const entries = Object.entries(rec()).length;
  const from = Array.from({ length: len() }, made()).join(",");
  const built: R = { b: n(1, 1), a: n(2, 2) };
  return log + "/" + [String(keys), values, String(entries), from, String(built.a)].join(":");`, "type R = { b: number; a: number };\n", "rrrlf12"),
];

export const RECEIVER_FIXTURES_19B = [...methodIds.map(methodFixture), ...EXTRA];
