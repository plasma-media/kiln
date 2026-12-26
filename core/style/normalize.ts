import { calculate } from "./calc.ts";
import { animationParts, backgroundLayer, borderPart, isNumber, keyword, matches } from "./grammar.ts";
import { dialect, type Property } from "./spec.ts";
import { split, tokenize, type Token } from "./syntax.ts";

const canonical = new Map(["currentColor", "translateX", "translateY", "scaleX", "scaleY", "Inter"]
  .map(word => [word.toLowerCase(), word]));

function serializeIdent(name: string): string {
  return Array.from(name, (char, index) => {
    if (index === 0 && /[0-9]/.test(char) || index === 1 && name.startsWith("-") && /[0-9]/.test(char)
      || !/^[\w\u0080-\u{10ffff}-]$/u.test(char)) {
      return `\\${char.codePointAt(0)!.toString(16)} `;
    }
    return char;
  }).join("");
}

export function display(tokens: Token[], preserveNames = false): string {
  let result = "";
  for (const token of tokens) {
    const word = keyword(token)!;
    const text = token.themed ? `var(${token.themed})`
      : token.kind === "number" ? String(token.value)
      : token.kind === "dimension" ? token.value === 0 && ["px", "em", "rem", "deg"].includes(token.unit!) ? "0" : `${token.value}${token.unit}`
      : token.kind === "string" ? word === "inter" ? "Inter" : JSON.stringify(token.text)
      : token.kind === "group" ? token.text === "(" ? `(${display(token.children!)})`
        : `${canonical.get(word) ?? word}(${display(token.children!)})`
      : token.kind === "ident" && preserveNames ? word === "none" ? "none" : serializeIdent(token.text) : canonical.get(word) ?? word;
    const space = result && ![",", ";"].includes(text);
    result += (space ? " " : "") + text;
  }
  return result;
}

export function expand(property: string, spec: Property, tokens: Token[]): Record<string, string> {
  const value = display(tokens, property === "animation-name");
  if (!spec.expandsTo) {
    const normalized = /^align-|^justify-content$/.test(property) ? value.replace(/^flex-(start|end)$/, "$1")
      : property === "transition-property" ? value.toLowerCase() : value;
    return { [property]: normalized };
  }

  const names = spec.expandsTo;
  function assign(values: string[]) {
    return Object.fromEntries(names.map((name, index) => [name, values[index]]));
  }
  if (dialect.cascade.globalValues.includes(value)) return assign(names.map(() => value));
  const initial = spec.initial as Record<string, string>;
  const values = tokens.map(token => display([token]));
  switch (spec.expansion) {
    case "corners":
    case "trbl": {
      const [a, b = a, c = a, d = b] = values;
      return assign([a, b, c, d]);
    }
    case "pair": return assign([values[0], values[1] ?? values[0]]);
    case "flex": {
      if (value === "none") return assign(["0", "0", "auto"]);
      if (value === "auto") return assign(["1", "1", "auto"]);
      if (!isNumber(tokens[0])) return assign(["1", "1", values[0]]);
      const hasShrink = isNumber(tokens[1]);
      return assign([values[0], hasShrink ? values[1] : "1", values[hasShrink ? 2 : 1] ?? "0%"]);
    }
    case "border": {
      const parts = new Map(tokens.map(token => [borderPart(token), display([token])]));
      return assign(names.map(name => parts.get(name.split("-").at(-1)) ?? initial[name]));
    }
    case "font": {
      let index = 0;
      const style = matches("normal | italic", tokens.slice(index, index + 1)) ? values[index++] : initial["font-style"];
      const weight = matches("normal | bold | <font-weight-number>", tokens.slice(index, index + 1))
        ? values[index++] : initial["font-weight"];
      const size = values[index++];
      const lineHeight = tokens[index]?.text === "/" ? values[(index += 2) - 1] : initial["line-height"];
      return assign([style, weight, size, lineHeight, display(tokens.slice(index)), initial["font-variant-numeric"]]);
    }
    case "background": {
      const layers = split(tokens, ",").map(layer => backgroundLayer(layer)!);
      const color = layers.at(-1)!.color;
      const backgrounds = layers.filter(layer => layer.image || layer.position || layer.size || layer.repeat);
      const serialize = (parts: (Token[] | undefined)[], name: string) =>
        parts.map(part => part ? display(part) : initial[name]).join(", ") || initial[name];
      return assign([
        color ? display([color]) : initial["background-color"],
        serialize(backgrounds.map(layer => layer.image && [layer.image]), "background-image"),
        serialize(backgrounds.map(layer => layer.position), "background-position"),
        serialize(backgrounds.map(layer => layer.size), "background-size"),
        serialize(backgrounds.map(layer => layer.repeat && [layer.repeat]), "background-repeat"),
      ]);
    }
    case "transition":
    case "animation": {
      if (value === "none") return { ...initial };
      const layers = split(tokens, ",").map(layer => {
        if (spec.expansion === "animation") {
          const [name, duration, easing, delay, ...rest] = animationParts(layer);
          return [name, duration, delay, easing, ...rest];
        }
        const [target, duration, optional, delay] = layer;
        const easing = matches("<easing>", optional ? [optional] : []);
        return [target, duration, easing ? delay : optional, easing ? optional : undefined];
      });
      return assign(names.map((name, index) => layers.map(layer =>
        layer[index] ? display([layer[index]!], name === "animation-name") : initial[name]).join(", ")));
    }
    default: throw new Error(`Unknown CSS shorthand: ${property}`);
  }
}

const typography = new Set(["font-size", "line-height", "letter-spacing"]);
export type NumericUnit = "dp" | "sp" | "%" | "em" | "rem" | "deg" | "ms";
export type Measurement =
  | { value: number; unit: NumericUnit }
  | { dp: number; percent: number; clampNonnegative: boolean };

export function measurements(property: string, css: string, clampNonnegative: boolean): Measurement[] {
  const output: Measurement[] = [];
  const units: Record<string, NumericUnit> = { px: typography.has(property) ? "sp" : "dp", "%": "%", em: "em",
    rem: "rem", deg: "deg", ms: "ms", s: "ms" };
  function visit(tokens: Token[]) {
    for (const token of tokens) {
      if (keyword(token) === "calc" && token.children) {
        const calculation = calculate(token.children);
        if (calculation) output.push({ ...calculation, clampNonnegative });
      } else if (token.unit && Object.hasOwn(units, token.unit)) {
        output.push({ value: token.value! * (token.unit === "s" ? 1000 : 1), unit: units[token.unit] });
      } else if (token.children) visit(token.children);
    }
  }
  visit(tokenize(css));
  return output;
}
