// KILN-19a раунд 3: матрица «метод каталога с колбэком × форма колбэка × число параметров».
// Строится из каталога: новый метод с callbackParams без шаблона здесь роняет набор.
// Ожидаемое значение считает настоящий JS (тот же текст без типов).
import { JS_CATALOG, type JsBuiltinSpec } from "@plasma-media/kiln-core/logic";

interface Shape {
  /** Имена параметров колбэка в порядке JS. */
  params: string[];
  /** Типы параметров, если не все `number`. */
  types?: string[];
  /** Тело колбэка для 0…callbackParams параметров. */
  bodies: string[];
  call: (callback: string) => string;
}

const predicate = ["true", "x > 1", "x > i + 1 || i === 0"];
const visit = (call: (callback: string) => string): Shape => ({ params: ["x", "i"], bodies: predicate, call });
const SHAPES: Record<string, Shape> = {
  "Array.map": { params: ["x", "i"], bodies: ["7", "x * 2", "x * 2 + i"], call: cb => `a.map(${cb}).join(",")` },
  "Array.filter": visit(cb => `a.filter(${cb}).join(",")`),
  "Array.flatMap": { params: ["x", "i"], bodies: ["[7, 8]", "[x, x * 10]", "[x, i]"], call: cb => `a.flatMap(${cb}).join(",")` },
  "Array.reduce": { params: ["s", "x", "i"], bodies: ["5", "s + 1", "s * 2 + x", "s * 2 + x + i * 100"], call: cb => `String(a.reduce(${cb}, 100))` },
  "Array.find": visit(cb => `String(a.find(${cb}) ?? -1)`),
  "Array.findLast": visit(cb => `String(a.findLast(${cb}) ?? -1)`),
  "Array.findIndex": visit(cb => `String(a.findIndex(${cb}))`),
  "Array.findLastIndex": visit(cb => `String(a.findLastIndex(${cb}))`),
  "Array.some": visit(cb => `String(a.some(${cb}))`),
  "Array.every": visit(cb => `String(a.every(${cb}))`),
  "Array.forEach": { params: ["x", "i"], bodies: ["{ sink.push(7); }", "{ sink.push(x * 2); }", "{ sink.push(x * 2 + i); }"], call: cb => `(() => { a.forEach(${cb}); return sink.join(","); })()` },
  // Первый параметр у Array.from всегда undefined: читать его нельзя.
  "Array.from": { params: ["_", "i"], types: ["unknown", "number"], bodies: ["7", "8", "i * 3"], call: cb => `Array.from({ length: a.length }, ${cb}).join(",")` },
  "Array.sort": { params: ["x", "y"], bodies: ["0", "x - x", "y - x"], call: cb => `a.slice().sort(${cb}).join(",")` },
  "Array.toSorted": { params: ["x", "y"], bodies: ["0", "x - x", "y - x"], call: cb => `a.toSorted(${cb}).join(",")` },
};

export const CALLBACK_METHODS = Object.entries(JS_CATALOG as Record<string, JsBuiltinSpec>)
  .filter(([, spec]) => spec.callbackParams !== undefined)
  .map(([id, spec]) => ({ id, count: spec.callbackParams! }));

export const CALLBACK_FORMS = [
  "arrow", "constArrow", "topFunction", "importedFunction", "field", "parenthesized", "conditional", "mixedConditional",
] as const;

function buildModule(id: string, count: number) {
  const shape = SHAPES[id];
  if (!shape || shape.bodies.length !== count + 1) {
    throw new Error(`KILN-19a: нет шаблона матрицы колбэков для ${id} (параметров 0…${count})`);
  }
  const name = id.replace(".", "_").toLowerCase();
  // [TS, JS] — одна и та же программа с типами и без.
  const top: [string, string][] = [];
  const lib: [string, string][] = [];
  const body: [string, string][] = [];
  const imported: string[] = [];
  const same = (text: string): [string, string] => [text, text];
  top.push(["const sink: number[] = [];", "const sink = [];"]);
  lib.push(["export const libSink: number[] = [];", "const libSink = [];"]);
  imported.push("libSink");

  for (let n = 0; n <= count; n++) {
    const typed = shape.params.slice(0, n).map((p, i) => `${p}: ${shape.types?.[i] ?? "number"}`).join(", ");
    const bare = shape.params.slice(0, n).join(", ");
    const text = shape.bodies[n];
    const block = text.startsWith("{");
    const arrow: [string, string] = [`(${typed}) => ${text}`, `(${bare}) => ${text}`];
    const fn = (prefix: string, fnName: string, source: string): [string, string] => {
      const inner = block ? source.slice(1, -1) : ` return ${source}; `;
      return [`${prefix}function ${fnName}(${typed}) {${inner}}`, `function ${fnName}(${bare}) {${inner}}`];
    };
    top.push(fn("", `top${n}`, text));
    lib.push(fn("export ", `lib${n}`, text.replace("sink", "libSink")));
    imported.push(`lib${n}`);
    body.push([`const g${n} = ${arrow[0]};`, `const g${n} = ${arrow[1]};`]);
    body.push([`const h${n} = ${arrow[0]};`, `const h${n} = ${arrow[1]};`]);
    body.push([`const o${n} = { fn: ${arrow[0]} };`, `const o${n} = { fn: ${arrow[1]} };`]);

    const forms: Record<(typeof CALLBACK_FORMS)[number], [string, string]> = {
      arrow: [`(${bare}) => ${text}`, arrow[1]],
      constArrow: same(`g${n}`),
      topFunction: same(`top${n}`),
      importedFunction: same(`lib${n}`),
      field: same(`o${n}.fn`),
      parenthesized: same(`(g${n})`),
      conditional: same(`a.length > 1 ? g${n} : h${n}`),
      mixedConditional: same(n === 0 ? `a.length > 1 ? g0 : h0` : `a.length > 5 ? g0 : g${n}`),
    };
    for (const form of CALLBACK_FORMS) {
      const [ts, js] = forms[form];
      // Импортированный колбэк forEach пишет в libSink, читаем оттуда же.
      const call = (cb: string): string =>
        form === "importedFunction" ? shape.call(cb).replace("sink.join", "libSink.join") : shape.call(cb);
      body.push([`out.push(${call(ts)});`, `out.push(${call(js)});`]);
    }
  }

  const join = (lines: [string, string][], side: 0 | 1, indent = ""): string => lines.map(l => indent + l[side]).join("\n");
  const source = `import { ${imported.join(", ")} } from "./m19a_lib_${name}";
${join(top, 0)}
export function run(): string {
  const a = [3, 1, 2];
  const out: string[] = [];
${join(body, 0, "  ")}
  return out.join("|");
}
`;
  const js = `${join(lib, 1)}
${join(top, 1)}
const a = [3, 1, 2];
const out = [];
${join(body, 1)}
return out.join("|");
`;
  return {
    id: `19a_matrix_${name}`,
    source,
    extraFiles: { [`m19a_lib_${name}.ts`]: join(lib, 0) + "\n" },
    expected: new Function(js)() as string,
  };
}

export const POSITIVE_FIXTURES_19A_MATRIX = CALLBACK_METHODS.map(({ id, count }) => buildModule(id, count));
