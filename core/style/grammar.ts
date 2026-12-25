import { calculate } from "./calc.ts";
import { catalog, dialect, properties } from "./spec.ts";
import { split, type Token } from "./syntax.ts";

type Match = (tokens: Token[], start: number) => number[];
const cache = new Map<string, Match>();
const types = dialect.grammar.types as Record<string, string>;
const reserved = new Set([
  ...dialect.cascade.globalValues, "default", "none", "infinite", "normal", "reverse", "alternate", "alternate-reverse",
  "forwards", "backwards", "both", "running", "paused", "linear", "ease", "ease-in", "ease-out", "ease-in-out",
]);

export const keyword = (token: Token | undefined) => token?.text.toLowerCase();
export const isNumber = (token: Token | undefined) => token?.kind === "number" && Number.isFinite(token.value);
const length = (token: Token, units: string[]) =>
  (token.kind === "dimension" && units.includes(token.unit!) && Number.isFinite(token.value)) ||
  (isNumber(token) && token.value === 0);

export function interpolable(name: string): boolean {
  const prop = Object.hasOwn(catalog, name) && catalog[name];
  return !!prop && (prop.expandsTo ?? [name]).every(part =>
    ["numeric", "color", "transform"].includes(properties[part].animation));
}

function atom(test: (token: Token) => boolean): Match {
  return (tokens, start) => tokens[start] && test(tokens[start]) ? [start + 1] : [];
}

function sequence(parts: Match[]): Match {
  return (tokens, start) => parts.reduce((ends, part) =>
    [...new Set(ends.flatMap(index => part(tokens, index)))], [start]);
}

function repeat(part: Match, min: number, max: number, comma: boolean): Match {
  return (tokens, start) => {
    const results = min === 0 ? [start] : [];
    let ends = [start];
    for (let count = 1; ends.length && count <= max; count++) {
      ends = [...new Set(ends.flatMap(index => {
        const next = comma && count > 1 ? index + 1 : index;
        if (next !== index && tokens[index]?.text !== ",") return [];
        return part(tokens, next).filter(end => end > next);
      }))];
      if (count >= min) results.push(...ends);
    }
    return results;
  };
}

function grammar(pattern: string): Match {
  const existing = cache.get(pattern);
  if (existing) return existing;
  const lexemes = pattern.match(/<[^>]+>|\{\d+(?:,\d+)?\}|[\w-]+|[\[\]()|+#*/ ,]/g)?.filter(part => part !== " ") ?? [];
  let index = 0;
  function choices(close?: string): Match {
    const options: Match[] = [];
    let parts: Match[] = [];
    while (index < lexemes.length && lexemes[index] !== close) {
      const word = lexemes[index++];
      if (word === "|") {
        options.push(sequence(parts));
        parts = [];
        continue;
      }
      let match: Match;
      if (word === "[") {
        match = choices("]");
        index++;
      } else if (word.startsWith("<")) {
        const type = word.slice(1, -1);
        match = (tokens, start) => typeMatch(type)(tokens, start);
      } else if (lexemes[index] === "(") {
        index++;
        const inner = choices(")");
        index++;
        match = atom(token => token.kind === "group" && keyword(token) === word.toLowerCase()
          && inner(token.children!, 0).includes(token.children!.length));
      } else {
        match = atom(token => !token.children && token.kind !== "string" &&
          (word === "0" ? isNumber(token) && token.value === 0 : keyword(token) === word.toLowerCase()));
      }
      const quantifier = lexemes[index];
      if (quantifier === "+" || quantifier === "*" || quantifier === "#") {
        match = repeat(match, quantifier === "*" ? 0 : 1, Infinity, quantifier === "#");
        index++;
      } else if (quantifier?.startsWith("{")) {
        const [min, max = min] = quantifier.slice(1, -1).split(",").map(Number);
        match = repeat(match, min, max, false);
        index++;
      } else if (word === "[") {
        const required = match;
        match = (tokens, start) => [start, ...required(tokens, start)];
      }
      parts.push(match);
    }
    options.push(sequence(parts));
    return (tokens, start) => [...new Set(options.flatMap(option => option(tokens, start)))];
  }
  const match = choices();
  cache.set(pattern, match);
  return match;
}

export function matches(pattern: string, tokens: Token[]): boolean {
  return grammar(pattern)(tokens, 0).includes(tokens.length);
}

export function positionMatch(tokens: Token[], start: number): number[] {
  const x = grammar("left | center | right | <length-percent>");
  const y = grammar("top | center | bottom | <length-percent>");
  return [...x(tokens, start), ...y(tokens, start), ...sequence([x, y])(tokens, start)];
}

export function borderPart(token: Token): string | undefined {
  if (matches("<nonnegative-length>", [token])) return "width";
  if (matches("none | solid | dashed", [token])) return "style";
  if (matches("<color>", [token])) return "color";
}

export interface BackgroundLayer {
  image?: Token;
  position?: Token[];
  size?: Token[];
  repeat?: Token;
  color?: Token;
}

export function backgroundLayer(tokens: Token[]): BackgroundLayer | undefined {
  if (!tokens.length) return;
  let index = 0;
  const layer: BackgroundLayer = {};
  if (matches("<image-layer>", tokens.slice(0, 1))) layer.image = tokens[index++];
  const end = Math.max(index, ...positionMatch(tokens, index));
  if (end > index) {
    layer.position = tokens.slice(index, end);
    index = end;
    if (tokens[index]?.text === "/") {
      const sizeEnd = Math.max(index + 1, ...grammar("<background-size>")(tokens, index + 1));
      if (sizeEnd === index + 1) return;
      layer.size = tokens.slice(index + 1, sizeEnd);
      index = sizeEnd;
    }
  }
  if (matches("repeat | no-repeat", tokens.slice(index, index + 1))) layer.repeat = tokens[index++];
  if (matches("<color>", tokens.slice(index, index + 1))) layer.color = tokens[index++];
  if (index === tokens.length) return layer;
}

const custom: Record<string, Match> = {
  "custom-token-name": atom(token => token.kind === "ident" && token.text.startsWith("--") && token.text.length > 2),
  length: atom(token => length(token, ["px"])),
  percentage: atom(token => token.unit === "%" && Number.isFinite(token.value)),
  number: atom(isNumber),
  integer: atom(token => isNumber(token) && Number.isInteger(token.value)),
  fraction: atom(token => isNumber(token) && token.value! >= 0 && token.value! <= 1),
  "font-weight-number": atom(token => isNumber(token) && Number.isInteger(token.value) && token.value! >= 100 && token.value! <= 900),
  "length-percent": atom(token => length(token, ["px", "%"])),
  "length-percent-calc": atom(token => length(token, ["px", "%"]) ||
    (keyword(token) === "calc" && token.children !== undefined && calculate(token.children) !== undefined)),
  "text-length": atom(token => length(token, ["px", "em", "rem"])),
  angle: atom(token => length(token, ["deg"])),
  channel: atom(token => isNumber(token) && Number.isInteger(token.value) && token.value! >= 0 && token.value! <= 255),
  color: atom(token => token.kind === "hash" && /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(token.text) ||
    matches("transparent | currentColor | black | white | rgb(<channel>, <channel>, <channel>) | rgba(<channel>, <channel>, <channel>, <fraction>)", [token])),
  "radial-preamble": (tokens, start) => grammar(types["radial-preamble"].split(";")[0])(tokens, start).filter(end => end > start),
  position: positionMatch,
  "background-layer": (tokens, start) => {
    let end = start;
    while (end < tokens.length && tokens[end].text !== ",") end++;
    return backgroundLayer(tokens.slice(start, end)) ? [end] : [];
  },
  "border-triple": (tokens, start) => {
    const used = new Set<string>();
    const ends: number[] = [];
    for (let index = start; index < tokens.length; index++) {
      const part = borderPart(tokens[index]);
      if (!part || used.has(part)) break;
      used.add(part);
      ends.push(index + 1);
    }
    return ends;
  },
  "transform-function": (tokens, start) => grammar(
    "translate(<length-percent> [, <length-percent>]) | translateX(<length-percent>) | translateY(<length-percent>) | scale(<number> [, <number>]) | scaleX(<number>) | scaleY(<number>) | rotate(<angle>)",
  )(tokens, start),
  "signed-time": atom(token => ["ms", "s"].includes(token.unit!) && Number.isFinite(token.value! * (token.unit === "s" ? 1000 : 1))),
  easing: (tokens, start) => grammar(
    "linear | ease | ease-in | ease-out | ease-in-out | cubic-bezier(<fraction>, <number>, <fraction>, <number>)",
  )(tokens, start),
  "keyframes-name": atom(token => token.kind === "ident" && !reserved.has(keyword(token)!)),
  "interpolable-property": atom(token => token.kind === "ident" && interpolable(keyword(token)!)),
  "Inter-name": atom(token => ["ident", "string"].includes(token.kind) && keyword(token) === "inter"),
  "font-family-list": (tokens, start) => matchFontFamilyList(tokens, start),
  "nonnegative-number-or-percent": atom(token => (isNumber(token) || token.unit === "%") && token.value! >= 0 && Number.isFinite(token.value)),
};

let declaredFontFamilies: ReadonlySet<string> = new Set();

/** Runs `fn` with the set of lowercased custom `@font-face` family names active for grammar checks. */
export function withDeclaredFonts<T>(families: ReadonlySet<string>, fn: () => T): T {
  const prev = declaredFontFamilies;
  declaredFontFamilies = families;
  try {
    return fn();
  } finally {
    declaredFontFamilies = prev;
  }
}

const genericFontFamilies = new Set(["sans-serif", "system-ui"]);

function matchFontFamilyList(tokens: Token[], start: number): number[] {
  let index = start;
  let sawNamed = false;
  let sawGeneric = false;
  const ends: number[] = [];
  while (index < tokens.length) {
    const tok = tokens[index];
    const word = keyword(tok);
    const isGeneric = tok.kind === "ident" && word !== undefined && genericFontFamilies.has(word);
    const isNamed = (tok.kind === "ident" || tok.kind === "string") && word !== undefined &&
      (word === "inter" || declaredFontFamilies.has(word));
    if (isGeneric) {
      if (!sawNamed) break;
      sawGeneric = true;
    } else if (isNamed) {
      if (sawGeneric) break;
      sawNamed = true;
    } else {
      break;
    }
    index++;
    ends.push(index);
    if (index < tokens.length && tokens[index].text === ",") {
      index++;
      if (index >= tokens.length) return [];
    } else {
      break;
    }
  }
  return ends;
}

function typeMatch(type: string): Match {
  if (Object.hasOwn(custom, type)) return custom[type];
  if (/^(?:nonnegative|positive)-/.test(type)) {
    const [bound, ...base] = type.split("-");
    const inner = typeMatch(base.join("-"));
    return (tokens, start) => inner(tokens, start).filter(() =>
      bound === "positive" ? tokens[start].value! > 0
        : (tokens[start].value ?? 0) >= 0 || keyword(tokens[start]) === "calc");
  }
  if (type === "time") return typeMatch("nonnegative-signed-time");
  const pattern = types[type];
  if (!pattern) throw new Error(`Unknown CSS grammar type: ${type}`);
  return grammar(pattern.split(";")[0]);
}

export function animationParts(item: Token[]): (Token | undefined)[] {
  const grammars = ["<keyframes-name>", "<time>", "<easing>", "<signed-time>",
    "<nonnegative-number> | infinite", "normal | reverse | alternate | alternate-reverse",
    "none | forwards | backwards | both", "running | paused"];
  return grammars.map(pattern => matches(pattern, item.slice(0, 1)) ? item.shift() : undefined);
}

export function validBackground(tokens: Token[]): boolean {
  const layers = split(tokens, ",").map(backgroundLayer);
  return layers.every((layer, index) => layer && (!layer.color || index === layers.length - 1));
}
