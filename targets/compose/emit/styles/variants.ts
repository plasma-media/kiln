/**
 * Variants of one element's CSS under runtime conditions (`@media`, conditional classes, `:state`).
 *
 * An axis is a runtime boolean held in a Kotlin variable. A world is one reachable assignment of
 * all axes. Each world is resolved by the shared cascade, and any projection of the resolved style
 * becomes a minimal Kotlin expression over the axis variables. A projection that does not change
 * between worlds is emitted as a plain constant.
 */
import { ancestorKey,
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
import { themeTable } from "./theme-colors.ts";

export const maxVariantAxes = 12;
const RAW_WORLD = Symbol("rawWorld");

/** Test-only hook to force decomposed read-tracking mode even when `axes.length <= maxVariantAxes`. */
let forceDecomposeAll = false;
export function setForceDecomposeForTests(enabled: boolean): void {
  forceDecomposeAll = enabled;
}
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
  return axis.kind === "ancestor" ? stateOrder.length - 0.5 : axis.kind === "class" ? stateOrder.length : stateOrder.length + 1;
}

export type Decision = { value: string } | { axis: VariantAxis; yes: Decision; no: Decision };

export function evaluateDecision(decision: Decision, world: World): string {
  let node = decision;
  while ("axis" in node) node = world.bits.has(node.axis.id) ? node.yes : node.no;
  return node.value;
}

/**
 * KILN-50: a lambda in an `if` nested in the `then` of another `if` unbalances the groups of the
 * composition, the Compose compiler memoizes it there: the content of the node which takes the
 * value is composed anew on a change of the branch. Such a choice is one flat `when`.
 */
export function renderDecision(decision: Decision): string {
  return nestsThen(decision) && hasLambda(decision) ? `when { ${branches(decision, []).join("; ")} }` : renderNested(decision);
}

function renderNested(decision: Decision): string {
  if ("value" in decision) return decision.value;
  return `(if (${decision.axis.kt}) ${renderNested(decision.yes)} else ${renderNested(decision.no)})`;
}

const nestsThen = (decision: Decision): boolean =>
  "axis" in decision && ("axis" in decision.yes || nestsThen(decision.no));

const hasLambda = (decision: Decision): boolean =>
  "axis" in decision ? hasLambda(decision.yes) || hasLambda(decision.no) : decision.value.includes("{");

/** In order, each branch of `yes` ends with the case of all its conditions, so `no` needs no negation. */
function branches(decision: Decision, held: string[]): string[] {
  if ("value" in decision) {
    return [`${held.map(kt => held.length > 1 && kt.includes(" ") ? `(${kt})` : kt).join(" && ") || "else"} -> ${decision.value}`];
  }
  return [...branches(decision.yes, [...held, decision.axis.kt]), ...branches(decision.no, held)];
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

/** Thrown when a style element or a coupled projection requires more than `maxVariantAxes` axes.
 * Caught in `checkCompose` and reported as `KCSS0033` at the element's source location. */
export class StyleAxisLimitError extends Error {
  readonly where: string;
  readonly count: number;
  readonly properties: string[];
  constructor(where: string, count: number, properties: string[]) {
    super(`Style variant limit exceeded at ${where}: ${count} > ${maxVariantAxes} (${properties.join(", ")})`);
    this.name = "StyleAxisLimitError";
    this.where = where;
    this.count = count;
    this.properties = properties;
  }
}

export interface StyleGroupMeta {
  readonly groups: VariantAxis[][];
  readonly propertiesOfGroup: string[][];
}

export const STYLE_KEY_TO_CSS_PROPS: Record<string, readonly string[]> = {
  display: ["display"],
  isHidden: ["display"],
  direction: ["flex-direction", "display"],
  wrap: ["flex-wrap"],
  justifyContent: ["justify-content"],
  alignItems: ["align-items"],
  alignSelf: ["align-self", "width", "position", "font-size"],
  alignContent: ["align-content"],
  rowGap: ["row-gap", "gap", "font-size"],
  columnGap: ["column-gap", "gap", "font-size"],
  grow: ["flex-grow", "flex"],
  shrink: ["flex-shrink", "flex"],
  basis: ["flex-basis", "flex", "font-size"],
  width: ["width", "font-size"],
  height: ["height", "font-size"],
  minWidth: ["min-width", "font-size"],
  minHeight: ["min-height", "font-size"],
  maxWidth: ["max-width", "font-size"],
  maxHeight: ["max-height", "font-size"],
  margin: ["margin", "margin-top", "margin-right", "margin-bottom", "margin-left", "margin-inline", "margin-block", "margin-inline-start", "margin-inline-end", "margin-block-start", "margin-block-end", "font-size"],
  padding: ["padding", "padding-top", "padding-right", "padding-bottom", "padding-left", "padding-inline", "padding-block", "padding-inline-start", "padding-inline-end", "padding-block-start", "padding-block-end", "font-size"],
  borderWidths: ["border", "border-top", "border-right", "border-bottom", "border-left", "border-width", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width", "border-style", "border-top-style", "border-right-style", "border-bottom-style", "border-left-style", "font-size"],
  borderColors: ["border", "border-top", "border-right", "border-bottom", "border-left", "border-color", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "color"],
  borderStyles: ["border", "border-top", "border-right", "border-bottom", "border-left", "border-style", "border-top-style", "border-right-style", "border-bottom-style", "border-left-style"],
  boxSizing: ["box-sizing"],
  aspectRatio: ["aspect-ratio"],
  position: ["position"],
  inset: ["inset", "top", "right", "bottom", "left", "font-size"],
  zIndex: ["z-index", "position", "transform", "opacity", "filter", "clip-path", "mask-image"],
  overflowHidden: ["overflow", "overflow-x", "overflow-y"],
  layoutDirection: ["direction"],
  backgroundColor: ["background-color", "background", "color"],
  backgrounds: ["background-image", "background-position", "background-size", "background-repeat", "background", "color", "font-size"],
  radii: ["border-radius", "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius", "font-size"],
  shadows: ["box-shadow", "color", "font-size"],
  opacity: ["opacity"],
  transform: ["transform", "font-size"],
  transformOrigin: ["transform-origin", "font-size"],
  filters: ["filter"],
  clipPolygon: ["clip-path", "font-size"],
  maskImage: ["mask-image", "color"],
  pointerEventsNone: ["pointer-events"],
  visibilityHidden: ["visibility"],
  objectFit: ["object-fit"],
  placeholderColor: ["color"],
  placeholderOpacity: ["opacity"],
};

export const TEXT_KEY_TO_CSS_PROPS: Record<string, readonly string[]> = {
  declared: ["font-size", "font-weight", "font-style", "font-family", "color", "line-height", "letter-spacing", "text-align", "text-decoration", "text-transform", "font-variant-numeric", "word-break", "hyphens", "white-space", "text-overflow", "overflow", "-webkit-line-clamp", "__kiln_max_lines"],
  fontSizeEm: ["font-size"],
  lineHeightFactor: ["line-height", "font-size"],
  lineHeightEm: ["line-height", "font-size"],
  letterSpacingEm: ["letter-spacing", "font-size"],
  fontSizeSp: ["font-size"],
  fontWeight: ["font-weight"],
  italic: ["font-style"],
  colorKt: ["color"],
  caretKt: ["caret-color"],
  lineHeightSp: ["line-height", "font-size"],
  letterSpacingSp: ["letter-spacing", "font-size"],
  textAlignKt: ["text-align"],
  underline: ["text-decoration"],
  tabular: ["font-variant-numeric"],
  uppercase: ["text-transform"],
  keepAll: ["word-break"],
  breakAll: ["word-break"],
  hyphens: ["hyphens"],
  preLine: ["white-space"],
  nowrap: ["white-space"],
  maxLines: ["-webkit-line-clamp", "__kiln_max_lines"],
  ellipsis: ["text-overflow", "overflow", "white-space"],
  clip: ["text-overflow", "overflow", "white-space"],
  needsWhitespaceCollapse: ["white-space", "text-transform"],
  fontFamilyName: ["font-family"],
};

/** CSS properties affecting layout (used by `stylesFor(LAYOUT_CSS_PROPS)` in `ui.ts` for container planning & flow summaries). */
export const LAYOUT_CSS_PROPS: readonly string[] = [
  "display", "flex-direction", "flex-wrap", "justify-content", "align-items", "align-self", "align-content",
  "row-gap", "column-gap", "gap", "flex-grow", "flex-shrink", "flex-basis", "flex",
  "width", "height", "min-width", "min-height", "max-width", "max-height",
  "margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
  "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "border", "border-top", "border-right", "border-bottom", "border-left",
  "border-width", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
  "border-style", "border-top-style", "border-right-style", "border-bottom-style", "border-left-style",
  "box-sizing", "aspect-ratio", "position", "inset", "top", "right", "bottom", "left",
  "overflow", "overflow-x", "overflow-y", "direction", "font-size",
];

/** Active read sink while `solveGroups` is evaluating `resolve`/`override`/`extend` callbacks. */
let currentReadSink: Set<number> | null = null;

export class StyleVariants {
  readonly axes: VariantAxis[];
  readonly worlds: World[];
  private readonly resolve: (world: World) => ResolvedElementStyle;

  /** The style in one world, for a second set of variants of the same axes. */
  inWorld(world: World): ResolvedElementStyle {
    return this.resolve(world);
  }
  private readonly cache: ResolvedElementStyle[] = [];
  private readonly where: string;
  private readonly groupMeta: StyleGroupMeta | undefined;
  private readonly propToGroups: Map<string, number[]> | undefined;
  private readonly axisToGroup: Map<string, number> | undefined;
  private readonly mediaGroups: number[] | undefined;
  private readonly alwaysActiveGroups: Set<number>;
  private readonly getGroupMeta: (() => StyleGroupMeta) | undefined;
  private readonly restrictions: { predicate: (style: ResolvedElementStyle, world: World) => boolean; groups: Set<number> }[];

  constructor(
    axes: VariantAxis[],
    resolve: (world: World) => ResolvedElementStyle,
    where = "element",
    worlds?: World[],
    groupMeta?: StyleGroupMeta,
    restrictions: { predicate: (style: ResolvedElementStyle, world: World) => boolean; groups: Set<number> }[] = [],
    alwaysActiveGroups: Set<number> = new Set(),
    getGroupMeta?: () => StyleGroupMeta,
  ) {
    const unique = new Map<string, VariantAxis>();
    for (const axis of axes) if (!unique.has(axis.id)) unique.set(axis.id, axis);
    this.axes = [...unique.values()].sort((a, b) => axisRank(a) - axisRank(b));
    this.where = where;
    this.resolve = resolve;
    this.restrictions = restrictions;
    this.alwaysActiveGroups = alwaysActiveGroups;
    this.getGroupMeta = getGroupMeta;
    if (!groupMeta && this.axes.length <= maxVariantAxes) {
      this.groupMeta = undefined;
      this.propToGroups = undefined;
      this.axisToGroup = undefined;
      this.mediaGroups = undefined;
      this.worlds = worlds ?? reachableWorlds(this.axes);
      return;
    }
    const groups = groupMeta?.groups.filter(g => g.length > 0);
    const propsOfGroup = groupMeta
      ? groupMeta.groups.map((g, i) => ({ g, p: groupMeta.propertiesOfGroup[i] ?? [], origIdx: i })).filter(x => x.g.length > 0)
      : undefined;
    if (groups && propsOfGroup && groups.every(g => g.length <= maxVariantAxes)) {
      this.groupMeta = {
        groups: propsOfGroup.map(x => x.g),
        propertiesOfGroup: propsOfGroup.map(x => x.p),
      };
      const remappedAlways = new Set<number>();
      propsOfGroup.forEach((x, newIdx) => {
        if (alwaysActiveGroups.has(x.origIdx) || x.p.length === 0) remappedAlways.add(newIdx);
      });
      this.alwaysActiveGroups = remappedAlways;
      const propToGroups = new Map<string, number[]>();
      const axisToGroup = new Map<string, number>();
      const mediaGroups: number[] = [];
      for (let gi = 0; gi < this.groupMeta.groups.length; gi++) {
        const g = this.groupMeta.groups[gi];
        for (const a of g) axisToGroup.set(a.id, gi);
        if (g.some(a => a.kind === "media")) mediaGroups.push(gi);
        for (const p of this.groupMeta.propertiesOfGroup[gi]) {
          const list = propToGroups.get(p) ?? [];
          if (!list.includes(gi)) list.push(gi);
          propToGroups.set(p, list);
        }
      }
      this.propToGroups = propToGroups;
      this.axisToGroup = axisToGroup;
      this.mediaGroups = mediaGroups;
      if (worlds) {
        this.worlds = worlds;
      } else {
        const base = reachableWorlds([])[0];
        this.worlds = [base];
      }
      return;
    }
    if (propsOfGroup) {
      const worst = propsOfGroup.find(x => x.g.length > maxVariantAxes);
      if (worst) throw new StyleAxisLimitError(where, worst.g.length, worst.p.length ? worst.p : ["style"]);
    }
    throw new Error(`Kiln internal error: ${where} has ${this.axes.length} style variant axes, ` +
      `the limit is ${maxVariantAxes}: ${this.axes.map(axis => axis.id).join(", ")}`);
  }

  private addAllGroups(sink: Set<number>): void {
    if (!this.groupMeta) return;
    for (let i = 0; i < this.groupMeta.groups.length; i++) sink.add(i);
  }

  private addCssProps(props: readonly string[], sink: Set<number>): void {
    if (!this.propToGroups) return;
    for (const p of props) {
      const gs = this.propToGroups.get(p);
      if (gs) for (const g of gs) sink.add(g);
    }
  }

  private readsEverything(sink: Set<number>): boolean {
    for (let i = this.groupMeta!.groups.length - 1; i >= 0; i--) if (!sink.has(i)) return false;
    return true;
  }

  private trackStyle(style: ResolvedElementStyle, sink: Set<number>): ResolvedElementStyle {
    // A sink which has every group learns nothing more; copying a tracked style is slow.
    if (!this.groupMeta || this.readsEverything(sink)) return style;
    const self = this;
    const textProxy = new Proxy(style.text, {
      get(target, prop, receiver) {
        if (typeof prop === "string") {
          const cssProps = TEXT_KEY_TO_CSS_PROPS[prop];
          if (cssProps) self.addCssProps(cssProps, sink);
          else self.addAllGroups(sink);
        }
        return Reflect.get(target, prop, receiver);
      },
      ownKeys(target) {
        self.addAllGroups(sink);
        return Reflect.ownKeys(target);
      },
    });
    const rawProxy = new Proxy(style.raw, {
      get(target, prop, receiver) {
        if (typeof prop === "string") self.addCssProps([prop], sink);
        return Reflect.get(target, prop, receiver);
      },
      has(target, prop) {
        if (typeof prop === "string") self.addCssProps([prop], sink);
        return Reflect.has(target, prop);
      },
      ownKeys(target) {
        self.addAllGroups(sink);
        return Reflect.ownKeys(target);
      },
    });
    const dynProxy = style.dyn ? new Proxy(style.dyn, {
      get(target, prop, receiver) {
        if (typeof prop === "string") self.addCssProps([prop], sink);
        return Reflect.get(target, prop, receiver);
      },
      ownKeys(target) {
        self.addAllGroups(sink);
        return Reflect.ownKeys(target);
      },
    }) : undefined;
    return new Proxy(style, {
      get(target, prop, receiver) {
        if (prop === "text") return textProxy;
        if (prop === "raw") return rawProxy;
        if (prop === "dyn") return dynProxy;
        if (typeof prop === "string") {
          const cssProps = STYLE_KEY_TO_CSS_PROPS[prop];
          if (cssProps) self.addCssProps(cssProps, sink);
          else self.addAllGroups(sink);
        }
        return Reflect.get(target, prop, receiver);
      },
      ownKeys(target) {
        self.addAllGroups(sink);
        return Reflect.ownKeys(target);
      },
    });
  }

  private trackWorld(world: World, sink: Set<number>): World {
    if (!this.groupMeta) return world;
    const self = this;
    const bitsProxy = new Proxy(world.bits, {
      get(target, prop) {
        if (prop === "has") {
          return (id: string) => {
            const g = self.axisToGroup?.get(id);
            if (g !== undefined) sink.add(g);
            return target.has(id);
          };
        }
        const val = Reflect.get(target, prop, target);
        return typeof val === "function" ? val.bind(target) : val;
      },
    });
    return new Proxy(world, {
      get(target, prop, receiver) {
        if (prop === RAW_WORLD) return target;
        if (prop === "bits") return bitsProxy;
        if (prop === "width" || prop === "height" || prop === "reducedMotion") {
          for (const g of self.mediaGroups ?? []) sink.add(g);
        }
        return Reflect.get(target, prop, receiver);
      },
    });
  }

  /** Sound fixpoint: enumerates all reachable worlds of the groups read by `fn` (and any active restrictions)
   * until no new group is read. Throws `StyleAxisLimitError` if the coupled union exceeds `maxVariantAxes`. */
  private solveGroups<R>(fn: (style: ResolvedElementStyle, world: World) => R): {
    axes: VariantAxis[];
    worlds: World[];
    values: R[];
    groups: Set<number>;
  } {
    const meta = this.groupMeta!;
    const active = new Set<number>(this.alwaysActiveGroups);
    for (const r of this.restrictions) for (const g of r.groups) active.add(g);
    for (;;) {
      const activeAxes = [...active].flatMap(gi => meta.groups[gi]).sort((a, b) => axisRank(a) - axisRank(b));
      if (activeAxes.length > maxVariantAxes) {
        const props = [...new Set([...active].flatMap(gi => meta.propertiesOfGroup[gi]))].sort();
        throw new StyleAxisLimitError(this.where, activeAxes.length, props.length ? props : ["style"]);
      }
      const allWorlds = reachableWorlds(activeAxes);
      const read = new Set<number>(active);
      const filteredWorlds: World[] = [];
      const values: R[] = [];
      const prevSink = currentReadSink;
      currentReadSink = read;
      try {
        for (const w of allWorlds) {
          const trackedWorld = this.trackWorld(w, read);
          const trackedStyle = this.trackStyle(this.resolve(trackedWorld), read);
          let ok = true;
          for (const r of this.restrictions) {
            if (!r.predicate(trackedStyle, trackedWorld)) { ok = false; break; }
          }
          if (!ok) continue;
          filteredWorlds.push(w);
          values.push(fn(trackedStyle, trackedWorld));
        }
      } finally {
        currentReadSink = prevSink;
      }
      let grew = false;
      for (const g of read) {
        if (!active.has(g)) { active.add(g); grew = true; }
      }
      if (!grew) return { axes: activeAxes, worlds: filteredWorlds, values, groups: active };
    }
  }

  /** Returns every distinct style across all combinations of groups touching `cssProps` (plus always-active & restricted groups). */
  stylesFor(cssProps: readonly string[]): ResolvedElementStyle[] {
    if (!this.groupMeta) return this.all();
    const active = new Set<number>(this.alwaysActiveGroups);
    for (const r of this.restrictions) for (const g of r.groups) active.add(g);
    this.addCssProps(cssProps, active);
    const activeAxes = [...active].flatMap(gi => this.groupMeta!.groups[gi]).sort((a, b) => axisRank(a) - axisRank(b));
    if (activeAxes.length > maxVariantAxes) {
      const props = [...new Set([...active].flatMap(gi => this.groupMeta!.propertiesOfGroup[gi]))].sort();
      throw new StyleAxisLimitError(this.where, activeAxes.length, props.length ? props : ["style"]);
    }
    const unique = new Map<ResolvedElementStyle, true>();
    for (const w of reachableWorlds(activeAxes)) {
      const s = this.resolve(w);
      if (this.restrictions.every(r => r.predicate(s, w))) unique.set(s, true);
    }
    return [...unique.keys()];
  }

  styleAt(index: number): ResolvedElementStyle {
    return this.cache[index] ??= this.resolve(this.worlds[index]);
  }

  /** Every distinct style the element can have. */
  all(): ResolvedElementStyle[] {
    if (this.groupMeta) {
      const seen = new Set<string>();
      const out: ResolvedElementStyle[] = [];
      const add = (w: World) => {
        const k = `${[...w.bits].sort().join(",")}|${w.width}|${w.height}|${w.reducedMotion}`;
        if (seen.has(k)) return;
        seen.add(k);
        const s = this.resolve(w);
        if (this.restrictions.every(r => r.predicate(s, w))) out.push(s);
      };
      for (const g of this.groupMeta.groups) for (const w of reachableWorlds(g)) add(w);
      return out.length ? out : [this.styleAt(0)];
    }
    const unique = new Map<ResolvedElementStyle, true>();
    this.worlds.forEach((_, index) => unique.set(this.styleAt(index), true));
    return [...unique.keys()];
  }

  any(predicate: (style: ResolvedElementStyle, world: World) => boolean): boolean {
    if (this.groupMeta) return this.solveGroups(predicate).values.some(Boolean);
    return this.worlds.some((world, index) => predicate(this.styleAt(index), world));
  }

  every(predicate: (style: ResolvedElementStyle, world: World) => boolean): boolean {
    if (this.groupMeta) return this.solveGroups(predicate).values.every(Boolean);
    return this.worlds.every((world, index) => predicate(this.styleAt(index), world));
  }

  /** Evaluates `project` across all reachable worlds of the groups it reads. */
  collect<R>(project: (style: ResolvedElementStyle, world: World) => R): R[] {
    if (this.groupMeta) return this.solveGroups(project).values;
    return this.worlds.map((world, index) => project(this.styleAt(index), world));
  }

  /** The same variants with extra axes (of a parent) and/or styles rewritten by `change`. */
  extend(extra: VariantAxis[], change?: (style: ResolvedElementStyle, world: World) => ResolvedElementStyle, where?: string) {
    const mergedAxes = [...this.axes, ...extra];
    let mergedMeta: StyleGroupMeta | undefined;
    const mergedAlways = new Set<number>(this.alwaysActiveGroups);
    if (this.groupMeta || mergedAxes.length > maxVariantAxes) {
      let baseGroups: VariantAxis[][];
      let baseProps: string[][];
      if (this.groupMeta) {
        baseGroups = this.groupMeta.groups;
        baseProps = this.groupMeta.propertiesOfGroup;
      } else if (this.getGroupMeta) {
        const computed = this.getGroupMeta();
        baseGroups = computed.groups;
        baseProps = computed.propertiesOfGroup;
      } else {
        // Unknown property labels for base axes: mark unconditionally active so styles are never silently lost.
        baseGroups = this.axes.length ? [this.axes] : [];
        baseProps = this.axes.length ? [["style"]] : [];
        if (this.axes.length) mergedAlways.add(0);
      }
      const seen = new Set(baseGroups.flat().map(a => a.id));
      const added = extra.filter(a => !seen.has(a.id));
      if (added.length) {
        mergedAlways.add(baseGroups.length);
        mergedMeta = {
          groups: [...baseGroups, added],
          propertiesOfGroup: [...baseProps, ["parent"]],
        };
      } else {
        mergedMeta = { groups: baseGroups, propertiesOfGroup: baseProps };
      }
    }
    const self = this;
    const nextResolve = change
      ? (world: World) => {
          const inner = self.resolve(world);
          return change(currentReadSink ? self.trackStyle(inner, currentReadSink) : inner, world);
        }
      : this.resolve;
    return new StyleVariants(mergedAxes, nextResolve, where ?? this.where, undefined, mergedMeta, this.restrictions, mergedAlways, this.getGroupMeta);
  }

  /** The same variants with every style rewritten. */
  override(change: (style: ResolvedElementStyle) => ResolvedElementStyle): StyleVariants {
    const self = this;
    return new StyleVariants(
      this.axes,
      world => {
        const inner = self.resolve(world);
        return change(currentReadSink ? self.trackStyle(inner, currentReadSink) : inner);
      },
      this.where, this.worlds, this.groupMeta, this.restrictions, this.alwaysActiveGroups, this.getGroupMeta,
    );
  }

  /** Only the worlds where `predicate` holds, so that expressions stay minimal inside that branch. */
  restrict(predicate: (style: ResolvedElementStyle, world: World) => boolean): StyleVariants {
    if (this.groupMeta) {
      const solved = this.solveGroups(predicate);
      if (solved.values.every(Boolean)) return this;
      return new StyleVariants(
        this.axes,
        this.resolve,
        this.where,
        solved.worlds.filter((_, i) => solved.values[i]),
        this.groupMeta,
        [...this.restrictions, { predicate, groups: solved.groups }],
        this.alwaysActiveGroups,
        this.getGroupMeta,
      );
    }
    const worlds = this.worlds.filter((world, index) => predicate(this.styleAt(index), world));
    return worlds.length === this.worlds.length ? this : new StyleVariants(this.axes, this.resolve, this.where, worlds, this.groupMeta, this.restrictions, this.alwaysActiveGroups, this.getGroupMeta);
  }

  decide(project: (style: ResolvedElementStyle, world: World) => string): Decision {
    if (this.groupMeta) {
      const { axes, worlds, values } = this.solveGroups(project);
      return buildDecisionTree(axes, worlds, values);
    }
    const values = this.worlds.map((world, index) => project(this.styleAt(index), world));
    return buildDecisionTree(this.axes, this.worlds, values);
  }

  varies(project: (style: ResolvedElementStyle, world: World) => string): boolean {
    return "axis" in this.decide(project);
  }

  expr(project: (style: ResolvedElementStyle, world: World) => string): string {
    return renderDecision(this.decide(project));
  }
}

function buildDecisionTree(axes: VariantAxis[], worlds: World[], values: string[]): Decision {
  const build = (indices: number[], from: number): Decision => {
    const first = values[indices[0]];
    if (indices.every(index => values[index] === first)) return { value: first };
    const agrees = (decision: Decision, over: number[]) =>
      over.every(index => evaluateDecision(decision, worlds[index]) === values[index]);
    for (let position = from; position < axes.length; position++) {
      const axis = axes[position];
      const on = indices.filter(index => worlds[index].bits.has(axis.id));
      const off = indices.filter(index => !worlds[index].bits.has(axis.id));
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
  if (!worlds.length) throw new Error("Kiln internal error: no reachable style variant");
  return build(worlds.map((_, index) => index), 0);
}

/** Copies `maxLines` of rules into a pseudo declaration so that the one cascade decides it too. */
export function withMaxLines(css: CssIr | undefined): CssIr | undefined {
  if (!css || !css.modules.some(module => module.rules.some(rule => rule.maxLines !== undefined))) return css;
  // One object for one input: what is kept by the sheet is found again.
  let copy = withLines.get(css);
  if (!copy) withLines.set(css, copy = {
    ...css,
    modules: css.modules.map(module => ({
      ...module,
      rules: module.rules.map(rule => rule.maxLines === undefined ? rule : {
        ...rule,
        declarations: { ...rule.declarations, [maxLinesProperty]: { css: String(rule.maxLines) } as CssValue },
      }),
    })),
  });
  return copy;
}

const withLines = new WeakMap<CssIr, CssIr>();

export interface ElementState {
  style: ResolvedElementStyle;
  declarations: Record<string, CssValue>;
  /** The cascade of `::placeholder`, when a rule of the element has it. */
  placeholder?: Record<string, CssValue>;
}

/** `ElementRules.at` of a whole project, by its CSS (one build), theme table and what tells elements apart. */
const resolvedStates = new WeakMap<object, WeakMap<object, Map<string, Map<string, ElementState>>>>();

const motions = new WeakMap<Record<string, CssValue>, ReturnType<typeof motion>>();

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
  private cache: Map<string, ElementState> | undefined;
  private readonly conditionalScoped: string[];
  private readonly project: CssIr | undefined;
  private readonly ownFiles: string[];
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
    /** `.a:state` of the elements above which the rules of this element can ask for. */
    ancestors: readonly { key: string; kt: string }[] = [],
    /** The CSS of the whole project: with it the resolved states are shared by all elements which look alike. */
    project?: CssIr,
  ) {
    this.project = project;
    this.ownFiles = ownSheets.map(sheet => sheet.file);
    this.css = css;
    this.tag = tag;
    this.baseScoped = baseScoped;
    this.conditionalScoped = conditionals.map(entry => entry.scoped);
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
      ...ancestors.map(({ key, kt }) => ({ id: `a:${owner}:${key}`, kind: "ancestor" as const, state: key, owner, kt })),
      ...this.classAxes.map(entry => entry.axis),
      ...this.media.map(entry => mediaAxis(entry)),
    ];
  }

  /**
   * The states of all elements of the project which the cascade cannot tell apart: every print of a module,
   * and every function of a component in it, asks for the same ones. By the sheet object, so one build only.
   */
  private sharedStates(): Map<string, ElementState> {
    if (!this.project) return new Map();
    let byTheme = resolvedStates.get(this.project);
    if (!byTheme) resolvedStates.set(this.project, byTheme = new WeakMap());
    let bySignature = byTheme.get(themeTable());
    if (!bySignature) byTheme.set(themeTable(), bySignature = new Map());
    // Everything `at` reads beside its own key. The sheets of `css` are told apart by their files.
    const signature = JSON.stringify([this.ownFiles, this.tag, this.inBlock ?? "", this.raised,
      this.baseScoped, this.conditionalScoped]);
    let states = bySignature.get(signature);
    if (!states) bySignature.set(signature, states = new Map());
    return states;
  }

  axis(state: string): VariantAxis | undefined {
    return this.axes.find(axis => axis.kind === "state" && axis.state === state);
  }

  at(world: World, starting = false): ElementState {
    const rawWorld = (world as World & { [RAW_WORLD]?: World })[RAW_WORLD] ?? world;
    const classes = [
      ...this.baseScoped,
      ...this.classAxes.filter(entry => rawWorld.bits.has(entry.axis.id)).map(entry => entry.scoped),
    ];
    const states = this.states.filter(state => rawWorld.bits.has(this.axis(state)!.id));
    const leaving = states.includes("leaving");
    const above = this.axes.filter(axis => axis.kind === "ancestor" && rawWorld.bits.has(axis.id)).map(axis => axis.state!);
    const context = {
      classes,
      states,
      ancestors: above,
      leaving,
      starting,
      width: rawWorld.width,
      height: rawWorld.height,
      reducedMotion: rawWorld.reducedMotion,
    };
    // Media points which give the same matches give the same cascade.
    const matched = this.media.map(media => Number(matchesMedia(media, rawWorld))).join("");
    const key = `${starting}|${classes.join(" ")}|${states.join(" ")}|${above.join(" ")}|${matched}`;
    const cache = this.cache ??= this.sharedStates();
    let found = cache.get(key);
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
      let placeholder: Record<string, CssValue> | undefined;
      if (this.hasPlaceholder && this.css && classes.length) {
        const ph = placeholder = cascade(this.css, { ...context, pseudoElement: "placeholder" });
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
      found = { declarations, style, ...(placeholder ? { placeholder } : {}) };
      cache.set(key, found);
    }
    return found;
  }

  motionAt(world: World, keyframes: Keyframes[]) {
    // Tokenised once for one set of declarations; the keyframes are those of the sheets of this element.
    const { declarations } = this.at(world);
    let found = motions.get(declarations);
    if (!found) motions.set(declarations, found = motion(declarations, keyframes));
    return found;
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
      const declProps = Object.keys(rule.declarations);
      if (!declProps.length) continue;
      const ruleMediaIdxs = rule.media.map(m => idxById.get(mediaAxisId(m))).filter((i): i is number => i !== undefined);
      for (const sel of rule.selectors) {
        const classIdxs = classIdxByScoped.get(sel.scoped);
        const matchesBase = baseSet.has(sel.scoped);
        if (!classIdxs && !matchesBase) continue;
        const stateIdx = sel.state !== "default" ? idxById.get(this.axis(sel.state)?.id ?? "") : undefined;
        const involved: number[] = [...ruleMediaIdxs];
        if (sel.ancestor) {
          const key = ancestorKey(sel.ancestor);
          const idx = this.axes.findIndex(axis => axis.kind === "ancestor" && axis.state === key);
          // No element above can give this condition: the rule never applies here.
          if (idx < 0) continue;
          involved.push(idx);
        }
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

  variants(where?: string, options?: { forceDecompose?: boolean }): StyleVariants {
    const decompose = options?.forceDecompose ?? (forceDecomposeAll || this.axes.length > maxVariantAxes);
    const meta = decompose && this.axes.length > 0 ? this.axisGroups() : undefined;
    return new StyleVariants(this.axes, world => this.at(world).style, where, undefined, meta, [], new Set(), () => this.axisGroups());
  }

  mediaVariants(where?: string): StyleVariants {
    const media = this.axes.filter(axis => axis.kind === "media");
    if (media.length > maxVariantAxes) {
      throw new StyleAxisLimitError(where ?? "element", media.length, ["media"]);
    }
    return new StyleVariants(media, world => this.at(world).style, where);
  }
}
