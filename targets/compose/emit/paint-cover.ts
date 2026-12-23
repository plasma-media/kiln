/**
 * KILN-22: which elements of one child list are fully covered and which static dimming layers can be
 * baked into the pictures under them. A pure analysis of the UI tree and its CSS: the emitter only
 * turns the plan into runtime calls, and the runtime adds the conditions known while running
 * (the picture is loaded, has no alpha, its `opacity` transition is over).
 *
 * Recognised shape, in source order among the children of one element:
 *   picture — one absolute `Box` holding only covering pictures, or consecutive covering pictures
 *             (`Image`, `<Show>` of one `Image`, opaque solid `Box`), all of one static rectangle;
 *   scrims  — immediately following static `Box`es which only paint a colour or an axial gradient
 *             inside that rectangle.
 */
import type { Keyframes } from "@plasma-media/kiln-core/style";
import type { UiNode } from "@plasma-media/kiln-core/parse";
import { reachableWorlds } from "@plasma-media/kiln-core/parse";
import { ktAxialGradientStrip, ktDouble, type ParsedLength, type ResolvedElementStyle } from "./styles/styles.ts";
import type { ElementRules, VariantAxis, World } from "./styles/variants.ts";

type Tag = Extract<UiNode, { kind: "tag" }>;

export type KilnPaintMode = "none" | "cull" | "bake" | "all";

/** Temporary build switch of KILN-22, to be removed after the TV measurement. */
export function kilnPaintMode(): KilnPaintMode {
  const value = process.env.KILN_PAINT || "all";
  if (value === "none" || value === "cull" || value === "bake" || value === "all") return value;
  throw new Error("KILN_PAINT must be none, cull, bake or all");
}

export interface CoverGroup {
  /** The list element before which the group has to be declared. */
  anchor: UiNode;
  /** Number of picture layers, in paint order. */
  layers: number;
  /** The `Box` around the pictures, when there is one. */
  wrapper: Tag | null;
  /** `@media` axes of every participant. */
  axes: VariantAxis[];
  /** Kotlin arguments `width`, `height` of the picture and its `scrims` in one `@media` world. */
  size(world: World): { width: string; height: string };
  scrims(world: World): string;
  scrimNodes: Tag[];
}

export type CoverRole =
  | { kind: "wrapper"; group: CoverGroup }
  | { kind: "image"; group: CoverGroup; layer: number }
  | { kind: "solid"; group: CoverGroup; layer: number }
  | { kind: "scrim"; group: CoverGroup };

export interface CoverEnv {
  rules(node: Tag): ElementRules;
  keyframes: Keyframes[];
}

export interface CoverPlan {
  groups: CoverGroup[];
  roles: Map<UiNode, CoverRole>;
  /** Why a sibling which follows a picture is not baked into it. */
  rejected: { node: UiNode; reason: string }[];
}

interface Rect { x: number; y: number; w: number; h: number }

const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const inside = (inner: Rect, outer: Rect) => inner.x >= outer.x && inner.y >= outer.y &&
  inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;

const staticDp = (length: ParsedLength | null): number | null =>
  length && length.percent === null && !length.dyn ? length.dp : null;
const zero = (length: ParsedLength | null) => length !== null && length.dp === 0 && !length.percent && !length.dyn;

/** Why a box cannot take part at all, whatever it paints. */
function shapeProblem(s: ResolvedElementStyle): string | null {
  if (s.isHidden || s.visibilityHidden) return "hidden";
  if (s.position !== "absolute") return "not absolute";
  if (!s.radii.every(zero)) return "rounded corners";
  if (s.transform.length) return "transform";
  if (s.filters.length) return "filter";
  if (s.maskImage) return "mask";
  if (s.clipPolygon.length) return "clip-path";
  if (s.shadows.length) return "shadow";
  if (s.borderWidths.some(width => width !== 0)) return "border";
  if (!s.padding.every(zero)) return "padding";
  if (!s.margin.every(zero)) return "margin";
  if (s.zIndex !== null) return "z-index";
  if (s.aspectRatio !== null || s.minWidth || s.minHeight || s.maxWidth || s.maxHeight) return "size constraints";
  return null;
}

function rectOf(s: ResolvedElementStyle): Rect | null {
  const [top, , , left] = s.inset;
  const x = staticDp(left), y = staticDp(top), w = staticDp(s.width), h = staticDp(s.height);
  return x === null || y === null || w === null || h === null || w <= 0 || h <= 0 ? null : { x, y, w, h };
}

/** A participant: its rules and its geometry in every world, or the reason against it. */
function box(
  node: Tag,
  env: CoverEnv,
  options: { image?: boolean },
): { rules: ElementRules; rect(world: World): Rect; style(world: World): ResolvedElementStyle } | string {
  const rules = env.rules(node);
  if (rules.axes.some(axis => axis.kind !== "media")) return "depends on a signal or a state";
  if (node.attributes.class && node.attributes.class.kind !== "classes") return "dynamic class";
  if (rules.hasStarting && !options.image) return "transition";
  for (const world of reachableWorlds(rules.axes)) {
    const style = rules.at(world).style;
    const problem = shapeProblem(style);
    if (problem) return problem;
    if (!rectOf(style)) return "geometry is not static";
    const moving = rules.motionAt(world, env.keyframes);
    if (moving.animations.length || moving.transitions.some(t => !options.image || t.property !== "opacity")) {
      return "transition";
    }
  }
  return {
    rules,
    rect: world => rectOf(rules.at(world).style)!,
    style: world => rules.at(world).style,
  };
}

const flat = (nodes: UiNode[]): UiNode[] =>
  nodes.flatMap(node => node.kind === "fragment" ? flat(node.children) : [node]);

const childrenOf = (node: Tag): UiNode[] =>
  flat(node.children.map(child => child.kind === "callback" ? child.body : child));

/** Elements which are never shown paint nothing and do not stand between others. */
const paintsNothing = (node: UiNode, env: CoverEnv): boolean => node.kind === "tag" && node.category === "primitive" &&
  env.rules(node).variants().all().every(s => s.isHidden);

interface Layer { element: UiNode; node: Tag; kind: "image" | "solid"; box: Exclude<ReturnType<typeof box>, string> }

/** `Image`, `<Show>` of one `Image`, or an opaque solid `Box`. */
function layerOf(element: UiNode, env: CoverEnv): Layer | null {
  if (element.kind !== "tag") return null;
  let node: Tag = element;
  if (element.category === "flow" && element.name === "Show" && !element.attributes.fallback) {
    const inner = childrenOf(element);
    if (inner.length !== 1 || inner[0].kind !== "tag" || inner[0].name !== "Image") return null;
    node = inner[0];
  }
  if (node.category !== "primitive") return null;
  if (node.name === "Image") {
    const found = box(node, env, { image: true });
    if (typeof found === "string") return null;
    const cover = reachableWorlds(found.rules.axes).every(world => found.style(world).objectFit === "cover");
    return cover ? { element, node, kind: "image", box: found } : null;
  }
  if (node !== element || node.name !== "Box" || childrenOf(node).length) return null;
  if (Object.keys(node.attributes).some(name => name !== "class" && name !== "id")) return null;
  const found = box(node, env, {});
  if (typeof found === "string") return null;
  const opaque = reachableWorlds(found.rules.axes).every(world => {
    const s = found.style(world);
    return s.opacity === 1 && s.backgroundColor?.alpha === 1 && !s.backgrounds.length;
  });
  return opaque ? { element, node, kind: "solid", box: found } : null;
}

/** A static element which only paints a colour or an axial gradient, or the reason against it. */
function scrimOf(element: UiNode, env: CoverEnv) {
  if (element.kind !== "tag" || element.category !== "primitive") {
    return element.kind === "tag" && element.category === "flow" ? "condition or list" : "not a plain element";
  }
  if (element.name !== "Box") return "not a Box";
  if (childrenOf(element).length) return "has children";
  const attributes = Object.keys(element.attributes).filter(name => name !== "class" && name !== "id");
  if (attributes.some(name => name.startsWith("on") || name === "ref")) return "handler";
  if (attributes.length) return "has attributes";
  const found = box(element, env, {});
  if (typeof found === "string") return found;
  for (const world of reachableWorlds(found.rules.axes)) {
    const s = found.style(world);
    if (s.opacity !== 1) return "opacity";
    if (s.overflowHidden) return "overflow";
    if (s.backgrounds.length) {
      const strip = ktAxialGradientStrip(s.backgrounds);
      if (!strip || strip.duplicate) return "background is not an axial gradient";
    } else if (!s.backgroundColor?.alpha) return "paints nothing";
  }
  return { node: element, box: found };
}

/** A `Box` which holds only covering pictures of its own size. */
function wrapperOf(element: UiNode, env: CoverEnv) {
  if (element.kind !== "tag" || element.category !== "primitive" || element.name !== "Box") return null;
  if (Object.keys(element.attributes).some(name => name !== "class" && name !== "id")) return null;
  const children = childrenOf(element).filter(child => !paintsNothing(child, env));
  if (!children.length) return null;
  const found = box(element, env, {});
  if (typeof found === "string") return null;
  const layers = children.map(child => layerOf(child, env));
  if (layers.some(layer => !layer) || !layers.some(layer => layer!.kind === "image")) return null;
  const fits = reachableWorlds([...found.rules.axes, ...layers.flatMap(layer => layer!.box.rules.axes)]).every(world => {
    const outer = found.rect(world);
    return found.style(world).opacity === 1 &&
      layers.every(layer => sameRect(layer!.box.rect(world), { x: 0, y: 0, w: outer.w, h: outer.h }));
  });
  return fits ? { node: element, box: found, layers: layers as Layer[] } : null;
}

function planList(list: UiNode[], env: CoverEnv, plan: CoverPlan): Set<UiNode> {
  const elements = list.filter(element => !paintsNothing(element, env));
  const used = new Set<UiNode>();
  for (let start = 0; start < elements.length; start++) {
    const wrapper = wrapperOf(elements[start], env);
    let layers: Layer[];
    let next = start + 1;
    if (wrapper) {
      layers = wrapper.layers;
    } else {
      const first = layerOf(elements[start], env);
      if (!first || first.kind !== "image") continue;
      layers = [first];
      for (; next < elements.length; next++) {
        const layer = layerOf(elements[next], env);
        if (!layer) break;
        const axes = [...first.box.rules.axes, ...layer.box.rules.axes];
        if (!reachableWorlds(axes).every(world => sameRect(first.box.rect(world), layer.box.rect(world)))) break;
        layers.push(layer);
      }
    }
    const picture = (world: World) => wrapper ? wrapper.box.rect(world) : layers[0].box.rect(world);
    const scrims: Exclude<ReturnType<typeof scrimOf>, string>[] = [];
    // A scrim is baked into pictures only; a solid layer above them has to stay below the scrims.
    for (; next < elements.length; next++) {
      const scrim = scrimOf(elements[next], env);
      if (typeof scrim === "string") {
        plan.rejected.push({ node: elements[next], reason: scrim });
        break;
      }
      const axes = [...scrim.box.rules.axes, ...layers[0].box.rules.axes, ...(wrapper?.box.rules.axes ?? [])];
      if (!reachableWorlds(axes).every(world => inside(scrim.box.rect(world), picture(world)))) {
        plan.rejected.push({ node: elements[next], reason: "reaches beyond the picture" });
        break;
      }
      scrims.push(scrim);
    }
    const filled = wrapper && reachableWorlds(wrapper.box.rules.axes).some(world => {
      const s = wrapper.box.style(world);
      return Boolean(s.backgroundColor?.alpha);
    });
    if (!scrims.length && !filled && layers.length < 2) continue;

    const axes = new Map<string, VariantAxis>();
    for (const rules of [...layers.map(l => l.box.rules), ...scrims.map(s => s.box.rules),
      ...(wrapper ? [wrapper.box.rules] : [])]) for (const axis of rules.axes) axes.set(axis.id, axis);
    const group: CoverGroup = {
      anchor: elements[start],
      layers: layers.length,
      wrapper: wrapper?.node ?? null,
      axes: [...axes.values()],
      size: world => ({ width: ktDouble(picture(world).w), height: ktDouble(picture(world).h) }),
      scrims: world => {
        const origin = picture(world);
        const items = scrims.map(scrim => {
          const s = scrim.box.style(world);
          const rect = scrim.box.rect(world);
          const args = [`left = ${ktDouble(rect.x - origin.x)}`, `top = ${ktDouble(rect.y - origin.y)}`,
            `width = ${ktDouble(rect.w)}`, `height = ${ktDouble(rect.h)}`];
          if (s.backgroundColor?.alpha) args.push(`color = ${s.backgroundColor.kt}`);
          if (s.backgrounds.length) {
            const strip = ktAxialGradientStrip(s.backgrounds)!;
            args.push(`stops = listOf(${strip.stopArgs})`, `horizontal = ${strip.horizontal}`, `reverse = ${strip.reverse}`);
          }
          return `KilnScrim(${args.join(", ")})`;
        });
        return `listOf(${items.join(", ")})`;
      },
      scrimNodes: scrims.map(s => s.node),
    };
    plan.groups.push(group);
    if (wrapper) plan.roles.set(wrapper.node, { kind: "wrapper", group });
    layers.forEach((layer, index) => plan.roles.set(layer.node, { kind: layer.kind, group, layer: index }));
    for (const scrim of scrims) plan.roles.set(scrim.node, { kind: "scrim", group });
    if (wrapper) used.add(wrapper.node);
    start = next - 1;
  }
  return used;
}

/** Walks a component body; `parentRounded` is the nearest primitive ancestor with rounded corners. */
export function planPaintCover(body: UiNode, env: CoverEnv): CoverPlan {
  const plan: CoverPlan = { groups: [], roles: new Map(), rejected: [] };
  const rounded = (node: Tag) => env.rules(node).variants().any(s => !s.radii.every(zero));
  const walk = (node: UiNode, parentRounded: boolean) => {
    if (node.kind === "fragment") node.children.forEach(child => walk(child, parentRounded));
    else if (node.kind === "conditional") { walk(node.yes, parentRounded); walk(node.no, parentRounded); }
    else if (node.kind === "callback") walk(node.body, parentRounded);
    if (node.kind !== "tag") return;
    const own = node.category === "primitive" ? rounded(node) : parentRounded;
    // A component renders its children inside elements which are not visible here.
    if (node.category !== "component") {
      const list = childrenOf(node);
      const wrappers = own
        ? (plan.rejected.push(...list.map(child => ({ node: child, reason: "rounded container" }))), new Set<UiNode>())
        : planList(list, env, plan);
      for (const child of list) if (!wrappers.has(child)) walk(child, own);
    } else node.children.forEach(child => walk(child, own));
    for (const value of Object.values(node.attributes)) if (value.kind === "node") walk(value.node, own);
  };
  walk(body, false);
  return plan;
}
