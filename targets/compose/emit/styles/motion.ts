/**
 * CSS motion on top of style variants. Every interpolable longhand is a set of channels; an
 * animated channel is replaced by the Kotlin expression which reads its running value, so the
 * ordinary modifier emitters animate it without knowing about motion.
 */
import { motion, type Keyframes } from "@plasma-media/kiln-core/style";
import { compatibleTransforms } from "@plasma-media/kiln-core/parse";
import {
  ktEasing,
  ktFloat,
  resolveDeclarations,
  type ParsedLength,
  type ParsedTransformOp,
  type ResolvedElementStyle,
} from "./styles.ts";
import { readsTheme } from "./theme-colors.ts";
import type { StyleVariants, World } from "./variants.ts";

type Style = ResolvedElementStyle;
export type Motion = ReturnType<typeof motion>;

export interface Channel {
  /** CSS property matched against `transition-property` and keyframe declarations. */
  property: string;
  color?: boolean;
  /** The half of a length, which `calc()` adds: the percentage part follows the `dp` one. */
  half?: "dp" | "percent";
  /** Kotlin `Float` or `Color` of the value, or null when it cannot be interpolated. */
  get(style: Style): string | null;
  /** `peak` is the largest constant of the channel, for emitters which test for presence. */
  set(style: Style, kt: string, peak: number): Style;
}

const withDyn = (style: Style, key: string, kt: string): Style => ({ ...style, dyn: { ...style.dyn, [key]: kt } });

function lengthChannels(
  property: string,
  read: (style: Style) => ParsedLength | null,
  write: (style: Style, length: ParsedLength) => Style,
): Channel[] {
  return [
    {
      property,
      half: "dp",
      get: style => {
        const length = read(style);
        return length ? length.dyn?.dp ?? ktFloat(length.dp) : null;
      },
      set: (style, kt) => {
        const length = read(style)!;
        return write(style, { ...length, dyn: { ...length.dyn, dp: `${kt}.toDouble()` } });
      },
    },
    {
      property,
      half: "percent",
      get: style => {
        const length = read(style);
        return length ? length.dyn?.pct ?? ktFloat((length.percent ?? 0) / 100) : null;
      },
      set: (style, kt) => {
        const length = read(style)!;
        return write(style, { ...length, percent: length.percent ?? 0, dyn: { ...length.dyn, pct: `${kt}.toDouble()` } });
      },
    },
  ];
}

function numberChannel(property: string, read: (style: Style) => number | null, peak?: keyof Style): Channel {
  return {
    property,
    get: style => {
      const value = read(style);
      return value === null ? null : style.dyn?.[property] ?? ktFloat(value);
    },
    set: (style, kt, largest) => ({ ...withDyn(style, property, kt), ...(peak ? { [peak]: largest } : {}) }),
  };
}

const colorChannel = (property: string, read: (style: Style) => string | null): Channel => ({
  property,
  color: true,
  get: style => style.dyn?.[property] ?? read(style),
  set: (style, kt) => withDyn(style, property, kt),
});

const boxField = (name: "width" | "height" | "minWidth" | "minHeight" | "maxWidth" | "maxHeight" | "basis", property: string) =>
  lengthChannels(property, style => style[name], (style, length) => ({ ...style, [name]: length }));

function edgeChannels(field: "padding" | "margin" | "inset" | "radii", index: number, property: string) {
  return lengthChannels(property, style => style[field][index], (style, length) => {
    const edges = [...style[field]] as (ParsedLength | null)[];
    edges[index] = length;
    return { ...style, [field]: edges } as Style;
  });
}

const sides = ["top", "right", "bottom", "left"];
const channels: Channel[] = [
  ...boxField("width", "width"),
  ...boxField("height", "height"),
  ...boxField("minWidth", "min-width"),
  ...boxField("minHeight", "min-height"),
  ...boxField("maxWidth", "max-width"),
  ...boxField("maxHeight", "max-height"),
  ...boxField("basis", "flex-basis"),
  ...sides.flatMap((side, i) => edgeChannels("padding", i, `padding-${side}`)),
  ...sides.flatMap((side, i) => edgeChannels("margin", i, `margin-${side}`)),
  ...sides.flatMap((side, i) => edgeChannels("inset", i, side)),
  ...["top-left", "top-right", "bottom-right", "bottom-left"].flatMap((corner, i) =>
    edgeChannels("radii", i, `border-${corner}-radius`)),
  ...sides.map((side, i) => numberChannel(`border-${side}-width`, style => style.borderWidths[i])),
  ...sides.map((side, i) => colorChannel(`border-${side}-color`, style => style.borderColors[i])),
  numberChannel("flex-grow", style => style.grow, "grow"),
  numberChannel("flex-shrink", style => style.shrink, "shrink"),
  numberChannel("row-gap", style => style.rowGap, "rowGap"),
  numberChannel("column-gap", style => style.columnGap, "columnGap"),
  numberChannel("opacity", style => style.opacity),
  numberChannel("font-size", style => style.text.fontSizeSp),
  numberChannel("line-height", style => style.text.lineHeightSp),
  numberChannel("letter-spacing", style => style.text.letterSpacingSp),
  colorChannel("background-color", style => style.backgroundColor?.kt ?? "Color.Transparent"),
  colorChannel("color", style => style.text.colorKt),
];

const identity = (op: ParsedTransformOp): ParsedTransformOp => op.kind === "scale" ? { kind: "scale", sx: 1, sy: 1 }
  : op.kind === "rotate" ? { kind: "rotate", deg: 0 }
    : { kind: "translate", x: { dp: 0, percent: null }, y: { dp: 0, percent: null } };

/**
 * The common function list of several transform values: `none` and shorter lists are padded with
 * identities. Returns null when the lists cannot be interpolated per function (`KCSS0018`).
 */
export function commonTransform(lists: ParsedTransformOp[][]): ParsedTransformOp[] | null {
  const longest = lists.reduce((a, b) => b.length > a.length ? b : a, []);
  return compatibleTransforms(lists.map(list => list.map(op => op.kind))) ? longest.map(identity) : null;
}

const padTransform = (style: Style, shape: ParsedTransformOp[]): Style => ({
  ...style, transform: shape.map((op, i) => style.transform[i] ?? op),
});

function transformChannels(shape: ParsedTransformOp[]): Channel[] {
  return shape.flatMap((op, index) => {
    const param = (name: string, read: (value: ParsedTransformOp) => number): Channel => {
      const key = `t${index}.${name}`;
      return {
        property: "transform",
        get: style => style.dyn?.[key] ?? ktFloat(read(style.transform[index] ?? shape[index])),
        set: (style, kt) => withDyn(style, key, kt),
      };
    };
    if (op.kind === "scale") return [param("sx", o => o.sx ?? 1), param("sy", o => o.sy ?? 1)];
    if (op.kind === "rotate") return [param("deg", o => o.deg ?? 0)];
    return [
      param("x", o => o.x?.dp ?? 0), param("xp", o => (o.x?.percent ?? 0) / 100),
      param("y", o => o.y?.dp ?? 0), param("yp", o => (o.y?.percent ?? 0) / 100),
    ];
  });
}

export interface MotionInput {
  variants: StyleVariants;
  motionAt(world: World): Motion;
  startingAt?: (world: World) => Style;
  keyframes: Keyframes[];
  tag: string;
  name(prefix: string): string;
  line(code: string): void;
  /** Told each longhand channel which now reads a running value, with its largest constant. */
  patched?(channel: Channel, peak: number, running: string): void;
}

/**
 * Properties of a component root which its caller applies: sizes and offsets which count from the
 * parent, and the data of a flex item.
 */
export const CALLER_PROPERTIES: ReadonlySet<string> = new Set([
  "width", "height", "min-width", "min-height", "max-width", "max-height", "flex-basis", "flex-grow", "flex-shrink",
  "margin-top", "margin-right", "margin-bottom", "margin-left", "top", "right", "bottom", "left",
]);

const millis = (value: number | undefined) => String(Math.round(value ?? 0));
const iterationCount = (value: number | "infinite") => value === "infinite" ? "Float.POSITIVE_INFINITY" : ktFloat(value);
const enumName = (value: string) => value.split("-").map(part => part[0].toUpperCase() + part.slice(1)).join("");
const peakOf = (values: (string | null)[]) => Math.max(0, ...values.map(value => Number.parseFloat(value ?? "0") || 0));

export const MOTION_PROPS = [
  "transition", "transition-property", "transition-duration", "transition-delay", "transition-timing-function",
  "animation", "animation-name", "animation-duration", "animation-delay", "animation-timing-function",
  "animation-iteration-count", "animation-direction", "animation-fill-mode", "animation-play-state",
] as const;

/** Emits transition and animation state and returns variants which read the running values. */
export function applyMotion(input: MotionInput): StyleVariants {
  const { motionAt, startingAt, keyframes, name, line } = input;
  let variants = input.variants;
  const readMotion = (s: Style, world: World) => {
    for (const p of MOTION_PROPS) void s.raw[p];
    return motionAt(world);
  };
  const motions = variants.collect(readMotion);
  const transitioned = new Set(motions.flatMap(m => m.transitions.filter(t => t.durationMs > 0).map(t => t.property)));
  const animationNames = [...new Set(motions.flatMap(m => m.animations.map(a => a.name)))];
  if (!transitioned.size && !animationNames.length) return variants;

  const definitions = animationNames.map(animation => keyframes.find(entry => entry.name === animation)!);
  const frameStyles = definitions.map(definition => definition.frames.map(frame => ({
    offset: frame.offset > 1 ? frame.offset / 100 : frame.offset,
    declared: new Set(Object.keys(frame.declarations)),
    style: resolveDeclarations(Object.fromEntries(
      Object.entries(frame.declarations).map(([property, value]) => [property, value.css])), input.tag),
  })));

  // Transform functions can only be animated when every value has the same function list.
  let transform: Channel[] = [];
  const animatesTransform = transitioned.has("transform") ||
    frameStyles.some(frames => frames.some(frame => frame.declared.has("transform")));
  if (animatesTransform) {
    const lists = [
      ...variants.collect(s => s.transform),
      ...(startingAt ? variants.collect((_, world) => startingAt(world).transform) : []),
      ...frameStyles.flatMap(frames => frames.filter(f => f.declared.has("transform")).map(f => f.style.transform)),
    ];
    const shape = commonTransform(lists);
    if (shape) {
      variants = variants.extend([], style => padTransform(style, shape));
      for (const frames of frameStyles) for (const frame of frames) frame.style = padTransform(frame.style, shape);
      transform = transformChannels(shape);
    }
  }
  const all = [...channels, ...transform];
  const patches: ((style: Style) => Style)[] = [];
  const states = new Map<string, string>();

  const transition = (channel: Channel) => {
    if (!transitioned.has(channel.property)) return null;
    const values = variants.collect(s => channel.get(s));
    if (values.some(value => value === null)) return null;
    const starts = startingAt ? variants.collect((_, world) => channel.get(
      transform.length ? padTransform(startingAt(world), variants.styleAt(0).transform.map(identity)) : startingAt(world))) : [];
    const startDiffers = starts.length > 0 && starts.every(value => value !== null) &&
      (starts.length !== values.length || starts.some((value, i) => value !== values[i]));
    // One themed expression still has a value of its own under each theme.
    const moves = startDiffers || !values.every(value => value === values[0]) || values.some(value => readsTheme(value!));
    const target = variants.expr(style => channel.get(style)!);
    const starting = startDiffers ? variants.expr((_, world) =>
      channel.get(padTransform(startingAt!(world), variants.styleAt(0).transform.map(identity)))!) : null;
    return { channel, peak: peakOf(values), moves, target, starting };
  };
  const paired = new Set<Channel>();
  for (const channel of all) {
    if (paired.has(channel)) continue;
    let parts = [transition(channel)];
    // Both halves of a length change: in CSS they are one value, which retargets as one.
    if (channel.half === "dp") {
      const other = all[all.indexOf(channel) + 1];
      paired.add(other);
      parts.push(transition(other));
    }
    const moving = parts.filter(part => part !== null && part.moves).map(part => part!);
    if (!moving.length) continue;
    const timing = (s: Style, world: World) => readMotion(s, world).transitions.find(t => t.property === channel.property);
    const pair = moving.length === 2;
    const value = (read: (part: typeof moving[number]) => string) =>
      pair ? `androidx.compose.ui.geometry.Offset(${moving.map(read).join(", ")})` : read(moving[0]);
    const args = [
      `targetValue = ${value(part => part.target)}`,
      `durationMs = ${variants.expr((s, world) => millis(timing(s, world)?.durationMs))}`,
      `delayMs = ${variants.expr((s, world) => millis(timing(s, world)?.delayMs))}`,
      `easing = ${variants.expr((s, world) => ktEasing(timing(s, world)?.easing ?? "ease"))}`,
    ];
    if (moving.some(part => part.starting !== null)) {
      args.push(`startingValue = ${value(part => part.starting ?? part.target)}`);
    }
    // Channels with equal values and timing (four equal border sides) share one state.
    const kind = pair ? "Calc" : channel.color ? "Color" : "Float";
    const call = `rememberKiln${kind}Transition(${args.join(", ")})`;
    let state = states.get(call);
    if (!state) {
      states.set(call, state = name("__kiln_an_"));
      line(`val ${state} = ${call}`);
    }
    moving.forEach((part, i) => {
      const running = pair ? `${state}.value.${i ? "y" : "x"}` : `${state}.value`;
      input.patched?.(part.channel, part.peak, running);
      patches.push(style => part.channel.set(style, running, part.peak));
    });
  }
  if (patches.length) variants = variants.extend([], style => patches.reduce((s, patch) => patch(s), style));

  // A frame is sampled where the value is used, which can be a draw phase: a themed colour is read here.
  const read = new Map<string, string>();
  const local = (kt: string) => {
    if (!readsTheme(kt)) return kt;
    let held = read.get(kt);
    if (!held) {
      read.set(kt, held = name("__kiln_tc_"));
      line(`val ${held} = ${kt}`);
    }
    return held;
  };
  const animated: ((style: Style) => Style)[] = [];
  animationNames.forEach((animation, index) => {
    const at = (s: Style, world: World) => readMotion(s, world).animations.find(entry => entry.name === animation);
    const text = (project: (entry: NonNullable<ReturnType<typeof at>>) => string, absent: string) =>
      variants.expr((s, world) => {
        const entry = at(s, world);
        return entry ? project(entry) : absent;
      });
    const frames = frameStyles[index];
    const clock = name("__kiln_clk_");
    const tracks: ((style: Style) => Style)[] = [];
    for (const channel of all) {
      const declaring = frames.filter(frame => frame.declared.has(channel.property));
      if (!declaring.length) continue;
      const stops = declaring.map(frame => ({ offset: frame.offset, value: channel.get(frame.style) }));
      const underlying = variants.collect(s => channel.get(s));
      if (stops.some(stop => stop.value === null) || underlying.some(value => value === null)) continue;
      // A channel which no frame changes, such as the percent part of a `px` translation.
      if (stops.every(stop => stop.value === underlying[0]) && underlying.every(value => value === underlying[0])) continue;
      const list = stops.map(stop => `${ktFloat(stop.offset)} to ${local(stop.value!)}`).join(", ");
      const peak = peakOf([...underlying, ...stops.map(stop => stop.value)]);
      const sample = (underlying: string) => `${clock}.${channel.color ? "color" : "float"}(${underlying}, ${list})`;
      input.patched?.(channel, peak, sample(""));
      tracks.push(style => channel.set(style, sample(local(channel.get(style)!)), peak));
    }
    if (!tracks.length) return;
    const args = [
      `active = ${variants.expr((s, world) => String(Boolean(at(s, world))))}`,
      `durationMs = ${text(entry => millis(entry.durationMs), "0")}`,
      `delayMs = ${text(entry => millis(entry.delayMs), "0")}`,
      `easing = ${text(entry => ktEasing(entry.easing), "KilnEase")}`,
      `iterations = ${text(entry => iterationCount(entry.iterations), "1f")}`,
      `direction = ${text(entry => `KilnAnimDirection.${enumName(entry.direction)}`, "KilnAnimDirection.Normal")}`,
      `fill = ${text(entry => `KilnAnimFill.${enumName(entry.fillMode)}`, "KilnAnimFill.None")}`,
      `paused = ${text(entry => String(entry.playState === "paused"), "false")}`,
    ];
    line(`val ${clock} = rememberKilnAnimationClock(${args.join(", ")})`);
    animated.push(...tracks);
  });
  if (animated.length) variants = variants.extend([], style => animated.reduce((s, patch) => patch(s), style));
  return variants;
}
