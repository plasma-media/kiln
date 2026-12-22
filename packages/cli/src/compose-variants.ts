/**
 * Variants of one element's CSS under runtime conditions (`@media`, conditional classes, `:state`).
 *
 * An axis is a runtime boolean held in a Kotlin variable. A world is one reachable assignment of
 * all axes. Each world is resolved by the shared cascade, and any projection of the resolved style
 * becomes a minimal Kotlin expression over the axis variables. A projection that does not change
 * between worlds is emitted as a plain constant.
 */
import {
  cascade,
  motion,
  type CssIr,
  type CssModule,
  type CssValue,
  type Keyframes,
  type MediaCondition,
} from "@plasma-media/kiln-css-compiler";
import { resolveDeclarations, type ResolvedElementStyle } from "./compose-styles.ts";

export const maxVariantAxes = 12;
/** Fixed test order of state axes in generated expressions. */
export const stateOrder = ["leaving", "disabled", "focus-visible", "active", "hover", "focus"] as const;
const maxLinesProperty = "-kiln-max-lines";

export interface VariantAxis {
  id: string;
  kind: "class" | "media" | "state";
  /** Kotlin boolean expression; assigned by the emitter. */
  kt: string;
  /** Element which owns a class or state axis. */
  owner?: string;
  state?: string;
  media?: MediaCondition;
}

export interface World {
  /** Ids of the axes which are true. */
  bits: Set<string>;
  width?: number;
  height?: number;
  reducedMotion?: boolean;
}

export const mediaKey = (media: MediaCondition) => `${media.feature}:${media.value}`;
export const mediaAxisId = (media: MediaCondition) => `m:${mediaKey(media)}`;

export function mediaAxis(media: MediaCondition, kt = ""): VariantAxis {
  return { id: mediaAxisId(media), kind: "media", media, kt };
}

/** Test points for one viewport dimension: every threshold, the midpoints and one step outside. */
function points(conditions: MediaCondition[]): (number | undefined)[] {
  const thresholds = [...new Set(conditions.map(media => Number.parseFloat(media.value)).filter(Number.isFinite))]
    .sort((a, b) => a - b);
  if (!thresholds.length) return [undefined];
  const out = [Math.max(0, thresholds[0] - 1)];
  thresholds.forEach((value, index) => {
    out.push(value);
    if (index + 1 < thresholds.length) out.push((value + thresholds[index + 1]) / 2);
  });
  out.push(thresholds[thresholds.length - 1] + 1);
  return out;
}

function matchesMedia(media: MediaCondition, world: World): boolean {
  if (media.feature === "prefers-reduced-motion") return Boolean(world.reducedMotion) === (media.value === "reduce");
  const size = media.feature.endsWith("width") ? world.width : world.height;
  const value = Number.parseFloat(media.value);
  return size !== undefined && (media.feature.startsWith("min-") ? size >= value : size <= value);
}

function mediaWorlds(axes: VariantAxis[]): World[] {
  const media = axes.filter(axis => axis.kind === "media");
  const widths = points(media.map(axis => axis.media!).filter(m => m.feature.endsWith("width")));
  const heights = points(media.map(axis => axis.media!).filter(m => m.feature.endsWith("height")));
  const reduced = media.some(axis => axis.media!.feature === "prefers-reduced-motion") ? [false, true] : [undefined];
  const seen = new Set<string>();
  const out: World[] = [];
  for (const width of widths) for (const height of heights) for (const reducedMotion of reduced) {
    const world: World = { bits: new Set(), width, height, reducedMotion };
    for (const axis of media) if (matchesMedia(axis.media!, world)) world.bits.add(axis.id);
    const key = [...world.bits].join("|");
    if (!seen.has(key)) {
      seen.add(key);
      out.push(world);
    }
  }
  return out;
}

/** All reachable assignments: `:focus-visible` implies `:focus` of the same element. */
function reachableWorlds(axes: VariantAxis[]): World[] {
  let worlds = mediaWorlds(axes);
  for (const axis of axes) {
    if (axis.kind === "media") continue;
    worlds = worlds.flatMap(world => [world, { ...world, bits: new Set([...world.bits, axis.id]) }]);
  }
  const implied = axes.filter(axis => axis.state === "focus-visible").flatMap(visible => {
    const focus = axes.find(axis => axis.state === "focus" && axis.owner === visible.owner);
    return focus ? [[visible.id, focus.id]] : [];
  });
  return worlds.filter(world => implied.every(([visible, focus]) => !world.bits.has(visible) || world.bits.has(focus)));
}

function axisRank(axis: VariantAxis): number {
  if (axis.kind === "state") return stateOrder.indexOf(axis.state as typeof stateOrder[number]);
  return axis.kind === "class" ? stateOrder.length : stateOrder.length + 1;
}

export type Decision = { value: string } | { axis: VariantAxis; yes: Decision; no: Decision };

export function evaluateDecision(decision: Decision, world: World): string {
  let node = decision;
  while ("axis" in node) node = world.bits.has(node.axis.id) ? node.yes : node.no;
  return node.value;
}

export function renderDecision(decision: Decision): string {
  if ("value" in decision) return decision.value;
  return `(if (${decision.axis.kt}) ${renderDecision(decision.yes)} else ${renderDecision(decision.no)})`;
}

/** A decision between "true" and "false" as a Kotlin boolean expression. */
export function booleanExpression(decision: Decision): string {
  if ("value" in decision) return decision.value;
  const { kt } = decision.axis;
  const yes = booleanExpression(decision.yes);
  const no = booleanExpression(decision.no);
  if (yes === "true") return no === "false" ? kt : `(${kt} || ${no})`;
  if (yes === "false") return no === "true" ? `!(${kt})` : `(!(${kt}) && ${no})`;
  if (no === "false") return `(${kt} && ${yes})`;
  if (no === "true") return `(!(${kt}) || ${yes})`;
  return `(if (${kt}) ${yes} else ${no})`;
}

export function decisionAxes(decision: Decision, into = new Map<string, VariantAxis>()): VariantAxis[] {
  if ("axis" in decision) {
    into.set(decision.axis.id, decision.axis);
    decisionAxes(decision.yes, into);
    decisionAxes(decision.no, into);
  }
  return [...into.values()];
}

export class StyleVariants {
  readonly axes: VariantAxis[];
  readonly worlds: World[];
  private readonly resolve: (world: World) => ResolvedElementStyle;
  private readonly cache: ResolvedElementStyle[] = [];

  constructor(axes: VariantAxis[], resolve: (world: World) => ResolvedElementStyle, where = "element", worlds?: World[]) {
    const unique = new Map<string, VariantAxis>();
    for (const axis of axes) if (!unique.has(axis.id)) unique.set(axis.id, axis);
    this.axes = [...unique.values()].sort((a, b) => axisRank(a) - axisRank(b));
    if (this.axes.length > maxVariantAxes) {
      throw new Error(`Kiln internal error: ${where} has ${this.axes.length} style variant axes, ` +
        `the limit is ${maxVariantAxes}: ${this.axes.map(axis => axis.id).join(", ")}`);
    }
    this.resolve = resolve;
    this.worlds = worlds ?? reachableWorlds(this.axes);
  }

  styleAt(index: number): ResolvedElementStyle {
    return this.cache[index] ??= this.resolve(this.worlds[index]);
  }

  /** Every distinct style the element can have. */
  all(): ResolvedElementStyle[] {
    const unique = new Map<ResolvedElementStyle, true>();
    this.worlds.forEach((_, index) => unique.set(this.styleAt(index), true));
    return [...unique.keys()];
  }

  any(predicate: (style: ResolvedElementStyle) => boolean): boolean {
    return this.all().some(predicate);
  }

  every(predicate: (style: ResolvedElementStyle) => boolean): boolean {
    return this.all().every(predicate);
  }

  /** The same variants with extra axes (of a parent) and/or styles rewritten by `change`. */
  extend(extra: VariantAxis[], change?: (style: ResolvedElementStyle, world: World) => ResolvedElementStyle, where?: string) {
    return new StyleVariants([...this.axes, ...extra],
      change ? world => change(this.resolve(world), world) : this.resolve, where);
  }

  /** Only the worlds where `predicate` holds, so that expressions stay minimal inside that branch. */
  /** The same variants with every style rewritten. */
  override(change: (style: ResolvedElementStyle) => ResolvedElementStyle): StyleVariants {
    return new StyleVariants(this.axes, world => change(this.resolve(world)), "element", this.worlds);
  }

  restrict(predicate: (style: ResolvedElementStyle, world: World) => boolean): StyleVariants {
    const worlds = this.worlds.filter((world, index) => predicate(this.styleAt(index), world));
    return worlds.length === this.worlds.length ? this : new StyleVariants(this.axes, this.resolve, "element", worlds);
  }

  decide(project: (style: ResolvedElementStyle, world: World) => string): Decision {
    const values = this.worlds.map((world, index) => project(this.styleAt(index), world));
    const build = (indices: number[], from: number): Decision => {
      const first = values[indices[0]];
      if (indices.every(index => values[index] === first)) return { value: first };
      const agrees = (decision: Decision, over: number[]) =>
        over.every(index => evaluateDecision(decision, this.worlds[index]) === values[index]);
      for (let position = from; position < this.axes.length; position++) {
        const axis = this.axes[position];
        const on = indices.filter(index => this.worlds[index].bits.has(axis.id));
        const off = indices.filter(index => !this.worlds[index].bits.has(axis.id));
        if (!on.length || !off.length) continue;
        const yes = build(on, position + 1);
        const no = build(off, position + 1);
        // One branch may already describe the other: unreachable worlds must not add conditions.
        if (agrees(no, on)) return no;
        if (agrees(yes, off)) return yes;
        return { axis, yes, no };
      }
      throw new Error("Kiln internal error: style variants differ without a distinguishing axis");
    };
    if (!this.worlds.length) throw new Error("Kiln internal error: no reachable style variant");
    return build(this.worlds.map((_, index) => index), 0);
  }

  varies(project: (style: ResolvedElementStyle, world: World) => string): boolean {
    return "axis" in this.decide(project);
  }

  expr(project: (style: ResolvedElementStyle, world: World) => string): string {
    return renderDecision(this.decide(project));
  }
}

/** Copies `maxLines` of rules into a pseudo declaration so that the one cascade decides it too. */
export function withMaxLines(css: CssIr | undefined): CssIr | undefined {
  if (!css || !css.modules.some(module => module.rules.some(rule => rule.maxLines !== undefined))) return css;
  return {
    ...css,
    modules: css.modules.map(module => ({
      ...module,
      rules: module.rules.map(rule => rule.maxLines === undefined ? rule : {
        ...rule,
        declarations: { ...rule.declarations, [maxLinesProperty]: { css: String(rule.maxLines) } as CssValue },
      }),
    })),
  };
}

export interface ElementState {
  style: ResolvedElementStyle;
  declarations: Record<string, CssValue>;
}

/** The CSS rules of one element: its classes and the conditions which can change them. */
export class ElementRules {
  readonly axes: VariantAxis[];
  readonly media: MediaCondition[];
  readonly states: string[];
  readonly classAxes: { scoped: string; axis: VariantAxis }[];
  readonly hasStarting: boolean;
  private readonly css: CssIr | undefined;
  private readonly tag: string;
  private readonly baseScoped: string[];
  private readonly cache = new Map<string, ElementState>();

  constructor(
    css: CssIr | undefined,
    ownSheets: CssModule[],
    tag: string,
    owner: string,
    baseScoped: string[],
    conditionals: { scoped: string }[],
    /** States which this element can never have. */
    impossible: readonly string[] = [],
  ) {
    this.css = css;
    this.tag = tag;
    this.baseScoped = baseScoped;
    const classes = new Set([...baseScoped, ...conditionals.map(entry => entry.scoped)]);
    const rules = ownSheets.flatMap(sheet =>
      sheet.rules.filter(rule => rule.selectors.some(selector => classes.has(selector.scoped))));
    const found = new Set(rules.flatMap(rule => rule.selectors.filter(s => classes.has(s.scoped)).map(s => s.state)));
    this.states = stateOrder.filter(state => found.has(state) && !impossible.includes(state));
    this.hasStarting = rules.some(rule => rule.phase === "starting");
    const media = new Map<string, MediaCondition>();
    for (const rule of rules) for (const entry of rule.media) media.set(mediaKey(entry), entry);
    this.media = [...media.values()];
    this.classAxes = conditionals.map((entry, index) => ({
      scoped: entry.scoped,
      axis: { id: `c:${owner}:${index}`, kind: "class" as const, kt: "", owner },
    }));
    this.axes = [
      ...this.states.map(state => ({ id: `s:${owner}:${state}`, kind: "state" as const, kt: "", owner, state })),
      ...this.classAxes.map(entry => entry.axis),
      ...this.media.map(entry => mediaAxis(entry)),
    ];
  }

  axis(state: string): VariantAxis | undefined {
    return this.axes.find(axis => axis.kind === "state" && axis.state === state);
  }

  at(world: World, starting = false): ElementState {
    const classes = [
      ...this.baseScoped,
      ...this.classAxes.filter(entry => world.bits.has(entry.axis.id)).map(entry => entry.scoped),
    ];
    const states = this.states.filter(state => world.bits.has(this.axis(state)!.id));
    const leaving = states.includes("leaving");
    const context = {
      classes,
      states,
      leaving,
      starting,
      width: world.width,
      height: world.height,
      reducedMotion: world.reducedMotion,
    };
    // Media points which give the same matches give the same cascade.
    const matched = this.media.map(media => Number(matchesMedia(media, world))).join("");
    const key = `${starting}|${classes.join(" ")}|${states.join(" ")}|${matched}`;
    let found = this.cache.get(key);
    if (!found) {
      const declarations = this.css && classes.length ? cascade(this.css, context) : {};
      const raw: Record<string, string> = {};
      for (const [name, value] of Object.entries(declarations)) if (name !== maxLinesProperty) raw[name] = value.css;
      const lines = declarations[maxLinesProperty]?.css;
      found = { declarations, style: resolveDeclarations(raw, this.tag, lines === undefined ? undefined : Number(lines)) };
      this.cache.set(key, found);
    }
    return found;
  }

  motionAt(world: World, keyframes: Keyframes[]) {
    return motion(this.at(world).declarations, keyframes);
  }

  variants(where?: string): StyleVariants {
    return new StyleVariants(this.axes, world => this.at(world).style, where);
  }
}
