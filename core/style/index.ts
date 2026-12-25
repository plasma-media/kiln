import { createHash } from "node:crypto";
import { catalog, cssSpecUrls, defaultTheme, diagnostics, dialect, properties } from "./spec.ts";
import { interpolable, keyword, matches, validBackground } from "./grammar.ts";
import { display, expand, measurements } from "./normalize.ts";
import { isInherited } from "./inherit.ts";
import { cascade, cssIrVersion, motion, presenceState, statePriority, type CssIr, type CssModule,
  type CssValue, type Keyframes, type MediaCondition, type Selector, type StyleRule } from "./model.ts";
import { position, rangeOf, rules, split, SyntaxErrorAt, tokenize, type Range, type Rule, type Token } from "./syntax.ts";

export { cssSpecUrls, defaultTheme, position };
export { cascade, cssIrVersion, exitDurationMs, motion } from "./model.ts";
export type { CssIr, CssModule, CssValue, Keyframes, MediaCondition } from "./model.ts";
export { emitCss, emitCssWithMap } from "./emit.ts";
export { inheritedProperties, isInherited } from "./inherit.ts";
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

export function compileCss(inputs: CssInput[], theme: Theme = {}): { ir: CssIr; diagnostics: CssDiagnostic[] } {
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
  for (const { input, sheet } of sheets) {
    for (const rule of sheet.filter(rootSelector)) {
      if (!rule.body) {
        emit(input, "KCSS0012", {}, rule.range);
        continue;
      }
      for (const { name, colon, value, range } of declarations(rule.body)) {
        const priority = important(value);
        if (priority) emit(input, "KCSS0005", {}, priority);
        else if (name.kind !== "ident" || !name.text.startsWith("--") || name.text.length <= 2) {
          emit(input, "KCSS0001", { property: name.text }, name);
        } else if (colon?.text !== ":" || !value.length || value.some(token => token.text === "!" || token.text === "{")) {
          emit(input, "KCSS0012", {}, range);
        } else {
          tokenValues.set(name.text, value);
        }
      }
    }
  }

  const modules = sheets.map(({ input, sheet }) => {
    const report = (code: CssCode, args: Record<string, string>, range: Range) => emit(input, code, args, range);
    const module: CssModule = { file: input.file, classes: Object.create(null), rules: [], keyframes: [] };
    const motionUses: CssValue[] = [];
    function resolve(tokens: Token[], refs: Set<string>, chain: string[] = [], origin?: Range): Token[] | undefined {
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
          const resolved = resolve(replacement, refs, [...chain, name.text], anchor);
          if (!resolved) return;
          result.push(...resolved.map((part, index) => ({ ...part, start: anchor.start, end: anchor.end,
            gap: index === 0 ? token.gap : part.gap })));
        } else if (token.children) {
          const children = resolve(token.children, refs, chain, origin);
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

    function selectors(head: Token[], fallback: Range, starting = false): Selector[] | undefined {
      const output: Selector[] = [];
      for (const part of split(head, ",")) {
        const [dot, name] = part;
        let state = "base";
        let pseudoElement: "placeholder" | undefined;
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
        if (rootSelector(rule) && top) continue;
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
  });
  return { ir: { version: cssIrVersion, statePriority, modules }, diagnostics };
}
