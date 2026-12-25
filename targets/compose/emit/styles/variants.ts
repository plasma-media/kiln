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
} from "@plasma-media/kiln-core/style";
import {
  matchesMedia,
  mediaKey,
  reachableWorlds,
  stateOrder,
  type ConditionAxis,
  type ConditionWorld,
} from "@plasma-media/kiln-core/parse";
import { parseColor, resolveDeclarations, type ResolvedElementStyle } from "./styles.ts";

export const maxVariantAxes = 12;
export { mediaKey };
const maxLinesProperty = "-kiln-max-lines";

export interface VariantAxis extends ConditionAxis {
  /** Kotlin boolean expression; assigned by the emitter. */
  kt: string;
}

export type World = ConditionWorld;

export const mediaAxisId = (media: MediaCondition) => `m:${mediaKey(media)}`;

export function mediaAxis(media: MediaCondition, kt = ""): VariantAxis {
  return { id: mediaAxisId(media), kind: "media", media, kt };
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
  private readonly where: string;
  private readonly groups: VariantAxis[][] | undefined;

  constructor(
    axes: VariantAxis[],
    resolve: (world: World) => ResolvedElementStyle,
    where = "element",
    worlds?: World[],
    groups?: VariantAxis[][],
  ) {
    const unique = new Map<string, VariantAxis>();
    for (const axis of axes) if (!unique.has(axis.id)) unique.set(axis.id, axis);
    this.axes = [...unique.values()].sort((a, b) => axisRank(a) - axisRank(b));
    this.where = where;
    this.resolve = resolve;
    if (this.axes.length <= maxVariantAxes) {
      this.groups = undefined;
      this.worlds = worlds ?? reachableWorlds(this.axes);
      return;
    }
    const decomposed = groups?.filter(g => g.length > 0);
    if (decomposed && decomposed.every(g => g.length <= maxVariantAxes)) {
      this.groups = decomposed;
      if (worlds) {
        this.worlds = worlds;
      } else {
        // Sample worlds: union of reachableWorlds(g) per independent group (linear in sum of 2^|g|).
        const seen = new Set<string>();
        const sampled: World[] = [];
        const addWorld = (w: World) => {
          const k = `${[...w.bits].sort().join(",")}|${w.width}|${w.height}|${w.reducedMotion}`;
          if (!seen.has(k)) { seen.add(k); sampled.push(w); }
        };
        for (const g of decomposed) {
          for (const w of reachableWorlds(g)) addWorld(w);
        }
        // Also include an all-on world per media point so `all()` / `any()` sees combined states.
        const nonMedia = this.axes.filter(a => a.kind !== "media");
        const mediaAxes = this.axes.filter(a => a.kind === "media");
        for (const mw of reachableWorlds(mediaAxes)) {
          const bits = new Set(mw.bits);
          for (const a of nonMedia) bits.add(a.id);
          addWorld({ ...mw, bits });
        }
        this.worlds = sampled;
      }
      return;
    }
    throw new Error(`Kiln internal error: ${where} has ${this.axes.length} style variant axes, ` +
      `the limit is ${maxVariantAxes}: ${this.axes.map(axis => axis.id).join(", ")}`);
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
    const mergedAxes = [...this.axes, ...extra];
    let mergedGroups: VariantAxis[][] | undefined;
    if (mergedAxes.length > maxVariantAxes) {
      const baseGroups = this.groups ?? (this.axes.length ? [this.axes] : []);
      const seen = new Set(baseGroups.flat().map(a => a.id));
      const added = extra.filter(a => !seen.has(a.id));
      mergedGroups = added.length ? [...baseGroups, added] : baseGroups;
    }
    return new StyleVariants(mergedAxes,
      change ? world => change(this.resolve(world), world) : this.resolve, where ?? this.where, undefined, mergedGroups);
  }

  /** Only the worlds where `predicate` holds, so that expressions stay minimal inside that branch. */
  /** The same variants with every style rewritten. */
  override(change: (style: ResolvedElementStyle) => ResolvedElementStyle): StyleVariants {
    return new StyleVariants(this.axes, world => change(this.resolve(world)), this.where, this.worlds, this.groups);
  }

  restrict(predicate: (style: ResolvedElementStyle, world: World) => boolean): StyleVariants {
    const worlds = this.worlds.filter((world, index) => predicate(this.styleAt(index), world));
    return worlds.length === this.worlds.length ? this : new StyleVariants(this.axes, this.resolve, this.where, worlds, this.groups);
  }

  decide(project: (style: ResolvedElementStyle, world: World) => string): Decision {
    if (this.groups) {
      // Decomposed mode: find which independent groups affect `project`, then run exact decide over their union.
      const mediaAxes = this.axes.filter(a => a.kind === "media");
      const allNonMediaIds = this.axes.filter(a => a.kind !== "media").map(a => a.id);
      const activeGroups: VariantAxis[][] = [];
      for (const g of this.groups) {
        const gWorlds = reachableWorlds(g);
        const evalWithBg = (bgBits: Set<string>): boolean => {
          let first: string | undefined;
          for (const gw of gWorlds) {
            const bits = new Set(bgBits);
            for (const a of g) bits.delete(a.id);
            for (const id of gw.bits) bits.add(id);
            const w: World = g.some(a => a.kind === "media")
              ? { ...gw, bits }
              : { width: gw.width, height: gw.height, reducedMotion: gw.reducedMotion, bits };
            const val = project(this.resolve(w), w);
            if (first === undefined) first = val;
            else if (val !== first) return true;
          }
          return false;
        };
        const emptyBg = new Set<string>();
        const fullBg = new Set<string>(allNonMediaIds);
        for (const ma of mediaAxes) fullBg.add(ma.id);
        if (evalWithBg(emptyBg) || evalWithBg(fullBg)) activeGroups.push(g);
      }
      if (activeGroups.length === 0) return { value: project(this.styleAt(0), this.worlds[0]) };
      const activeAxes = activeGroups.flat();
      if (activeAxes.length <= maxVariantAxes) {
        return new StyleVariants(activeAxes, world => this.resolve(world), this.where).decide(project);
      }
      throw new Error(`Kiln internal error: ${this.where} has ${activeAxes.length} coupled style variant axes, ` +
        `the limit is ${maxVariantAxes}: ${activeAxes.map(axis => axis.id).join(", ")}`);
    }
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
/**
 * CSS draws positioned elements and stacking contexts above the rest of the flow, in the order of
 * the document among themselves; only `z-index` of 1 and more goes over them.
 */
export const paintsAbove = (s: ResolvedElementStyle) => s.position === "relative" || s.position === "absolute" ||
  s.zIndex === 0 || s.transform.length > 0 || s.opacity < 1 || s.filters.length > 0 || s.clipPolygon.length > 0 ||
  Boolean(s.maskImage);
const raisedZIndex = 0.001;

export class ElementRules {
  readonly axes: VariantAxis[];
  readonly media: MediaCondition[];
  readonly states: string[];
  readonly classAxes: { scoped: string; axis: VariantAxis }[];
  readonly hasStarting: boolean;
  readonly hasPlaceholder: boolean;
  private readonly css: CssIr | undefined;
  private readonly ownRules: CssModule["rules"];
  private readonly tag: string;
  private readonly baseScoped: string[];
  private readonly cache = new Map<string, ElementState>();
  /** A later sibling would be drawn over this element, though CSS draws it over that sibling. */
  raised = false;
  /** The kind of an element whose parent is a block container: it does not shrink (KILN-26). */
  inBlock?: string;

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
    this.ownRules = rules;
    const found = new Set(rules.flatMap(rule => rule.selectors.filter(s => classes.has(s.scoped)).map(s => s.state)));
    this.states = stateOrder.filter(state => found.has(state) && !impossible.includes(state));
    this.hasStarting = rules.some(rule => rule.phase === "starting");
    this.hasPlaceholder = rules.some(rule => rule.selectors.some(s => classes.has(s.scoped) && s.pseudoElement === "placeholder"));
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
      let style = resolveDeclarations(raw, this.tag, lines === undefined ? undefined : Number(lines));
      if (this.inBlock) {
        // A button, an image and an input do not stretch in a block: they are as wide as their content.
        const shrinks = this.inBlock === "Button" || this.inBlock === "Image" || this.inBlock === "Input";
        style = { ...style, shrink: 0, ...(shrinks && style.width === null && style.alignSelf === "auto" &&
          style.position !== "absolute" ? { alignSelf: "flex-start" } : {}) };
      }
      if (this.hasPlaceholder && this.css && classes.length) {
        const ph = cascade(this.css, { ...context, pseudoElement: "placeholder" });
        const phColorRaw = ph.color?.css?.trim();
        const placeholderColor = !phColorRaw || phColorRaw === "initial" || phColorRaw === "unset"
          ? null
          : phColorRaw.toLowerCase() === "currentcolor" || phColorRaw === "inherit"
            ? "currentColor" as const
            : parseColor(phColorRaw);
        const phOpRaw = ph.opacity?.css?.trim();
        const parsedOp = phOpRaw && !["initial", "unset", "inherit"].includes(phOpRaw) ? Number.parseFloat(phOpRaw) : 1;
        const placeholderOpacity = Number.isFinite(parsedOp) ? Math.max(0, Math.min(1, parsedOp)) : 1;
        if (placeholderColor !== null || placeholderOpacity !== 1) {
          style = { ...style, placeholderColor, placeholderOpacity };
        }
      }
      if (this.raised && !style.zIndex && paintsAbove(style)) style = { ...style, zIndex: raisedZIndex };
      found = { declarations, style };
      this.cache.set(key, found);
    }
    return found;
  }

  motionAt(world: World, keyframes: Keyframes[]) {
    return motion(this.at(world).declarations, keyframes);
  }

  /**
   * Partitions `this.axes` into independent connected components: two axes are coupled if they
   * compete for the same CSS property, appear in the same rule, are both media axes, or are
   * `:focus`/`:focus-visible`. Independent components never need a joint `2^N` table.
   */
  axisGroups(): { groups: VariantAxis[][]; propertiesOfGroup: string[][] } {
    const n = this.axes.length;
    if (n === 0) return { groups: [], propertiesOfGroup: [] };
    const parent = Array.from({ length: n }, (_, i) => i);
    const find = (x: number): number => parent[x] === x ? x : (parent[x] = find(parent[x]));
    const union = (a: number, b: number) => {
      const ra = find(a), rb = find(b);
      if (ra !== rb) parent[rb] = ra;
    };
    const idxById = new Map(this.axes.map((a, i) => [a.id, i]));
    const classIdxByScoped = new Map<string, number[]>();
    for (const entry of this.classAxes) {
      const idx = idxById.get(entry.axis.id)!;
      const list = classIdxByScoped.get(entry.scoped) ?? [];
      list.push(idx);
      classIdxByScoped.set(entry.scoped, list);
    }
    // Couple media axes together, and couple :focus with :focus-visible.
    const mediaIdxs = this.axes.map((a, i) => a.kind === "media" ? i : -1).filter(i => i >= 0);
    for (let i = 1; i < mediaIdxs.length; i++) union(mediaIdxs[0], mediaIdxs[i]);
    const focIdx = this.axes.findIndex(a => a.kind === "state" && a.state === "focus");
    const fvIdx = this.axes.findIndex(a => a.kind === "state" && a.state === "focus-visible");
    if (focIdx >= 0 && fvIdx >= 0) union(focIdx, fvIdx);

    const propOwners = new Map<string, number>();
    const axisProps = Array.from({ length: n }, () => new Set<string>());
    const baseSet = new Set(this.baseScoped);
    for (const rule of this.ownRules) {
      const declProps = Object.keys(rule.declarations).filter(p => p !== maxLinesProperty);
      if (!declProps.length) continue;
      const ruleMediaIdxs = rule.media.map(m => idxById.get(mediaAxisId(m))).filter((i): i is number => i !== undefined);
      for (const sel of rule.selectors) {
        const classIdxs = classIdxByScoped.get(sel.scoped);
        const matchesBase = baseSet.has(sel.scoped);
        if (!classIdxs && !matchesBase) continue;
        const stateIdx = sel.state !== "default" ? idxById.get(this.axis(sel.state)?.id ?? "") : undefined;
        const involved: number[] = [...ruleMediaIdxs];
        if (stateIdx !== undefined) involved.push(stateIdx);
        if (classIdxs) involved.push(...classIdxs);
        if (!involved.length) continue;
        for (let i = 1; i < involved.length; i++) union(involved[0], involved[i]);
        for (const p of declProps) {
          for (const idx of involved) axisProps[idx].add(p);
          const prev = propOwners.get(p);
          if (prev !== undefined) union(prev, involved[0]);
          else propOwners.set(p, involved[0]);
        }
      }
    }
    const buckets = new Map<number, VariantAxis[]>();
    const propBuckets = new Map<number, Set<string>>();
    for (let i = 0; i < n; i++) {
      const r = find(i);
      const list = buckets.get(r) ?? [];
      list.push(this.axes[i]);
      buckets.set(r, list);
      const ps = propBuckets.get(r) ?? new Set<string>();
      for (const p of axisProps[i]) ps.add(p);
      propBuckets.set(r, ps);
    }
    const groups: VariantAxis[][] = [];
    const propertiesOfGroup: string[][] = [];
    for (const [r, list] of buckets) {
      groups.push(list.sort((a, b) => axisRank(a) - axisRank(b)));
      propertiesOfGroup.push([...(propBuckets.get(r) ?? [])].sort());
    }
    return { groups, propertiesOfGroup };
  }

  variants(where?: string): StyleVariants {
    const groups = this.axes.length > maxVariantAxes ? this.axisGroups().groups : undefined;
    return new StyleVariants(this.axes, world => this.at(world).style, where, undefined, groups);
  }
}
