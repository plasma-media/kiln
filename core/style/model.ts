import { dialect, properties } from "./spec.ts";
import { tokenize, split, type Range } from "./syntax.ts";
import { display, type Measurement } from "./normalize.ts";

export const cssIrVersion = 1;
export const statePriority = [...dialect.cascade.statePriority];
export const presenceState = dialect.selectors.presenceState;

export interface CssValue {
  css: string;
  measurements: Measurement[];
  tokens: string[];
  position: { line: number; column: number };
  animationNames?: (string | null)[];
  cost: "normal" | "expensive";
  span: Range;
}

export interface Selector {
  className: string;
  scoped: string;
  state: string;
  pseudoElement?: "placeholder";
  specificity: [number, number];
}

export interface StyleRule {
  selectors: Selector[];
  declarations: Record<string, CssValue>;
  phase: "normal" | "starting";
  media: MediaCondition[];
  sourceOrder: number;
  maxLines?: number;
  motion?: { transitions: Transition[]; animations: Animation[] };
  span: Range;
}

export interface MediaCondition {
  feature: string;
  value: string;
}

export interface Keyframes {
  name: string;
  scoped: string;
  frames: { offset: number; declarations: Record<string, CssValue> }[];
  span: Range;
}

export interface CssModule {
  file: string;
  classes: Record<string, string>;
  rules: StyleRule[];
  keyframes: Keyframes[];
}

export interface CssIr {
  version: typeof cssIrVersion;
  statePriority: string[];
  modules: CssModule[];
}

interface MatchContext {
  classes: string[];
  states?: string[];
  pseudoElement?: "placeholder";
  width?: number;
  height?: number;
  reducedMotion?: boolean;
  leaving?: boolean;
  starting?: boolean;
}

function mediaMatches(media: MediaCondition, context: MatchContext): boolean {
  if (media.feature === "prefers-reduced-motion") return Boolean(context.reducedMotion) === (media.value === "reduce");
  const value = Number.parseFloat(media.value);
  const size = media.feature.endsWith("width") ? context.width : context.height;
  return size !== undefined && (media.feature.startsWith("min-") ? size >= value : size <= value);
}

export function cascade(sheet: CssModule | CssIr, context: MatchContext): Record<string, CssValue> {
  const project = "modules" in sheet;
  const modules = project ? sheet.modules : [sheet];
  const priority = [...statePriority].reverse();
  const candidates = modules.flatMap((module, moduleOrder) => module.rules.flatMap(rule => rule.media.every(media => mediaMatches(media, context))
    && (context.starting || rule.phase !== "starting")
    ? rule.selectors.filter(selector => selector.pseudoElement === context.pseudoElement &&
      context.classes.includes(project ? selector.scoped : selector.className) &&
      (selector.state === "base" || (context.leaving ? selector.state === presenceState
        : context.states?.includes(selector.state) && selector.state !== presenceState)))
      .map(selector => ({ selector, rule, moduleOrder })) : []));
  candidates.sort((a, b) => Number(a.rule.phase === "starting") - Number(b.rule.phase === "starting")
    || Number(a.selector.state === presenceState) - Number(b.selector.state === presenceState)
    || priority.indexOf(a.selector.state) - priority.indexOf(b.selector.state)
    || a.selector.specificity[0] - b.selector.specificity[0]
    || a.selector.specificity[1] - b.selector.specificity[1]
    || a.moduleOrder - b.moduleOrder
    || a.rule.sourceOrder - b.rule.sourceOrder);
  return Object.fromEntries(candidates.flatMap(({ rule }) => Object.entries(rule.declarations)));
}

export interface Transition {
  property: string;
  durationMs: number;
  delayMs: number;
  easing: string;
}

export interface Animation extends Omit<Transition, "property"> {
  name: string;
  iterations: number | "infinite";
  direction: string;
  fillMode: string;
  playState: string;
  frames: Keyframes["frames"];
}

export function motion(declarations: Record<string, CssValue>, keyframes: Keyframes[]) {
  function list(name: string, preserveNames = false) {
    const value = declarations[name]?.css;
    const initial = properties[name].initial as string;
    return split(tokenize(value && !dialect.cascade.globalValues.includes(value) ? value : initial), ",")
      .map(tokens => display(tokens, preserveNames));
  }
  function clock(name: string, index: number) {
    const raw = item(name, index);
    return Number.parseFloat(raw) * (raw.endsWith("ms") ? 1 : 1000);
  }
  function item(name: string, index: number) {
    const values = list(name);
    return values[index % values.length];
  }
  const transitions = new Map<string, Transition>();
  list("transition-property").forEach((target, index) => {
    if (target === "none") return;
    for (const property of properties[target]?.expandsTo ?? [target]) {
      transitions.set(property, { property, durationMs: clock("transition-duration", index),
        delayMs: clock("transition-delay", index), easing: item("transition-timing-function", index) });
    }
  });
  const animations = list("animation-name", true).flatMap((name, index): Animation[] => {
    const scoped = declarations["animation-name"]?.animationNames?.[index];
    const definition = keyframes.find(entry => scoped ? entry.scoped === scoped : entry.name === name);
    if (!definition) return [];
    const count = item("animation-iteration-count", index);
    return [{ name: definition.name, durationMs: clock("animation-duration", index), delayMs: clock("animation-delay", index),
      easing: item("animation-timing-function", index), iterations: count === "infinite" ? count : Number(count),
      direction: item("animation-direction", index), fillMode: item("animation-fill-mode", index),
      playState: item("animation-play-state", index), frames: definition.frames }];
  });
  return { transitions: [...transitions.values()], animations };
}

/**
 * KILN-24: how long an element of these classes takes to leave: the longest transition or finite
 * animation of its `:leaving` style; 0 when no rule of theirs has `:leaving`. Both targets use it.
 */
export function exitDurationMs(css: CssIr, classes: string[]): number {
  if (!css.modules.some(sheet => sheet.rules.some(rule =>
    rule.selectors.some(selector => selector.state === presenceState && classes.includes(selector.scoped))))) return 0;
  const { transitions, animations } = motion(cascade(css, { classes, leaving: true }), css.modules.flatMap(sheet => sheet.keyframes));
  return Math.max(0, ...transitions.map(item => item.durationMs + item.delayMs),
    ...animations.map(item => typeof item.iterations === "number" ? item.delayMs + item.durationMs * item.iterations : 0));
}
