/**
 * Каталог встроенных функций JS — граница «работает одинаково на обеих целях или
 * ошибка компиляции» (решение владельца: docs/decisions.md, «Стандартные функции JS»).
 *
 * Содержимое — ровно то, что сегодня понижается в `core/logic/analyzer.ts` и в обеих
 * `emit/logic.ts`; новых функций каталог не добавляет (это KILN-19b).
 *
 * Ключ: `<владелец>.<имя>` для статических/методных/свойств (`Array.push`, `Math.floor`,
 * `Map.size`) и `global.<имя>` для глобальных функций (`global.parseInt`, `global.String`).
 * `ReadonlyArray`/`ReadonlyMap`/`ReadonlySet` и имена-конструкторы нормализуются к
 * `Array`/`Map`/`Set` в анализаторе.
 */
export interface JsBuiltinSpec {
  kind: "global" | "static" | "method" | "property" | "constructor";
  /** Минимум аргументов (включительно). */
  minArgs: number;
  /** Максимум аргументов (включительно); `Infinity` — вариативные. */
  maxArgs: number;
  /** Сколько параметров колбэка поддержано; больше — ошибка. */
  callbackParams?: number;
}

export const JS_CATALOG = {
  // Глобальные функции (вызов по имени).
  "global.parseInt": { kind: "global", minArgs: 1, maxArgs: 2 },
  "global.parseFloat": { kind: "global", minArgs: 1, maxArgs: 1 },
  "global.String": { kind: "global", minArgs: 1, maxArgs: 1 },
  "global.Number": { kind: "global", minArgs: 1, maxArgs: 1 },
  "global.encodeURIComponent": { kind: "global", minArgs: 1, maxArgs: 1 },
  "global.decodeURIComponent": { kind: "global", minArgs: 1, maxArgs: 1 },
  "String.fromCharCode": { kind: "static", minArgs: 0, maxArgs: Infinity },
  "global.structuredClone": { kind: "global", minArgs: 1, maxArgs: 1 },
  "console.log": { kind: "static", minArgs: 0, maxArgs: Infinity },
  "console.error": { kind: "static", minArgs: 0, maxArgs: Infinity },
  "Date.now": { kind: "static", minArgs: 0, maxArgs: 0 },
  "global.setTimeout": { kind: "global", minArgs: 1, maxArgs: 2 },
  "global.setInterval": { kind: "global", minArgs: 1, maxArgs: 2 },
  "global.clearTimeout": { kind: "global", minArgs: 1, maxArgs: 1 },
  "global.clearInterval": { kind: "global", minArgs: 1, maxArgs: 1 },

  // Статические вызовы по имени пространства имён.
  "Promise.all": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Promise.race": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Promise.allSettled": { kind: "static", minArgs: 1, maxArgs: 1 },
  // Array.from(x) — копия; с колбэком — только Array.from({ length: n }, (_, i) => …).
  "Array.from": { kind: "static", minArgs: 1, maxArgs: 2, callbackParams: 2 },
  // JSON.stringify(value, ...): сегодня используются только первые аргументы.
  "JSON.stringify": { kind: "static", minArgs: 1, maxArgs: 1 },
  // Object.assign({ … }, a, b) — то же, что { …, ...a, ...b }.
  "Object.assign": { kind: "static", minArgs: 1, maxArgs: Infinity },
  "Object.keys": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Object.values": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Object.entries": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Object.fromEntries": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Number.parseInt": { kind: "static", minArgs: 1, maxArgs: 2 },
  "Number.parseFloat": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Number.isNaN": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Number.isFinite": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Number.isInteger": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Math.floor": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Math.ceil": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Math.round": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Math.abs": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Math.trunc": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Math.sign": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Math.sqrt": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Math.log": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Math.exp": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Math.clz32": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Math.pow": { kind: "static", minArgs: 2, maxArgs: 2 },
  "Math.min": { kind: "static", minArgs: 0, maxArgs: Infinity },
  "Math.max": { kind: "static", minArgs: 0, maxArgs: Infinity },

  "Math.random": { kind: "static", minArgs: 0, maxArgs: 0 },
  "Math.sin": { kind: "static", minArgs: 1, maxArgs: 1 },
  "Math.cos": { kind: "static", minArgs: 1, maxArgs: 1 },

  // Свойства-чтения (значения, не вызовы).
  "Math.PI": { kind: "property", minArgs: 0, maxArgs: 0 },
  "Math.E": { kind: "property", minArgs: 0, maxArgs: 0 },
  "Math.LN2": { kind: "property", minArgs: 0, maxArgs: 0 },
  "Math.LN10": { kind: "property", minArgs: 0, maxArgs: 0 },
  "Math.SQRT2": { kind: "property", minArgs: 0, maxArgs: 0 },
  "Number.MAX_SAFE_INTEGER": { kind: "property", minArgs: 0, maxArgs: 0 },
  "Number.MIN_SAFE_INTEGER": { kind: "property", minArgs: 0, maxArgs: 0 },
  "Number.POSITIVE_INFINITY": { kind: "property", minArgs: 0, maxArgs: 0 },
  "Number.NEGATIVE_INFINITY": { kind: "property", minArgs: 0, maxArgs: 0 },
  "Number.NaN": { kind: "property", minArgs: 0, maxArgs: 0 },
  "Array.length": { kind: "property", minArgs: 0, maxArgs: 0 },
  "String.length": { kind: "property", minArgs: 0, maxArgs: 0 },
  "Map.size": { kind: "property", minArgs: 0, maxArgs: 0 },
  "Set.size": { kind: "property", minArgs: 0, maxArgs: 0 },
  "Error.message": { kind: "property", minArgs: 0, maxArgs: 0 },
  "AbortSignal.aborted": { kind: "property", minArgs: 0, maxArgs: 0 },
  // Сегодня понижается общим member-путём и работает одинаково (KilnAbortController.signal).
  "AbortController.signal": { kind: "property", minArgs: 0, maxArgs: 0 },

  // Методы чисел. toString без основания системы счисления.
  "Number.toFixed": { kind: "method", minArgs: 0, maxArgs: 1 },
  "Number.toString": { kind: "method", minArgs: 0, maxArgs: 0 },

  // Методы массивов.
  "Array.push": { kind: "method", minArgs: 0, maxArgs: Infinity },
  "Array.splice": { kind: "method", minArgs: 1, maxArgs: Infinity },
  "Array.shift": { kind: "method", minArgs: 0, maxArgs: 0 },
  "Array.unshift": { kind: "method", minArgs: 0, maxArgs: Infinity },
  "Array.reverse": { kind: "method", minArgs: 0, maxArgs: 0 },
  // Только глубина 1: flat() и flat(1).
  "Array.flat": { kind: "method", minArgs: 0, maxArgs: 1 },
  "Array.fill": { kind: "method", minArgs: 1, maxArgs: 3 },
  "Array.pop": { kind: "method", minArgs: 0, maxArgs: 0 },
  "Array.slice": { kind: "method", minArgs: 0, maxArgs: 2 },
  "Array.concat": { kind: "method", minArgs: 0, maxArgs: Infinity },
  "Array.join": { kind: "method", minArgs: 0, maxArgs: 1 },
  "Array.indexOf": { kind: "method", minArgs: 1, maxArgs: 2 },
  "Array.lastIndexOf": { kind: "method", minArgs: 1, maxArgs: 2 },
  "Array.includes": { kind: "method", minArgs: 1, maxArgs: 2 },
  // KILN-19a/4: второй аргумент (thisArg) на цели вычисления теряется — не принимаем;
  // колбэк (x, i) — в пределах callbackParams.
  "Array.map": { kind: "method", minArgs: 1, maxArgs: 1, callbackParams: 2 },
  "Array.filter": { kind: "method", minArgs: 1, maxArgs: 1, callbackParams: 2 },
  // reduce(fn, initialValue) — ровно два аргумента; третьего у reduce нет.
  "Array.reduce": { kind: "method", minArgs: 2, maxArgs: 2, callbackParams: 3 },
  "Array.find": { kind: "method", minArgs: 1, maxArgs: 1, callbackParams: 2 },
  "Array.findLast": { kind: "method", minArgs: 1, maxArgs: 1, callbackParams: 2 },
  "Array.findIndex": { kind: "method", minArgs: 1, maxArgs: 1, callbackParams: 2 },
  "Array.findLastIndex": { kind: "method", minArgs: 1, maxArgs: 1, callbackParams: 2 },
  "Array.at": { kind: "method", minArgs: 1, maxArgs: 1 },
  "Array.sort": { kind: "method", minArgs: 1, maxArgs: 1, callbackParams: 2 },
  "Array.toSorted": { kind: "method", minArgs: 1, maxArgs: 1, callbackParams: 2 },
  "Array.toReversed": { kind: "method", minArgs: 0, maxArgs: 0 },
  "Array.some": { kind: "method", minArgs: 1, maxArgs: 1, callbackParams: 2 },
  "Array.every": { kind: "method", minArgs: 1, maxArgs: 1, callbackParams: 2 },
  "Array.forEach": { kind: "method", minArgs: 1, maxArgs: 1, callbackParams: 2 },
  "Array.flatMap": { kind: "method", minArgs: 1, maxArgs: 1, callbackParams: 2 },

  // Методы строк.
  "String.trim": { kind: "method", minArgs: 0, maxArgs: 0 },
  "String.trimStart": { kind: "method", minArgs: 0, maxArgs: 0 },
  "String.trimEnd": { kind: "method", minArgs: 0, maxArgs: 0 },
  "String.toLowerCase": { kind: "method", minArgs: 0, maxArgs: 0 },
  "String.toUpperCase": { kind: "method", minArgs: 0, maxArgs: 0 },
  "String.startsWith": { kind: "method", minArgs: 1, maxArgs: 2 },
  "String.endsWith": { kind: "method", minArgs: 1, maxArgs: 2 },
  "String.includes": { kind: "method", minArgs: 1, maxArgs: 2 },
  "String.indexOf": { kind: "method", minArgs: 1, maxArgs: 2 },
  "String.lastIndexOf": { kind: "method", minArgs: 1, maxArgs: 2 },
  "String.slice": { kind: "method", minArgs: 0, maxArgs: 2 },
  "String.substring": { kind: "method", minArgs: 1, maxArgs: 2 },
  "String.split": { kind: "method", minArgs: 1, maxArgs: 2 },
  "String.replace": { kind: "method", minArgs: 2, maxArgs: 2 },
  "String.replaceAll": { kind: "method", minArgs: 2, maxArgs: 2 },
  "String.padStart": { kind: "method", minArgs: 1, maxArgs: 2 },
  "String.padEnd": { kind: "method", minArgs: 1, maxArgs: 2 },
  "String.at": { kind: "method", minArgs: 1, maxArgs: 1 },
  "String.repeat": { kind: "method", minArgs: 1, maxArgs: 1 },
  "String.localeCompare": { kind: "method", minArgs: 1, maxArgs: 1 },

  "String.charAt": { kind: "method", minArgs: 1, maxArgs: 1 },
  "String.charCodeAt": { kind: "method", minArgs: 1, maxArgs: 1 },

  // Методы Map/Set.
  "Map.get": { kind: "method", minArgs: 1, maxArgs: 1 },
  "Map.set": { kind: "method", minArgs: 2, maxArgs: 2 },
  "Map.has": { kind: "method", minArgs: 1, maxArgs: 1 },
  "Map.delete": { kind: "method", minArgs: 1, maxArgs: 1 },
  "Map.clear": { kind: "method", minArgs: 0, maxArgs: 0 },
  "Map.keys": { kind: "method", minArgs: 0, maxArgs: 0 },
  "Map.values": { kind: "method", minArgs: 0, maxArgs: 0 },
  "Map.entries": { kind: "method", minArgs: 0, maxArgs: 0 },
  "Set.add": { kind: "method", minArgs: 1, maxArgs: 1 },
  "Set.has": { kind: "method", minArgs: 1, maxArgs: 1 },
  "Set.delete": { kind: "method", minArgs: 1, maxArgs: 1 },
  "Set.clear": { kind: "method", minArgs: 0, maxArgs: 0 },
  "Set.values": { kind: "method", minArgs: 0, maxArgs: 0 },

  // DOM-сигналы.
  "AbortController.abort": { kind: "method", minArgs: 0, maxArgs: 1 },
  "AbortSignal.throwIfAborted": { kind: "method", minArgs: 0, maxArgs: 0 },

  // Конструкторы.
  "Map": { kind: "constructor", minArgs: 0, maxArgs: 1 },
  "Set": { kind: "constructor", minArgs: 0, maxArgs: 1 },
  "Error": { kind: "constructor", minArgs: 0, maxArgs: 1 },
  "AbortController": { kind: "constructor", minArgs: 0, maxArgs: 0 },
} as const satisfies Record<string, JsBuiltinSpec>;

export type JsBuiltinId = keyof typeof JS_CATALOG;

/** Ключи каталога, которые доходят до вызова метода приёмника (таблицы целей). */
export type JsMethodId = {
  [K in JsBuiltinId]: (typeof JS_CATALOG)[K]["kind"] extends "method" ? K : never;
}[JsBuiltinId];

/** Ключи каталога, которые доходят до вызова/конструкции (карта обработанных в целях). */
export type JsCallId = {
  [K in JsBuiltinId]: (typeof JS_CATALOG)[K]["kind"] extends "global" | "static" | "constructor" ? K : never;
}[JsBuiltinId];

/**
 * Подсказки для частых имён вне каталога: KLOG0023 добавляет подсказку, если она есть.
 * Ключи — как в сообщении об ошибке (голые имена и квалифицированные формы).
 */
export const JS_HINTS: Record<string, string> = {
  isNaN: "Number.isNaN(x)",
  isFinite: "Number.isFinite(x)",
  toSpliced: "copy the array and use splice",
  "JSON.parse": "jsonDecode<T>(text)",
  "Boolean.toString": "String(x)",
  queueMicrotask: "use await or setTimeout",
};

/** Нормализация имён-владельцев: обёртки и имена-конструкторы → базовое имя. */
export const OWNER_NORMALIZATION: Record<string, string> = {
  ReadonlyArray: "Array",
  ReadonlyMap: "Map",
  ReadonlySet: "Set",
  ArrayConstructor: "Array",
  ObjectConstructor: "Object",
  PromiseConstructor: "Promise",
  MapConstructor: "Map",
  SetConstructor: "Set",
  NumberConstructor: "Number",
  StringConstructor: "String",
  ErrorConstructor: "Error",
  FunctionConstructor: "Function",
  RegExpConstructor: "RegExp",
  DateConstructor: "Date",
};

/** Подсказка по имени, вне каталога: пробует квалифицированные и голые формы. */
export function hintFor(names: readonly string[]): string | undefined {
  for (const name of names) {
    if (Object.hasOwn(JS_HINTS, name)) return JS_HINTS[name];
  }
  return undefined;
}