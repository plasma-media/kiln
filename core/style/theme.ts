/**
 * Themes: `[data-theme="name"] { --token: value }`. A theme replaces the tokens it declares, on the
 * element with the attribute and below it; the others stay those of the themes above and of `:root`.
 * A token which may differ between themes is "themed" and stays a reference in the styles; every
 * other one is inlined as before.
 */
import { keyword, matches } from "./grammar.ts";
import { display } from "./normalize.ts";
import { split, type Range, type Rule, type Token } from "./syntax.ts";

/** What a theme gives one themed token: a colour, or the value another themed token has there. */
export type ThemeValue = { color: string } | { ref: string };

export interface CssThemes {
  /** Themed tokens with their values under no theme; empty when no token differs. */
  tokens: { name: string; color: string }[];
  /** Every declared theme, with the themed tokens it declares. */
  themes: Record<string, Record<string, ThemeValue>>;
}

export interface ThemeSelector { root: boolean; names: string[] }

/** The name in `[data-theme="name"]`, or undefined when the token is something else. */
function themeName(token: Token): string | undefined {
  if (token.kind !== "group" || token.text !== "[") return;
  const [attribute, equals, value, ...rest] = token.children!;
  if (rest.length || attribute?.kind !== "ident" || attribute.text !== "data-theme" || equals?.text !== "=" ||
    !value || (value.kind !== "string" && value.kind !== "ident") || !value.text) return;
  return value.text;
}

/** `[data-theme="a"]`, or a list of it with `:root`; undefined for every other selector. */
export function themeSelector(rule: Rule): ThemeSelector | undefined {
  const result: ThemeSelector = { root: false, names: [] };
  for (const part of split(rule.head, ",")) {
    if (part.length === 2 && part[0].text === ":" && keyword(part[1]) === "root" && !part[1].gap) result.root = true;
    else {
      const name = part.length === 1 ? themeName(part[0]) : undefined;
      if (name === undefined) return;
      result.names.push(name);
    }
  }
  return result.names.length ? result : undefined;
}

/** Whether `data-theme` is written anywhere in the tokens: such a selector is not a plain class. */
export function mentionsTheme(tokens: Token[]): boolean {
  return tokens.some(token => token.kind === "ident" && token.text === "data-theme" ||
    Boolean(token.children && mentionsTheme(token.children)));
}

export interface ThemeDeclaration<Source> {
  theme: string;
  token: string;
  value: Token[];
  source: Source;
  range: Range;
}

export interface ThemeProblem<Source> {
  code: "KCSS0002" | "KCSS0006" | "KCSS0009" | "KCSS0029" | "KCSS0030";
  args: Record<string, string>;
  source: Source;
  range: Range;
}

const globalWords = ["initial", "inherit", "unset", "revert", "revert-layer", "currentcolor"];
const isColor = (tokens: Token[] | undefined) => tokens?.length === 1 &&
  !globalWords.includes(keyword(tokens[0]) ?? "") && matches("<color>", tokens);

/** A colour of CSS which no value of Kiln takes: a name such as `red`, `hsl()`, `oklch()`. */
const isUnreadColor = (tokens: Token[] | undefined) => tokens?.length === 1 && !isColor(tokens) &&
  (tokens[0].kind === "ident" ? !globalWords.includes(keyword(tokens[0])!) && keyword(tokens[0]) !== "none"
    : /^(hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|rgba?)$/.test(keyword(tokens[0]) ?? ""));

/** `var(--name)` or `var(--name, …)`: the name. */
export function varName(token: Token): string | undefined {
  if (keyword(token) !== "var" || !token.children) return;
  const [name] = token.children;
  return name?.kind === "ident" && name.text.startsWith("--") ? name.text : undefined;
}

/** The names of `var()` written in the value itself, at any depth. */
function references(tokens: Token[]): string[] {
  return tokens.flatMap(token => {
    const name = varName(token);
    return [...(name ? [name] : []), ...references(token.children ?? [])];
  });
}

/**
 * Decides which tokens are themed and what each theme gives them.
 * `values` are the tokens of `:root` and the token file; null has no value there.
 */
export function collectThemes<Source>(
  declarations: ThemeDeclaration<Source>[],
  names: string[],
  values: ReadonlyMap<string, Token[] | null>,
): { themes: CssThemes; problems: ThemeProblem<Source>[] } {
  const problems: ThemeProblem<Source>[] = [];
  const problem = (code: ThemeProblem<Source>["code"], args: Record<string, string>, at: ThemeDeclaration<Source>) =>
    problems.push({ code, args, source: at.source, range: at.range });

  /** The value of a token where `:root` declares it: every reference is replaced. */
  function computed(tokens: Token[], chain: string[]): Token[] | undefined {
    const result: Token[] = [];
    for (const token of tokens) {
      const name = varName(token);
      if (name) {
        if (chain.includes(name) || !values.has(name)) return;
        const replacement = values.get(name) ?? token.children!.slice(2);
        const inner = replacement.length ? computed(replacement, [...chain, name]) : undefined;
        if (!inner) return;
        result.push(...inner.map((part, index) => index ? part : { ...part, gap: token.gap }));
      } else if (token.children) {
        const children = computed(token.children, chain);
        if (!children) return;
        result.push({ ...token, children });
      } else result.push(token);
    }
    return result;
  }
  const rootValue = (name: string) => {
    const value = values.get(name);
    return value ? computed(value, [name]) : undefined;
  };

  // The last declaration of a token in a theme wins, as for `:root`.
  const themes = new Map<string, Map<string, ThemeDeclaration<Source>>>(names.map(name => [name, new Map()]));
  for (const declaration of declarations) themes.get(declaration.theme)!.set(declaration.token, declaration);

  interface Entry { declaration: ThemeDeclaration<Source>; ref?: string; value?: Token[] }
  const entries: Entry[] = [];
  for (const theme of themes.values()) {
    for (const declaration of theme.values()) {
      if (!values.get(declaration.token)) {
        problem("KCSS0006", { token: declaration.token }, declaration);
        continue;
      }
      const missing = references(declaration.value).find(name => !values.has(name));
      if (missing) {
        problem("KCSS0006", { token: missing }, declaration);
        continue;
      }
      // `var(--x)` alone takes what the element has, from this theme or from above.
      const [only] = declaration.value;
      const ref = declaration.value.length === 1 ? varName(only) : undefined;
      if (ref && values.get(ref)) entries.push({ declaration, ref });
      else {
        const value = computed(declaration.value, []);
        if (value) entries.push({ declaration, value });
        else problem("KCSS0009", { token: declaration.token }, declaration);
      }
    }
    // References of one theme to itself would never end.
    for (const declaration of theme.values()) {
      const seen = new Set<string>();
      let current: string | undefined = declaration.token;
      while (current) {
        if (seen.has(current)) {
          if (current === declaration.token) problem("KCSS0009", { token: current }, declaration);
          break;
        }
        seen.add(current);
        const next: Token[] | undefined = theme.get(current)?.value;
        current = next?.length === 1 ? varName(next[0]) : undefined;
      }
    }
  }

  const rootText = new Map<string, string>();
  const textOf = (name: string) => {
    let text = rootText.get(name);
    if (text === undefined) rootText.set(name, text = display(rootValue(name) ?? []));
    return text;
  };
  const themed = new Set<string>();
  for (let grew = true; grew;) {
    grew = false;
    for (const { declaration, ref, value } of entries) {
      const name = declaration.token;
      if (themed.has(name)) continue;
      const differs = ref ? themed.has(ref) || textOf(ref) !== textOf(name) : display(value!) !== textOf(name);
      if (differs) {
        themed.add(name);
        grew = true;
      }
    }
  }

  const themeValues: CssThemes["themes"] = Object.fromEntries(names.map(name => [name, Object.create(null)]));
  for (const { declaration, ref, value } of entries) {
    const { token, theme } = declaration;
    // A part of a value which depends on the theme cannot be computed ahead.
    const partial = ref ? undefined : references(declaration.value).find(name => themed.has(name));
    if (partial) {
      problem("KCSS0030", { token: partial }, declaration);
      continue;
    }
    if (!themed.has(token)) continue;
    const given = ref ? rootValue(ref) : value;
    if (isColor(rootValue(token)) && isUnreadColor(given)) {
      problem("KCSS0002", { property: token, value: display(given!) }, declaration);
      continue;
    }
    if (!isColor(rootValue(token)) || !isColor(given)) {
      problem("KCSS0029", { token, theme }, declaration);
      continue;
    }
    themeValues[theme][token] = ref && themed.has(ref) ? { ref } : { color: display(given!) };
  }
  return {
    themes: { tokens: [...themed].sort().map(name => ({ name, color: textOf(name) })), themes: themeValues },
    problems,
  };
}

/**
 * What reaches the output: the themes some element can take, and the themed tokens some declaration
 * of the project refers to, directly or through a theme.
 */
export function outputThemes(themes: CssThemes | undefined, names: ReadonlySet<string>, declared: Iterable<string>): CssThemes | undefined {
  if (!themes) return;
  const used = new Set<string>();
  for (const css of declared) for (const match of css.matchAll(/var\((--[^),\s]+)\)/g)) used.add(match[1]);
  const chosen = Object.entries(themes.themes).filter(([name]) => names.has(name));
  for (let grew = true; grew;) {
    grew = false;
    for (const [, values] of chosen) {
      for (const [token, value] of Object.entries(values)) {
        if (used.has(token) && "ref" in value && !used.has(value.ref)) { used.add(value.ref); grew = true; }
      }
    }
  }
  return {
    tokens: themes.tokens.filter(token => used.has(token.name)),
    themes: Object.fromEntries(chosen.map(([name, values]) =>
      [name, Object.fromEntries(Object.entries(values).filter(([token]) => used.has(token)))])),
  };
}
