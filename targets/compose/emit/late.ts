/**
 * KILN-91: which conditions of an element a composition need not read. A state which changes only what is
 * painted or how it is layered is read by the draw and layer blocks; what the change is comes from the core.
 */
import { changeKinds, conditionChanges, type Keyframes } from "@plasma-media/kiln-core/style";
import { reachableWorlds } from "@plasma-media/kiln-core/parse";
import { decisionAxes, maxVariantAxes, type ElementRules, type StyleVariants, type VariantAxis, type World }
  from "./styles/variants.ts";
import { isStockBorder, ktBorderModifier, ktLayerBlock, ktLayerProps, ktPaintGroup } from "./styles/layout.ts";
import { ktComposeShape, ktCorners, ktDoubleEdges, ktDp, ktShadowShape, isAllZeroDouble, isAllZeroEdges }
  from "./styles/styles.ts";
import { readsTheme, themeRef } from "./styles/theme-colors.ts";
import type { ResolvedElementStyle } from "./styles/styles.ts";

/** States which the runtime changes on its own. `disabled` and `leaving` are inputs of the composition. */
const interactive = new Set(["hover", "active", "focus", "focus-visible", "focus-within"]);

/** Whether a property can change without a composition: it is drawn, layered, or it is a depth given at placement. */
const readLate = (property: string) =>
  property === "z-index" || changeKinds[property] === "paint" || changeKinds[property] === "layer";

/** What a caller of a component never takes from the style of its root: the root paints it itself. */
const callerBlind = new Set(["backgroundColor", "backgrounds", "shadows", "opacity", "transform", "transformOrigin",
  "borderColors", "borderStyles", "radii", "filters", "clipPolygon", "maskImage", "zIndex", "objectFit",
  "placeholderColor", "placeholderOpacity", "text.colorKt", "text.caretKt", "text.underline", "text.color-bit"]);

/** What the emitted Kotlin can read late without another look. */
const lateFields = new Set(["backgroundColor", "opacity", "transform", "transformOrigin", "shadows", "borderColors",
  "zIndex", "text.colorKt", "text.color-bit"]);

export interface Fates {
  /** Axes read where they are drawn. */
  late: ReadonlySet<string>;
  /** Axes which change nothing: they are neither declared nor read. */
  dead: ReadonlySet<string>;
}

/** The names of the fields of two styles which differ; the colour bit of `text.declared` stands apart. */
function differing(a: ResolvedElementStyle, b: ResolvedElementStyle, colorBit: number, into: Set<string>): void {
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof ResolvedElementStyle>) {
    if (key === "raw" || key === "dyn") continue;
    if (key !== "text") {
      if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) into.add(key);
      continue;
    }
    for (const name of new Set([...Object.keys(a.text), ...Object.keys(b.text)]) as Set<keyof typeof a.text>) {
      if (JSON.stringify(a.text[name]) === JSON.stringify(b.text[name])) continue;
      if (name !== "declared") into.add(`text.${name}`);
      else {
        if ((a.text.declared ^ b.text.declared) & colorBit) into.add("text.color-bit");
        if ((a.text.declared ^ b.text.declared) & ~colorBit) into.add("text.declared");
      }
    }
  }
}

/** The fields of the style which switching one axis changes, over all the worlds of the element. */
function fieldsOf(rules: ElementRules, worlds: World[], id: string, colorBit: number): Set<string> {
  const key = (world: World) => JSON.stringify([[...world.bits].filter(bit => bit !== id).sort(), world.width,
    world.height, world.reducedMotion]);
  const without = new Map(worlds.filter(world => !world.bits.has(id)).map(world => [key(world), world]));
  const fields = new Set<string>();
  for (const world of worlds) {
    if (!world.bits.has(id)) continue;
    // A world which only this axis can give is compared with every world which lacks it.
    const same = without.get(key(world));
    for (const other of same ? [same] : without.values()) {
      differing(rules.at(world).style, rules.at(other).style, colorBit, fields);
    }
  }
  return fields;
}

function worldsOf(rules: ElementRules): World[] | null {
  return rules.axes.length <= maxVariantAxes ? reachableWorlds(rules.axes) : null;
}

/** The axes of a component root which its caller can tell apart; the rest stay out of `__kiln_v`. */
export function callerAxes(rules: ElementRules, colorBit: number): (axis: VariantAxis) => boolean {
  const worlds = worldsOf(rules);
  return axis => !worlds || [...fieldsOf(rules, worlds, axis.id, colorBit)].some(field => !callerBlind.has(field));
}

/**
 * `ink`: whether the text colour of this element can be handed to its texts late, which the tags that draw
 * with a plain value cannot.
 */
export function conditionFates(rules: ElementRules, keyframes: Keyframes[], colorBit: number, ink: boolean): Fates {
  const late = new Set<string>(), dead = new Set<string>();
  const worlds = worldsOf(rules);
  if (!worlds) return { late, dead };
  // An absolute element may be wrapped, and then the wrapper carries its `z-index`.
  const absolute = worlds.some(world => rules.at(world).style.position === "absolute");
  const moved = new Set(worlds.flatMap(world => {
    const { transitions, animations } = rules.motionAt(world, keyframes);
    return [...transitions.map(item => item.property),
      ...animations.flatMap(item => item.frames.flatMap(frame => Object.keys(frame.declarations)))];
  }));
  for (const axis of rules.axes) {
    if (axis.kind !== "ancestor" && !(axis.kind === "state" && interactive.has(axis.state!))) continue;
    const { properties } = conditionChanges(worlds, axis.id,
      world => rules.at(world).declarations, world => rules.at(world).placeholder ?? {});
    const fields = fieldsOf(rules, worlds, axis.id, colorBit);
    if (!properties.size && !fields.size) {
      dead.add(axis.id);
      continue;
    }
    if (![...properties].every(readLate)) continue;
    // A value in motion is read by the composition which starts its transition.
    if (moved.has("all") || [...properties].some(property => moved.has(property))) continue;
    const supported = (field: string) => lateFields.has(field) && (ink || !field.startsWith("text.")) &&
      !(absolute && field === "zIndex");
    if (![...fields].every(supported)) continue;
    // A colour of the theme which is a part of a larger expression is read while composing.
    const themed = worlds.some(world => {
      const style = rules.at(world).style;
      const composed = (kt: string | null | undefined) => Boolean(kt && readsTheme(kt) && themeRef(kt) === null);
      return fields.has("shadows") && style.shadows.some(shadow => composed(shadow.color)) ||
        fields.has("borderColors") && style.borderColors.some(color => readsTheme(color)) ||
        fields.has("backgroundColor") && composed(style.backgroundColor?.kt) ||
        fields.has("text.colorKt") && composed(style.text.colorKt);
    });
    // Two painters of a border do not rasterise alike: one element keeps to one.
    const stock = new Set(worlds.map(world => rules.at(world).style).filter(style => !isAllZeroDouble(style.borderWidths))
      // `kilnLateStockBorder` draws a rectangle and a rounded one.
      .map(style => isStockBorder(style) && (isAllZeroEdges(style.radii) || ktComposeShape(style.radii) !== null)));
    const mixed = fields.has("borderColors") && (stock.size > 1 ||
      stock.has(false) && worlds.some(world => isStockBorder(rules.at(world).style)));
    if (!themed && !mixed) late.add(axis.id);
  }
  return { late, dead };
}

/** Whether a projection of the style of an element reads one of its late axes. */
export const readsLate = (variants: StyleVariants, late: ReadonlySet<string>,
  project: (s: ResolvedElementStyle) => string) =>
  late.size > 0 && decisionAxes(variants.decide(project)).some(axis => late.has(axis.id));

export interface LateWriter {
  variants: StyleVariants;
  /** A modifier chain chosen while composing. */
  part(project: (s: ResolvedElementStyle) => string): string;
  /** The name of a themed colour of this element, to be called where it is painted. */
  ref(themed: string): string;
}

/** A colour expression for a draw block. */
const inkOf = (io: LateWriter, kt: string) => {
  const themed = themeRef(kt);
  return themed ? `${io.ref(themed)}()` : kt;
};

/** A lambda which is not remembered: it costs no slot, and the node takes it when the composition runs. */
const block = (body: string) => `@androidx.compose.runtime.DontMemoize { ${body} }`;

const layerDefaults: Record<string, string> = {
  alpha: "1f", scaleX: "1f", scaleY: "1f", translationX: "0f", translationY: "0f", rotationZ: "0f",
  transformOrigin: "TransformOrigin.Center",
};

function lateLayers(io: LateWriter, image: boolean): string {
  const { variants } = io;
  const layers = variants.collect(s => ktLayerProps(s));
  const count = Math.max(0, ...layers.map(layer => layer.length));
  // As `ktPaintGroup` does for a picture which only fades.
  const modulate = image && variants.every(s => [1, 2, 3, 4, 5].every(group => ktPaintGroup(s, group, { isImage: true }) === ""));
  return Array.from({ length: count }, (_, position) => {
    const names = Object.keys(layerDefaults).filter(name => layers.some(layer => layer[position]?.has(name)));
    const ops = new Map(names.map(name => [name,
      variants.expr(s => ktLayerProps(s)[position]?.get(name) ?? layerDefaults[name]!)]));
    const strategy = modulate && position === 0 && names.includes("alpha")
      ? "this.compositingStrategy = CompositingStrategy.ModulateAlpha; " : "";
    return `.graphicsLayer ${block(strategy + ktLayerBlock(ops))}`;
  }).join("");
}

/** Shadows as blocks: a variant which has fewer of them draws the rest transparent. */
function lateShadows(io: LateWriter, inset: boolean): string {
  const { variants } = io;
  const of = (s: ResolvedElementStyle) => s.shadows.filter(shadow => shadow.inset === inset).reverse();
  const count = Math.max(0, ...variants.collect(s => of(s).length));
  const shape = variants.expr(s => ktShadowShape(s.radii));
  return Array.from({ length: count }, (_, index) => {
    const value = (project: (shadow: ResolvedElementStyle["shadows"][number]) => string, none: string) =>
      variants.expr(s => of(s)[index] ? project(of(s)[index]!) : none);
    const length = (name: "blur" | "spread" | "x" | "y") => `(${value(shadow => ktDp(shadow[name]), "0.dp")}).toPx()`;
    const color = value(shadow => inkOf(io, shadow.color), "Color.Transparent");
    return `.${inset ? "innerShadow" : "dropShadow"}(${shape}) ${block([
      `this.radius = ${length("blur")}`, `this.spread = ${length("spread")}`,
      `this.offset = androidx.compose.ui.geometry.Offset(${length("x")}, ${length("y")})`, `this.color = ${color}`,
    ].join("; "))}`;
  }).join("");
}

function lateFill(io: LateWriter): string {
  const { variants } = io;
  const color = variants.expr(s => s.backgroundColor && s.backgroundColor.alpha > 0
    ? inkOf(io, s.backgroundColor.kt) : "Color.Transparent");
  if (variants.every(s => isAllZeroEdges(s.radii))) return `.drawBehind ${block(`this.drawRect(${color})`)}`;
  const shape = variants.expr(s => ktShadowShape(s.radii));
  return `.drawBehind ${block(`this.drawOutline((${shape}).createOutline(this.size, this.layoutDirection, this), ${color})`)}`;
}

function lateBorder(io: LateWriter): string {
  const { variants } = io;
  if (variants.every(s => isAllZeroDouble(s.borderWidths))) return "";
  if (variants.every(s => isAllZeroDouble(s.borderWidths) || isStockBorder(s))) {
    // The same drawing as `border` of Compose, with a colour asked for in the draw phase.
    const width = variants.expr(s => ktDp(s.borderWidths[0]));
    const shape = variants.expr(s => ktShadowShape(s.radii));
    const color = variants.expr(s => isAllZeroDouble(s.borderWidths) ? "Color.Transparent" : s.borderColors[0]!);
    return `.kilnLateStockBorder(${width}, ${shape}) ${block(color)}`;
  }
  const widths = variants.expr(s => ktDoubleEdges(s.borderWidths));
  const corners = variants.expr(s => ktCorners(s.radii));
  const edges = [0, 1, 2, 3].map(side => `KilnBorder(${variants.expr(s => s.borderColors[side]!)}, KilnBorderStyle.${
    variants.expr(s => s.borderStyles[side] === "dashed" ? "Dashed" : "Solid")})`);
  return `.kilnLateBorder(${widths}, ${corners}) ${block(`LayoutEdges(${edges.join(", ")})`)}`;
}

/**
 * One paint group, in the order of `ktPaintGroup`, of an element with late axes: the part of it which they
 * change is read by a draw or layer block, the rest is chosen while composing as before.
 */
export function latePaint(io: LateWriter, late: ReadonlySet<string>, group: number,
  opts: { includeClip?: boolean; isImage?: boolean }): string {
  const { variants } = io;
  const whole = (s: ResolvedElementStyle) => ktPaintGroup(s, group, opts);
  if (!readsLate(variants, late, whole)) return io.part(whole);
  if (group === 0) return lateLayers(io, Boolean(opts.isImage));
  if (group === 1) return io.part(s => ktPaintGroup({ ...s, shadows: [] }, 1, opts)) + lateShadows(io, false);
  if (group === 2) {
    const color = readsLate(variants, late, s => ktPaintGroup({ ...s, backgrounds: [] }, 2, opts));
    return color ? lateFill(io) + io.part(s => ktPaintGroup({ ...s, backgroundColor: null }, 2, opts)) : io.part(whole);
  }
  if (group === 3) return lateShadows(io, true);
  if (group === 5) {
    return readsLate(variants, late, s => ktBorderModifier(s)) ? lateBorder(io) : io.part(whole);
  }
  throw new Error(`Kiln internal error: paint group ${group} cannot be read late`);
}
