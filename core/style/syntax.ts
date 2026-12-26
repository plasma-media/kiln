export interface Range { start: number; end: number }

export interface Token extends Range {
  kind: "ident" | "string" | "number" | "dimension" | "hash" | "punct" | "group";
  text: string;
  gap: boolean;
  value?: number;
  unit?: string;
  children?: Token[];
  /** The colour of a themed token: printed as `var(--name)`, checked as the colour of `:root`. */
  themed?: string;
}

export class SyntaxErrorAt extends Error {
  readonly range: Range;
  constructor(range: Range) {
    super("Invalid CSS syntax.");
    this.range = range;
  }
}

const number = /[+-]?(?:\d*\.\d+|\d+)(?:[eE][+-]?\d+)?/y;
const escape = String.raw`\\(?:[\da-fA-F]{1,6}(?:\r\n|[\t\n\r\f ])?|[^\n\r\f])`;
const nameStart = `(?:[a-zA-Z_\\u0080-\\uFFFF]|${escape})`;
const nameChar = `(?:[a-zA-Z_0-9\\u0080-\\uFFFF-]|${escape})`;
const ident = new RegExp(`(?:--|-?${nameStart})${nameChar}*`, "y");
const hash = new RegExp(`#${nameChar}+`, "y");
const string = /"(?:\\(?:\r\n|[^])|[^"\\\r\n\f])*"|'(?:\\(?:\r\n|[^])|[^'\\\r\n\f])*'/y;
const whitespace = /[ \n\r\t\f]+/y;

export function decode(text: string): string {
  return text.replace(/\\(?:([\da-f]{1,6})(?:\r\n|[ \t\r\n\f])?|(\r\n|[^]))/gi, (_, hex: string, char: string) => {
    if (!hex) return /^[\r\n\f]/.test(char) ? "" : char;
    const code = Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "�";
  });
}

export function tokenize(source: string): Token[] {
  let offset = 0;
  function match(pattern: RegExp): string | undefined {
    pattern.lastIndex = offset;
    const text = pattern.exec(source)?.[0];
    if (text) offset += text.length;
    return text;
  }

  function read(close?: string, opening = 0): Token[] {
    const tokens: Token[] = [];
    let gap = false;
    while (offset < source.length) {
      if (match(whitespace)) {
        gap = true;
        continue;
      }
      const start = offset;
      if (source.startsWith("/*", offset)) {
        const end = source.indexOf("*/", offset + 2);
        if (end < 0) throw new SyntaxErrorAt({ start, end: source.length });
        offset = end + 2;
        continue;
      }
      const char = source[offset];
      if (char === close) {
        offset++;
        return tokens;
      }
      let token: Omit<Token, keyof Range | "gap">;
      const digits = match(number);
      if (digits) {
        const unit = source[offset] === "%" ? source[offset++] : match(ident);
        token = unit ? { kind: "dimension", text: digits, value: Number(digits), unit: decode(unit).toLowerCase() }
          : { kind: "number", text: digits, value: Number(digits) };
      } else if (char === '"' || char === "'") {
        const quoted = match(string);
        if (!quoted) throw new SyntaxErrorAt({ start, end: start + 1 });
        token = { kind: "string", text: decode(quoted.slice(1, -1)) };
      } else {
        const word = match(ident);
        const label = word ? undefined : match(hash);
        if (word && source[offset] === "(") {
          offset++;
          token = { kind: "group", text: decode(word), children: read(")", offset - 1) };
        } else if (word) {
          token = { kind: "ident", text: decode(word) };
        } else if (label) {
          token = { kind: "hash", text: decode(label) };
        } else {
          offset++;
          const closing = { "(": ")", "[": "]", "{": "}" }[char];
          if (closing) token = { kind: "group", text: char, children: read(closing, start) };
          else {
            if ([")", "]", "}"].includes(char)) throw new SyntaxErrorAt({ start, end: offset });
            token = { kind: "punct", text: char };
          }
        }
      }
      tokens.push({ ...token, start, end: offset, gap });
      gap = false;
    }
    if (close) throw new SyntaxErrorAt({ start: opening, end: source.length });
    return tokens;
  }
  return read();
}

export function split(tokens: readonly Token[], separator: string): Token[][] {
  const groups: Token[][] = [[]];
  for (const token of tokens) {
    if (token.kind === "punct" && token.text === separator) groups.push([]);
    else groups.at(-1)!.push(token);
  }
  return groups;
}

export function rangeOf(tokens: readonly Token[], fallback: Range): Range {
  return tokens.length ? { start: tokens[0].start, end: tokens.at(-1)!.end } : fallback;
}

export interface Rule {
  head: Token[];
  body?: Token[];
  range: Range;
}

export function rules(tokens: Token[]): Rule[] {
  const result: Rule[] = [];
  let head: Token[] = [];
  for (const token of tokens) {
    if (token.kind === "punct" && token.text === ";") {
      if (head.length) result.push({ head, range: rangeOf(head, token) });
      head = [];
    } else if (token.kind === "group" && token.text === "{") {
      result.push({ head, body: token.children!, range: { start: head[0]?.start ?? token.start, end: token.end } });
      head = [];
    } else {
      head.push(token);
    }
  }
  if (head.length) result.push({ head, range: rangeOf(head, head[0]) });
  return result;
}

export function position(source: string, offset: number): { line: number; column: number } {
  const lines = source.slice(0, offset).split(/\r\n|[\r\n\f]/);
  return { line: lines.length, column: lines.at(-1)!.length + 1 };
}
