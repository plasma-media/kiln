import { createHash } from "node:crypto";
import { catalog, cssSpecUrls, defaultTheme, diagnostics, dialect, properties } from "./spec.ts";
import { interpolable, keyword, matches, validBackground, withDeclaredFonts } from "./grammar.ts";
import { display, expand, measurements } from "./normalize.ts";
import { isInherited } from "./inherit.ts";
import { cascade, cssIrVersion, motion, presenceState, statePriority, usedFontFaces, type CssIr, type CssModule,
  type CssValue, type FontFaceRule, type Keyframes, type MediaCondition, type Selector, type StyleRule } from "./model.ts";
import { collectThemes, mentionsTheme, themeSelector, type ThemeDeclaration } from "./theme.ts";
import { position, rangeOf, rules, split, SyntaxErrorAt, tokenize, type Range, type Rule, type Token } from "./syntax.ts";

export { fontContentHeight } from "./font-metrics.ts";
export { cssSpecUrls, defaultTheme, position };
export { calculate } from "./calc.ts";
export { tokenize } from "./syntax.ts";
export { ancestorKey, cascade, cssIrVersion, exitDurationMs, motion, usedFontFaces } from "./model.ts";
export { outputThemes } from "./theme.ts";
export { declaredValues } from "./model.ts";
export type { CssThemes, ThemeValue } from "./theme.ts";
export type { CssIr, CssModule, CssValue, FontFaceRule, Keyframes, MediaCondition, Selector } from "./model.ts";
export { emitCss, emitCssWithMap } from "./emit.ts";
export { inheritedProperties, isInherited } from "./inherit.ts";
export { changeKinds, conditionChanges, type ChangeKind, type ChangeWorld } from "./change.ts";
export { catalog, catalogFile, dialect } from "./spec.ts";

type CssCode = Extract<keyof typeof diagnostics, `KCSS${string}`>;
export interface CssDiagnostic {
  code: CssCode;
  level: "error" | "warning";
  file: string;
  line: number;
  column: number;
  message: string;
  ru: string;
  args: Record<string, string>;
  span: Range & { file: string };
}

export function cssDiagnostic(code: CssCode, args: Record<string, string>, file: string, source: string, range: Range): CssDiagnostic {
  const entry = diagnostics[code];
  const render = (lang: "ru" | "en") => entry.message[lang].replace(/\{(\w+)\}/g, (_, name: string) => args[name]);
  return { code, args, file, level: entry.level as CssDiagnostic["level"], ...position(source, range.start),
    message: render("en"), ru: render("ru"), span: { file, ...range } };
}

export type Theme = Record<string, string | null>;
export function readTheme(source: string): Theme {
  const value = JSON.parse(source);
  if (value?.version !== 1 || !value.tokens || typeof value.tokens !== "object" || Array.isArray(value.tokens) ||
    Object.entries(value.tokens).some(([name, content]) => !name.startsWith("--") ||
      !matches("<custom-token-name>", tokenize(name)) || (content !== null && typeof content !== "string"))) {
    throw new Error("Expected a version 1 token file.");
  }
  for (const content of Object.values(value.tokens)) {
    if (typeof content === "string" && !tokenize(content).length) throw new Error("Empty CSS token value.");
  }
  return value.tokens;
}

export interface CssInput { file: string; source: string }

function scoped(file: string, name: string, prefix: "c" | "a"): string {
  return `kiln_${prefix}_${createHash("sha256").update(JSON.stringify([file, name])).digest("hex").slice(0, 24)}`;
}

function declarations(body: Token[]) {
  return split(body, ";").filter(part => part.length).map(part => ({
    name: part[0], colon: part[1], value: part.slice(2), range: rangeOf(part, part[0]),
  }));
}

function important(tokens: Token[]): Range | undefined {
  const index = tokens.findIndex((token, index) => token.kind === "punct" && token.text === "!" &&
    keyword(tokens[index + 1]) === "important");
  if (index !== -1) return { start: tokens[index].start, end: tokens[index + 1].end };
}

const rootSelector = (rule: Rule) => rule.head.length === 2 && rule.head[0].text === ":" &&
  keyword(rule.head[1]) === "root" && !rule.head[1].gap;

const isFontFaceRule = (rule: Rule) => rule.head.length >= 2 && rule.head[0].text === "@" && keyword(rule.head[1]) === "font-face";
const fontDisplayValues = new Set(["auto", "block", "swap", "fallback", "optional"]);
const genericNames = new Set(["sans-serif", "serif", "monospace", "cursive", "fantasy", "system-ui", "ui-sans-serif", "ui-serif", "ui-monospace"]);

export interface CompileCssOptions {
  resolveFont?: (cssFile: string, url: string) => { file: string; exists: boolean; contentHash?: string; contentHeight?: number } | null;
}

export function compileCss(inputs: CssInput[], theme: Theme = {}, options: CompileCssOptions = {}): { ir: CssIr; diagnostics: CssDiagnostic[] } {
  const diagnostics: CssDiagnostic[] = [];
  const emit = (input: CssInput, code: CssCode, args: Record<string, string>, range: Range) =>
    diagnostics.push(cssDiagnostic(code, args, input.file, input.source, range));
  const tokenValues = new Map(Object.entries(theme).map(([name, content]) =>
    [name, content === null ? null : tokenize(content)]));
  const sheets = inputs.map(input => {
    try {
      return { input, sheet: rules(tokenize(input.source)) };
    } catch (error) {
      if (!(error instanceof SyntaxErrorAt)) throw error;
      emit(input, "KCSS0012", {}, error.range);
      return { input, sheet: [] };
    }
  });
  const themeNames = new Set<string>();
  const themeDeclarations: ThemeDeclaration<CssInput>[] = [];
  /** `:root` rules, then theme blocks: a theme may declare a token which a later file puts in `:root`. */
  for (const { input, sheet } of sheets) {
    for (const rule of sheet.filter(rule => rootSelector(rule) || themeSelector(rule))) {
      const theme = themeSelector(rule);
      for (const name of theme?.names ?? []) themeNames.add(name);
      if (!rule.body) {
        emit(input, "KCSS0012", {}, rule.range);
        continue;
      }
      for (const { name, colon, value, range } of declarations(rule.body)) {
        const priority = important(value);
        if (priority) emit(input, "KCSS0005", {}, priority);
        else if (name.kind !== "ident" || !name.text.startsWith("--") || name.text.length <= 2) {
          if (theme) emit(input, "KCSS0028", { property: name.text }, name);
          else emit(input, "KCSS0001", { property: name.text }, name);
        } else if (colon?.text !== ":" || !value.length || value.some(token => token.text === "!" || token.text === "{")) {
          emit(input, "KCSS0012", {}, range);
        } else {
          if (!theme || theme.root) tokenValues.set(name.text, value);
          for (const themeName of theme?.names ?? []) {
            themeDeclarations.push({ theme: themeName, token: name.text, value, source: input, range });
          }
        }
      }
    }
  }
  const collected = themeNames.size ? collectThemes(themeDeclarations, [...themeNames], tokenValues) : undefined;
  for (const { code, args, source, range } of collected?.problems ?? []) emit(source, code, args, range);
  const themed = new Set(collected?.themes.tokens.map(token => token.name));

  // Pass 1b: collect top-level @font-face declarations across all CSS modules.
  const declaredFonts = new Set<string>();
  const fontFaceByKey = new Map<string, { file: string; src: string }>();
  const moduleFontFaces = new Map<string, FontFaceRule[]>();
  for (const { input, sheet } of sheets) {
    const list: FontFaceRule[] = [];
    for (const rule of sheet.filter(isFontFaceRule)) {
      if (!rule.body || rule.head.length !== 2) {
        emit(input, "KCSS0007", { rule: "@font-face" }, rangeOf(rule.head, rule.range));
        continue;
      }
      let family: string | undefined;
      let srcUrl: string | undefined;
      let srcFormat: "truetype" | "opentype" | undefined;
      let srcRange: Range = rule.range;
      let weight = 400;
      let style: "normal" | "italic" = "normal";
      let displayVal: string | undefined;
      let ok = true;
      for (const { name, colon, value, range } of declarations(rule.body)) {
        if (name.kind !== "ident" || colon?.kind !== "punct" || colon.text !== ":" || !value.length) {
          emit(input, "KCSS0012", {}, range);
          ok = false;
          continue;
        }
        const desc = keyword(name)!;
        const priority = important(value);
        if (priority) {
          emit(input, "KCSS0005", {}, priority);
          ok = false;
          continue;
        }
        const rangeValue = rangeOf(value, range);
        const rawText = input.source.slice(rangeValue.start, rangeValue.end);
        if (desc === "font-family") {
          if (value.length !== 1 || (value[0].kind !== "string" && value[0].kind !== "ident") ||
              !value[0].text.trim() || genericNames.has(value[0].text.trim().toLowerCase())) {
            emit(input, "KCSS0002", { property: desc, value: rawText }, rangeValue);
            ok = false;
          } else {
            family = value[0].text.trim();
          }
        } else if (desc === "src") {
          srcRange = rangeValue;
          if (value.length < 1 || value.length > 2 || value[0].kind !== "group" || keyword(value[0]) !== "url") {
            emit(input, "KCSS0002", { property: desc, value: `${rawText} (use a single local url() to a .ttf or .otf file)` }, rangeValue);
            ok = false;
            continue;
          }
          const urlChildren = value[0].children ?? [];
          const urlStr = urlChildren.length === 1 && urlChildren[0].kind === "string"
            ? urlChildren[0].text.trim()
            : input.source.slice(value[0].start + 4, value[0].end - 1).trim();
          if (!urlStr || /^(?:https?:|data:|\/\/|\/)/i.test(urlStr)) {
            emit(input, "KCSS0002", { property: desc, value: `${rawText} (external URLs are unsupported; use a relative .ttf or .otf file)` }, rangeValue);
            ok = false;
            continue;
          }
          const lower = urlStr.split(/[?#]/)[0].toLowerCase();
          if (lower.endsWith(".woff2") || lower.endsWith(".woff")) {
            emit(input, "KCSS0002", { property: desc, value: `${rawText} (woff/woff2 is unsupported; use .ttf or .otf)` }, rangeValue);
            ok = false;
            continue;
          }
          if (!lower.endsWith(".ttf") && !lower.endsWith(".otf")) {
            emit(input, "KCSS0002", { property: desc, value: `${rawText} (only .ttf and .otf fonts are supported)` }, rangeValue);
            ok = false;
            continue;
          }
          const inferredFormat = lower.endsWith(".otf") ? "opentype" : "truetype";
          if (value.length === 2) {
            const fmtTok = value[1];
            const fmtStr = fmtTok.kind === "group" && keyword(fmtTok) === "format" && fmtTok.children?.length === 1 &&
              (fmtTok.children[0].kind === "string" || fmtTok.children[0].kind === "ident")
              ? fmtTok.children[0].text.trim().toLowerCase() : "";
            if (fmtStr !== "truetype" && fmtStr !== "opentype") {
              emit(input, "KCSS0002", { property: desc, value: `${rawText} (only format("truetype") or format("opentype") is supported)` }, fmtTok);
              ok = false;
              continue;
            }
            srcFormat = fmtStr;
          } else {
            srcFormat = inferredFormat;
          }
          srcUrl = urlStr;
        } else if (desc === "font-weight") {
          if (value.length !== 1) {
            emit(input, "KCSS0002", { property: desc, value: rawText }, rangeValue);
            ok = false;
          } else if (value[0].kind === "ident" && keyword(value[0]) === "normal") {
            weight = 400;
          } else if (value[0].kind === "ident" && keyword(value[0]) === "bold") {
            weight = 700;
          } else if (value[0].kind === "number" && value[0].value! >= 1 && value[0].value! <= 1000 && Number.isInteger(value[0].value)) {
            weight = value[0].value!;
          } else {
            emit(input, "KCSS0002", { property: desc, value: rawText }, rangeValue);
            ok = false;
          }
        } else if (desc === "font-style") {
          const w = value.length === 1 ? keyword(value[0]) : undefined;
          if (w === "normal" || w === "italic") style = w;
          else {
            emit(input, "KCSS0002", { property: desc, value: rawText }, rangeValue);
            ok = false;
          }
        } else if (desc === "font-display") {
          const w = value.length === 1 ? keyword(value[0]) : undefined;
          if (w && fontDisplayValues.has(w)) displayVal = w;
          else {
            emit(input, "KCSS0002", { property: desc, value: rawText }, rangeValue);
            ok = false;
          }
        } else {
          emit(input, "KCSS0001", { property: desc }, name);
          ok = false;
        }
      }
      if (!ok || !family || !srcUrl || !srcFormat) {
        if (ok && (!family || !srcUrl)) emit(input, "KCSS0007", { rule: "@font-face" }, rule.range);
        continue;
      }
      const resolved = options.resolveFont ? options.resolveFont(input.file, srcUrl) : null;
      if (resolved && !resolved.exists) {
        emit(input, "KCSS0002", { property: "src", value: `${srcUrl} (font file not found)` }, srcRange);
        continue;
      }
      const resolvedId = resolved?.file ?? srcUrl;
      const key = `${family.toLowerCase()}|${weight}|${style}`;
      const existing = fontFaceByKey.get(key);
      if (existing && existing.file !== resolvedId) {
        emit(input, "KCSS0002", { property: "src", value: `${srcUrl} (conflicts with ${existing.src} for ${family} ${weight} ${style})` }, srcRange);
        continue;
      }
      fontFaceByKey.set(key, { file: resolvedId, src: srcUrl });
      declaredFonts.add(family.toLowerCase());
      const ext = srcFormat === "opentype" ? ".otf" : ".ttf";
      const hash = (resolved?.contentHash ?? createHash("sha256").update(JSON.stringify([input.file, srcUrl])).digest("hex")).slice(0, 16);
      list.push({
        family,
        src: srcUrl,
        ...(resolved?.file ? { file: resolved.file } : {}),
        assetName: `font_${hash}${ext}`,
        format: srcFormat,
        weight,
        style,
        ...(displayVal ? { display: displayVal } : {}),
        ...(resolved?.contentHeight ? { contentHeight: resolved.contentHeight } : {}),
        span: rule.range,
      });
    }
    if (list.length) moduleFontFaces.set(input.file, list);
  }

  const modules = withDeclaredFonts(declaredFonts, () => sheets.map(({ input, sheet }) => {
    const report = (code: CssCode, args: Record<string, string>, range: Range) => emit(input, code, args, range);
    const faces = moduleFontFaces.get(input.file);
    const module: CssModule = {
      file: input.file,
      classes: Object.create(null),
      rules: [],
      keyframes: [],
      ...(faces ? { fontFaces: faces } : {}),
    };
    const motionUses: CssValue[] = [];
    function resolve(tokens: Token[], refs: Set<string>, chain: string[] = [], origin?: Range,
      place: { inToken: boolean; within?: string } = { inToken: false }): Token[] | undefined {
      const result: Token[] = [];
      for (const token of tokens) {
        const anchor = origin ?? token;
        if (keyword(token) === "var" && token.children) {
          const [name, ...fallback] = token.children;
          if (!name || name.kind !== "ident" || !name.text.startsWith("--") || (fallback.length && fallback[0].text !== ",")) {
            report("KCSS0012", {}, anchor);
            return;
          }
          if (!tokenValues.has(name.text)) {
            report("KCSS0006", { token: name.text }, anchor);
            return;
          }
          if (chain.includes(name.text)) {
            report("KCSS0009", { token: name.text }, anchor);
            return;
          }
          refs.add(name.text);
          const replacement = tokenValues.get(name.text) ?? fallback.slice(1);
          if (!replacement.length) {
            report("KCSS0006", { token: name.text }, anchor);
            return;
          }
          // A token is computed where `:root` declares it, so only the declaration's own reference follows the theme.
          const follows = !place.inToken && themed.has(name.text);
          // A fallback is written in the declaration itself and follows too.
          const inToken = place.inToken || Boolean(tokenValues.get(name.text));
          let resolved = resolve(replacement, refs, [...chain, name.text], anchor, { ...place, inToken });
          if (!resolved) return;
          if (follows) {
            // Only a whole colour can be replaced while the screen runs; a gradient takes whole colours.
            if (place.within && !/gradient$/.test(place.within) || resolved.length !== 1) {
              report("KCSS0030", { token: name.text }, anchor);
              return;
            }
            resolved = [{ ...resolved[0], themed: name.text }];
          }
          result.push(...resolved.map((part, index) => ({ ...part, start: anchor.start, end: anchor.end,
            gap: index === 0 ? token.gap : part.gap })));
        } else if (token.children) {
          const children = resolve(token.children, refs, chain, origin, { ...place, within: keyword(token) });
          if (!children) return;
          result.push({ ...token, ...(origin ? { start: origin.start, end: origin.end } : {}), children });
        } else {
          result.push(origin ? { ...token, start: origin.start, end: origin.end } : token);
        }
      }
      return result;
    }

    function readDeclarations(body: Token[], context: "normal" | "starting" | "keyframes" | "placeholder") {
      const entries = declarations(body);
      const output: Record<string, CssValue> = Object.create(null);
      const clamp = new Map<string, { value: string; range: Range }>();
      for (const { name, colon, value, range } of entries) {
        if (name.kind !== "ident" || colon?.kind !== "punct" || colon.text !== ":" || !value.length) {
          report("KCSS0012", {}, range);
          continue;
        }
        const property = keyword(name)!;
        const priority = important(value);
        if (priority) {
          report("KCSS0005", {}, priority);
          continue;
        }
        if (context === "placeholder" && property !== "color" && property !== "opacity") {
          report("KCSS0001", { property }, name);
          continue;
        }
        const isClamp = ["-webkit-box-orient", "-webkit-line-clamp"].includes(property)
          || (property === "display" && value.length === 1 && keyword(value[0]) === "-webkit-box");
        const spec = Object.hasOwn(catalog, property) ? catalog[property] : undefined;
        if (!spec && !isClamp) {
          report("KCSS0001", { property }, name);
          continue;
        }
        const refs = new Set<string>();
        const resolved = resolve(value, refs);
        if (!resolved) continue;
        const rangeValue = rangeOf(value, range);
        // The scrolling properties are narrow subsets of CSS: the message lists what is left.
        const invalid = () => {
          const value = input.source.slice(rangeValue.start, rangeValue.end);
          if (property.startsWith("scroll-snap-") || property === "scroll-behavior") report("KCSS0021", { property, value, allowed: spec!.grammar }, rangeValue);
          else report("KCSS0002", { property, value }, rangeValue);
        };
        if (isClamp && context === "normal") {
          const expected = property === "display" ? "-webkit-box" : property === "-webkit-box-orient" ? "vertical" : "<positive-integer>";
          if (matches(expected, resolved)) {
            clamp.set(property, { value: display(resolved), range: rangeValue });
            if (property === "display") delete output.display;
          } else invalid();
          continue;
        }
        if (context !== "normal" && context !== "placeholder" && !interpolable(property)) {
          report("KCSS0008", { property, reason: "discrete" }, name);
          continue;
        }
        if (!spec) continue;
        if (property === "display") clamp.delete(property);
        const walk = (tokens: Token[]): Token[] => tokens.flatMap(token => [token, ...walk(token.children ?? [])]);
        const unit = walk(resolved).find(token => token.unit && !spec.units.includes(token.unit));
        if (unit) {
          report("KCSS0003", { property, unit: unit.unit! }, unit);
          continue;
        }
        if (property === "transition" || property === "transition-property") {
          const target = split(resolved, ",").map(part => part[0]).find(token =>
            token?.kind === "ident" && keyword(token) !== "none" &&
            !dialect.cascade.globalValues.includes(keyword(token)!) && !interpolable(keyword(token)!));
          if (target) {
            report("KCSS0008", { property: keyword(target)!, reason: "discrete" }, target);
            continue;
          }
        }
        const global = resolved.length === 1 && resolved[0].kind === "ident" &&
          dialect.cascade.globalValues.includes(keyword(resolved[0])!);
        const word = resolved.length === 1 ? keyword(resolved[0]) : undefined;
        // What a native target cannot repeat: descendants overriding the ancestor, and a computed value of the parent.
        if (property === "visibility" && word === "visible") {
          report("KCSS0024", { property, value: word }, rangeValue);
          continue;
        }
        if (word === "inherit" && !(spec.expandsTo ?? [property]).every(isInherited)) {
          report("KCSS0025", { property }, rangeValue);
          continue;
        }
        if (!global && (!matches(spec.grammar, resolved) || (property === "background" && !validBackground(resolved)))) {
          invalid();
          continue;
        }
        if (spec.cost === "expensive") report("KCSS0011", { property }, name);
        for (const [longhand, css] of Object.entries(expand(property, spec, resolved))) {
          output[longhand] = { css, measurements: measurements(longhand, css, properties[longhand].grammar.includes("nonnegative-")),
            tokens: [...refs], cost: spec.cost === "expensive" ? "expensive" : "normal", span: range, position: position(input.source, range.start) };
        }
      }
      if (clamp.size && clamp.size !== 3) {
        const [property, part] = clamp.entries().next().value!;
        report("KCSS0002", { property, value: part.value }, part.range);
      }
      return { declarations: output, ...(clamp.size === 3 ? { maxLines: Number(clamp.get("-webkit-line-clamp")!.value) } : {}) };
    }

    /**
     * `.a:state .b`: the class of the ancestor, its state and the class of the element; a string says what is
     * wrong with another selector of more than one element; `undefined` is a selector of one element.
     */
    function descendantShape(part: Token[]): [string, string, string] | string | undefined {
      const has = (tokens: Token[]): boolean => tokens.some((token, i) =>
        keyword(token) === "has" && tokens[i - 1]?.text === ":" || has(token.children ?? []));
      if (has(part)) return ":has() is not supported (Samsung TV 2023 and older have none)";
      const combinator = part.find(token => token.kind === "punct" && [">", "+", "~"].includes(token.text));
      if (combinator) return `the combinator ${combinator.text} is not supported`;
      const compounds: Token[][] = [];
      for (const token of part) {
        // A space before a class or a tag starts the next element of the selector.
        const next = token.gap && (token.text === "." || token.text === "*" || token.kind === "ident") &&
          compounds.at(-1)?.at(-1)?.text !== ":";
        if (!compounds.length || next) compounds.push([]);
        compounds.at(-1)!.push(token);
      }
      if (compounds.length < 2) return;
      if (compounds.length > 2) return "only one ancestor is supported, not a chain";
      const [first, second] = compounds;
      const name = (tokens: Token[]) => tokens[0]?.text === "." && tokens[1]?.kind === "ident" && !tokens[1].gap
        ? tokens[1].text : undefined;
      const ancestor = name(first), child = name(second);
      if (!ancestor || !child) return "both sides are one class";
      if (first.length === 2) return "the ancestor needs a state";
      const state = first.length === 4 && first[2].text === ":" && !first[2].gap && first[3].kind === "ident" && !first[3].gap
        ? keyword(first[3])! : undefined;
      if (!state || !dialect.selectors.states.includes(state)) {
        return `the state of the ancestor is one of ${dialect.selectors.states.join(", ")}`;
      }
      if (second.length > 2) return "the element below takes no state and no pseudo-element";
      return [ancestor, state, child];
    }

    function selectors(head: Token[], fallback: Range, starting = false): Selector[] | undefined {
      const output: Selector[] = [];
      for (const part of split(head, ",")) {
        const [dot, name] = part;
        let state = "base";
        let pseudoElement: "placeholder" | undefined;
        const shape = descendantShape(part);
        if (shape) {
          const range = rangeOf(part, fallback);
          const selector = input.source.slice(range.start, range.end);
          if (typeof shape === "string" || starting) {
            report("KCSS0034", { selector, reason: typeof shape === "string" ? shape : "@starting-style takes the element's own selector" }, range);
            return;
          }
          const [ancestor, ancestorState, child] = shape;
          module.classes[ancestor] ??= scoped(input.file, ancestor, "c");
          module.classes[child] ??= scoped(input.file, child, "c");
          output.push({ className: child, scoped: module.classes[child], state: "base", specificity: [2, 1],
            ancestor: { className: ancestor, scoped: module.classes[ancestor], state: ancestorState } });
          continue;
        }
        let ok = dot?.text === "." && name?.kind === "ident" && !name.gap;
        if (ok && part.length === 2) {
          // .class
        } else if (ok && part.length === 4 && part[2].kind === "punct" && part[2].text === ":" && !part[2].gap &&
          part[3].kind === "ident" && !part[3].gap &&
          (dialect.selectors.states.includes(keyword(part[3])!) || keyword(part[3]) === presenceState)) {
          state = keyword(part[3])!;
        } else if (ok && !starting && part.length === 5 &&
          part[2].kind === "punct" && part[2].text === ":" && !part[2].gap &&
          part[3].kind === "punct" && part[3].text === ":" && !part[3].gap &&
          part[4].kind === "ident" && !part[4].gap && keyword(part[4]) === "placeholder") {
          pseudoElement = "placeholder";
        } else if (ok && !starting && part.length === 7 &&
          part[2].kind === "punct" && part[2].text === ":" && !part[2].gap &&
          part[3].kind === "ident" && !part[3].gap && dialect.selectors.states.includes(keyword(part[3])!) &&
          part[4].kind === "punct" && part[4].text === ":" && !part[4].gap &&
          part[5].kind === "punct" && part[5].text === ":" && !part[5].gap &&
          part[6].kind === "ident" && !part[6].gap && keyword(part[6]) === "placeholder") {
          state = keyword(part[3])!;
          pseudoElement = "placeholder";
        } else {
          ok = false;
        }
        if (!ok) {
          const range = rangeOf(part, fallback);
          report("KCSS0004", { selector: input.source.slice(range.start, range.end) }, range);
          return;
        }
        module.classes[name.text] ??= scoped(input.file, name.text, "c");
        output.push({
          className: name.text,
          scoped: module.classes[name.text],
          state,
          ...(pseudoElement ? { pseudoElement } : {}),
          specificity: [1, state !== "base" ? 1 : 0],
        });
      }
      if (output.some(s => s.pseudoElement) && output.some(s => !s.pseudoElement)) {
        const range = rangeOf(head, fallback);
        report("KCSS0004", { selector: input.source.slice(range.start, range.end) }, range);
        return;
      }
      return output;
    }

    function mediaConditions(head: Token[], range: Range): MediaCondition[] | undefined {
      const output: MediaCondition[] = [];
      for (let index = 0; index < head.length; index += 2) {
        const group = head[index];
        const [feature, colon, ...value] = group.children ?? [];
        const name = keyword(feature) ?? display([group]);
        const features = dialect.media.features as Record<string, string>;
        if (group.text !== "(" || feature?.kind !== "ident" || colon?.text !== ":" || !Object.hasOwn(features, name) ||
          !matches(features[name], value) || (index + 1 < head.length && (keyword(head[index + 1]) !== "and" || index + 2 === head.length))) {
          report("KCSS0007", { rule: name }, feature ?? group);
          return;
        }
        output.push({ feature: name, value: display(value) });
      }
      if (output.length) return output;
      report("KCSS0007", { rule: "@media" }, range);
    }

    function keyframes(rule: Rule) {
      const name = rule.head[2];
      if (rule.head.length !== 3 || !matches("<keyframes-name>", [name])) {
        report("KCSS0007", { rule: "@keyframes" }, name ?? rule.range);
        return;
      }
      const frames = new Map<number, Record<string, CssValue>>();
      for (const step of rules(rule.body!)) {
        const offsets = split(step.head, ",").map(list => {
          const point = list[0];
          if (list.length !== 1) return NaN;
          if (keyword(point) === "from") return 0;
          if (keyword(point) === "to") return 100;
          return point.unit === "%" ? point.value! : NaN;
        });
        if (!step.body || offsets.some(offset => !(offset >= 0 && offset <= 100))) {
          report("KCSS0007", { rule: "@keyframes" }, rangeOf(step.head, step.range));
          continue;
        }
        const { declarations } = readDeclarations(step.body, "keyframes");
        for (const offset of offsets) frames.set(offset, { ...frames.get(offset), ...declarations });
      }
      const definition: Keyframes = { name: name.text, scoped: scoped(input.file, name.text, "a"),
        frames: [...frames].sort(([a], [b]) => a - b).map(([offset, declarations]) => ({ offset, declarations })),
        span: rule.range };
      const previous = module.keyframes.findIndex(item => item.name === name.text);
      if (previous === -1) module.keyframes.push(definition);
      else module.keyframes[previous] = definition;
    }

    function visit(sheet: Rule[], media: MediaCondition[] = [], starting = false, top = true) {
      for (const rule of sheet) {
        const [first, second, ...rest] = rule.head;
        if ((rootSelector(rule) || themeSelector(rule)) && top) continue;
        // A theme is chosen by the element alone: nothing may narrow it.
        if (mentionsTheme(rule.head) || first?.text === "@" && keyword(second) === "supports" && rule.body && mentionsTheme(rule.body)) {
          const range = rangeOf(rule.head, rule.range);
          report("KCSS0031", { selector: input.source.slice(range.start, range.end) }, range);
          continue;
        }
        if (isFontFaceRule(rule) && top) continue;
        if (first?.text === "@") {
          const at = keyword(second);
          if (rule.body && at === "media" && top) {
            const conditions = mediaConditions(rest, rule.range);
            if (conditions) visit(rules(rule.body), conditions, false, false);
          } else if (rule.body && at === "starting-style" && !starting && rest.length === 0) {
            visit(rules(rule.body), media, true, false);
          } else if (rule.body && at === "keyframes" && top) {
            keyframes(rule);
          } else {
            report("KCSS0007", { rule: `@${second?.text ?? ""}` }, rangeOf(rule.head, rule.range));
          }
          continue;
        }
        if (!rule.body) {
          report("KCSS0012", {}, rule.range);
          continue;
        }
        const selected = selectors(rule.head, rule.range, starting);
        if (!selected) continue;
        const isPlaceholder = selected.some(s => s.pseudoElement === "placeholder");
        const normalized = readDeclarations(rule.body, isPlaceholder ? "placeholder" : starting ? "starting" : "normal");
        const style: StyleRule = { selectors: selected, ...normalized, media, phase: starting ? "starting" : "normal",
          sourceOrder: module.rules.length, span: rule.range };
        module.rules.push(style);
        const animation = normalized.declarations["animation-name"];
        if (animation && !dialect.cascade.globalValues.includes(animation.css)) {
          motionUses.push(animation);
        }
      }
    }
    visit(sheet);
    const keyframeIds = new Map(module.keyframes.map(frame => [frame.name, frame.scoped]));
    for (const use of motionUses) {
      const names = split(tokenize(use.css), ",").map(tokens => tokens[0].text);
      if (names.some(name => name !== "none" && !keyframeIds.has(name))) {
        report("KCSS0008", { property: "animation-name", reason: "unknown-keyframes" }, use.span);
      }
      use.animationNames = names.map(name => keyframeIds.get(name) ?? null);
    }
    for (const rule of module.rules) {
      if (!Object.keys(rule.declarations).some(name => /^(?:transition|animation)-/.test(name))) continue;
      rule.motion = motion(rule.declarations, module.keyframes);
    }
    const leavingClasses = new Map<string, Range>();
    for (const rule of module.rules) {
      for (const selector of rule.selectors) {
        if (selector.state === presenceState && !leavingClasses.has(selector.className)) {
          leavingClasses.set(selector.className, rule.span);
        }
      }
    }
    for (const [className, fallbackSpan] of leavingClasses) {
      const contexts: { classes: string[]; leaving: true; width?: number; height?: number }[] = [
        { classes: [className], leaving: true },
      ];
      for (const rule of module.rules) {
        if (!rule.media.length || !rule.selectors.some(s => s.className === className &&
          (s.state === "base" || s.state === presenceState))) continue;
        if (rule.media.some(m => m.feature === "prefers-reduced-motion" && m.value === "reduce")) continue;
        const context: { classes: string[]; leaving: true; width?: number; height?: number } = {
          classes: [className], leaving: true,
        };
        for (const m of rule.media) {
          if (m.feature.endsWith("width")) context.width = Number.parseFloat(m.value);
          else if (m.feature.endsWith("height")) context.height = Number.parseFloat(m.value);
        }
        contexts.push(context);
      }
      const reported = new Set<string>();
      for (const context of contexts) {
        const computed = cascade(module, context);
        if (!motion(computed, module.keyframes).animations.some(animation => animation.iterations === "infinite")) continue;
        const span = computed["animation-iteration-count"]?.span ?? fallbackSpan;
        const key = `${span.start}:${span.end}`;
        if (reported.has(key)) continue;
        reported.add(key);
        report("KCSS0008", { property: "animation-iteration-count", reason: "infinite-leaving" }, span);
      }
    }
    return module;
  }));
  return { ir: { version: cssIrVersion, statePriority, modules, ...(collected ? { themes: collected.themes } : {}) }, diagnostics };
}
