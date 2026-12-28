import { readsTheme, themeColor, THEME_SET } from "./theme-colors.ts";
import {
  cascade,
  motion,
  type CssIr,
  type CssModule,
  type CssValue,
  type Keyframes,
  type MediaCondition,
  exitDurationMs,
  calculate,
  catalog,
  isInherited,
  tokenize,
} from "@plasma-media/kiln-core/style";

export interface ParsedLength {
  dp: number;
  percent: number | null;
  /** Kotlin expressions which replace the constants while the value is animated. */
  dyn?: { dp?: string; pct?: string };
}

export interface ParsedColor {
  kt: string;
  alpha: number;
}

export interface ParsedTransformOp {
  kind: "translate" | "scale" | "rotate";
  x?: ParsedLength;
  y?: ParsedLength;
  sx?: number;
  sy?: number;
  deg?: number;
}

export interface ParsedShadow {
  x: number;
  y: number;
  blur: number;
  spread: number;
  color: string;
  inset: boolean;
}

export interface ParsedGradientStop {
  color: string;
  position: ParsedLength | null;
}

export interface ParsedLinearGradient {
  angle: number;
  stops: ParsedGradientStop[];
}

export interface ParsedBackgroundLayer {
  kind: "linear" | "radial";
  angle?: number;
  circle?: boolean;
  center?: { x: ParsedLength; y: ParsedLength };
  stops: ParsedGradientStop[];
  posX: ParsedLength;
  posY: ParsedLength;
  width: ParsedLength | null;
  height: ParsedLength | null;
  repeat: boolean;
}

export interface ResolvedTextSpec {
  /** `textBits` of the properties the element declares itself; the rest is inherited. */
  declared: number;
  fontSizeEm: number | null;
  /** A unitless `line-height`, inherited as the factor. */
  lineHeightFactor: number | null;
  /** `em` of `line-height` or `letter-spacing` while the font size is inherited. */
  lineHeightEm: number | null;
  letterSpacingEm: number | null;
  fontSizeSp: number;
  fontWeight: number;
  italic: boolean;
  colorKt: string | null;
  /** `caret-color` as declared; null when it is not. */
  caretKt: string | null;
  lineHeightSp: number | null;
  letterSpacingSp: number;
  textAlignKt: string | null;
  underline: boolean;
  tabular: boolean;
  uppercase: boolean;
  keepAll: boolean;
  breakAll: boolean;
  hyphens: "auto" | "none" | null;
  preLine: boolean;
  nowrap: boolean;
  maxLines: number | null;
  ellipsis: boolean;
  clip: boolean;
  needsWhitespaceCollapse: boolean;
  /** Declared primary font family name ("" for Inter, null if not declared). */
  fontFamilyName: string | null;
}

export interface ResolvedElementStyle {
  raw: Record<string, string>;
  display: string;
  isHidden: boolean;
  direction: "row" | "column";
  wrap: boolean;
  justifyContent: string;
  alignItems: string;
  alignSelf: string;
  alignContent: string;
  rowGap: number;
  columnGap: number;
  grow: number;
  shrink: number;
  basis: ParsedLength | null;
  width: ParsedLength | null;
  height: ParsedLength | null;
  minWidth: ParsedLength | null;
  minHeight: ParsedLength | null;
  maxWidth: ParsedLength | null;
  maxHeight: ParsedLength | null;
  margin: [ParsedLength | null, ParsedLength | null, ParsedLength | null, ParsedLength | null]; // t, r, b, l (null = auto)
  padding: [ParsedLength, ParsedLength, ParsedLength, ParsedLength]; // t, r, b, l
  borderWidths: [number, number, number, number]; // t, r, b, l
  borderColors: [string, string, string, string];
  borderStyles: [string, string, string, string];
  boxSizing: "border-box" | "content-box";
  aspectRatio: number | null;
  position: "static" | "relative" | "absolute";
  inset: [ParsedLength | null, ParsedLength | null, ParsedLength | null, ParsedLength | null]; // t, r, b, l
  zIndex: number | null;
  overflowHidden: boolean;
  layoutDirection: "ltr" | "rtl" | null;
  backgroundColor: ParsedColor | null;
  backgrounds: ParsedBackgroundLayer[];
  radii: [ParsedLength, ParsedLength, ParsedLength, ParsedLength]; // tl, tr, br, bl
  shadows: ParsedShadow[];
  opacity: number;
  transform: ParsedTransformOp[];
  transformOrigin: { x: ParsedLength; y: ParsedLength };
  filters: { kind: "brightness" | "saturate"; amount: number }[];
  clipPolygon: { x: ParsedLength; y: ParsedLength }[];
  maskImage: ParsedLinearGradient | null;
  pointerEventsNone: boolean;
  visibilityHidden: boolean;
  objectFit: "cover" | "contain";
  text: ResolvedTextSpec;
  /** `::placeholder` colour (`currentColor` -> `Color.Unspecified`) and opacity on `<input>`. */
  placeholderColor?: ParsedColor | "currentColor" | null;
  placeholderOpacity?: number;
  /** Kotlin expressions of animated values, by CSS longhand or transform parameter. */
  dyn?: Record<string, string>;
}

function splitTopLevel(value: string, delimiter = ","): string[] {
  const result: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === "(") depth++;
    else if (c === ")" && depth > 0) depth--;
    else if (c === delimiter && depth === 0) {
      result.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = value.slice(start).trim();
  if (tail) result.push(tail);
  return result;
}

function splitWhitespaceTopLevel(value: string): string[] {
  const result: string[] = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === "(") depth++;
    else if (c === ")" && depth > 0) depth--;
    if (depth === 0 && /\s/.test(c)) {
      if (start >= 0) {
        result.push(value.slice(start, i));
        start = -1;
      }
    } else if (start < 0) {
      start = i;
    }
  }
  if (start >= 0) result.push(value.slice(start));
  return result;
}

const LENGTH = /^([+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?)(px|%)?$/;

const usesPercent = (tokens: ReturnType<typeof tokenize>): boolean =>
  tokens.some(token => token.unit === "%" || usesPercent(token.children ?? []));

/**
 * A length of a validated declaration; null where it names none. A value which is not read as a whole is an
 * error of the compiler, never a number made of a part of it. `property` names the declaration: its negative
 * `calc()` result is cut to zero where CSS has no negative values.
 */
export function parseLength(raw: string | undefined, property = "a length"): ParsedLength | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed === "auto" || trimmed === "none" || trimmed === "normal") return null;
  const unread = () => new Error(`Kiln internal error: \`${property}\` has a length which is not read: ${raw}`);
  if (trimmed.startsWith("calc(")) {
    const tokens = tokenize(trimmed);
    const value = tokens.length === 1 && tokens[0].children ? calculate(tokens[0].children) : undefined;
    if (!value) throw unread();
    // A mixed result is known only against its basis: the runtime cuts it there.
    const floor = !usesPercent(tokens) && catalog[property]?.grammar.includes("nonnegative-");
    return { dp: floor ? Math.max(0, value.dp) : value.dp, percent: usesPercent(tokens) ? value.percent : null };
  }
  const [, number, unit] = LENGTH.exec(trimmed) ?? [];
  if (number === undefined || !Number.isFinite(Number(number))) throw unread();
  return unit === "%" ? { dp: 0, percent: Number(number) } : { dp: Number(number), percent: null };
}

export function parseNumber(raw: string | undefined, fallback = 0): number {
  if (!raw) return fallback;
  const n = Number.parseFloat(raw.trim().replace(/px$/, ""));
  return Number.isFinite(n) ? n : fallback;
}

export function parseColor(raw: string | undefined): ParsedColor | null {
  if (!raw) return null;
  // Names of tokens are case-sensitive.
  const token = /^var\((--[^),\s]+)\)$/.exec(raw.trim());
  if (token) {
    const themed = themeColor(token[1]);
    if (!themed) return null;
    return "constant" in themed ? parseColor(themed.constant)
      : { kt: `kilnColor(${THEME_SET}, ${themed.index})`, alpha: themed.alpha };
  }
  const v = raw.trim().toLowerCase();
  if (v === "transparent") return { kt: "Color.Transparent", alpha: 0 };
  if (v === "black") return { kt: "Color.Black", alpha: 1 };
  if (v === "white") return { kt: "Color.White", alpha: 1 };
  if (v === "currentcolor") return null;
  const rgbaMatch = /^rgba?\(([^)]+)\)$/.exec(v);
  if (rgbaMatch) {
    const parts = rgbaMatch[1].split(/[,/\s]+/).filter(Boolean).map(Number);
    if (parts.length >= 3 && parts.every(Number.isFinite)) {
      const r = Math.max(0, Math.min(255, Math.round(parts[0])));
      const g = Math.max(0, Math.min(255, Math.round(parts[1])));
      const b = Math.max(0, Math.min(255, Math.round(parts[2])));
      const aFloat = parts.length >= 4 ? Math.max(0, Math.min(1, parts[3])) : 1;
      const a = Math.round(aFloat * 255);
      const hex = ((a << 24) | (r << 16) | (g << 8) | b) >>> 0;
      return { kt: `Color(0x${hex.toString(16).toUpperCase().padStart(8, "0")})`, alpha: aFloat };
    }
  }
  if (v.startsWith("#")) {
    let hex = v.slice(1);
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2] + "ff";
    else if (hex.length === 4) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3];
    else if (hex.length === 6) hex = hex + "ff";
    if (hex.length === 8 && /^[0-9a-f]{8}$/.test(hex)) {
      const rrggbb = hex.slice(0, 6);
      const aa = hex.slice(6, 8);
      const alpha = Number.parseInt(aa, 16) / 255;
      return { kt: `Color(0x${(aa + rrggbb).toUpperCase()})`, alpha };
    }
  }
  return null;
}

const CENTER_LENGTH: ParsedLength = { dp: 0, percent: 50 };

function parsePosition(raw: string | undefined, defX: ParsedLength, defY: ParsedLength): { x: ParsedLength; y: ParsedLength } {
  if (!raw) return { x: defX, y: defY };
  const parts = splitWhitespaceTopLevel(raw);
  if (parts.length === 0) return { x: defX, y: defY };
  const axis = (tok: string | undefined, isX: boolean): ParsedLength => {
    if (tok === "left" || tok === "top") return { dp: 0, percent: 0 };
    if (tok === "center") return CENTER_LENGTH;
    if (tok === "right" || tok === "bottom") return { dp: 0, percent: 100 };
    return parseLength(tok) ?? (isX ? defX : defY);
  };
  if (parts.length === 1) {
    if (parts[0] === "top" || parts[0] === "bottom") return { x: CENTER_LENGTH, y: axis(parts[0], false) };
    return { x: axis(parts[0], true), y: CENTER_LENGTH };
  }
  return { x: axis(parts[0], true), y: axis(parts[1], false) };
}

function parseLinearGradient(raw: string): ParsedLinearGradient | null {
  const open = raw.indexOf("(");
  const close = raw.lastIndexOf(")");
  if (open <= 0 || close <= open) return null;
  if (raw.slice(0, open).trim().toLowerCase() !== "linear-gradient") return null;
  const args = splitTopLevel(raw.slice(open + 1, close), ",");
  let angle = 180;
  let startIdx = 0;
  const first = (args[0] ?? "").trim();
  if (first.endsWith("deg")) {
    // KILN-17-FIX: `0deg` is a valid angle; `|| 180` would turn it into 180. Fall back to 180
    // only when the value is unparseable (NaN), as before.
    const parsed = Number.parseFloat(first.slice(0, -3));
    angle = Number.isFinite(parsed) ? parsed : 180;
    startIdx = 1;
  } else if (first.startsWith("to ")) {
    const dirMap: Record<string, number> = {
      "to top": 0, "to right": 90, "to bottom": 180, "to left": 270,
      "to top right": 45, "to right top": 45, "to bottom right": 135, "to right bottom": 135,
      "to bottom left": 225, "to left bottom": 225, "to top left": 315, "to left top": 315,
    };
    angle = dirMap[first] ?? 180;
    startIdx = 1;
  }
  const stops: ParsedGradientStop[] = [];
  for (const s of args.slice(startIdx)) {
    const parts = splitWhitespaceTopLevel(s);
    if (!parts.length) continue;
    const c = parseColor(parts[0])?.kt ?? "Color.Transparent";
    stops.push({ color: c, position: parseLength(parts[1]) });
  }
  return stops.length >= 2 ? { angle, stops } : null;
}

function parseBackgrounds(raw: Record<string, string>): ParsedBackgroundLayer[] {
  const bgImg = raw["background-image"];
  if (!bgImg || bgImg === "none") return [];
  const images = splitTopLevel(bgImg, ",");
  const positions = raw["background-position"] ? splitTopLevel(raw["background-position"], ",") : [];
  const sizes = raw["background-size"] ? splitTopLevel(raw["background-size"], ",") : [];
  const repeats = raw["background-repeat"] ? splitTopLevel(raw["background-repeat"], ",") : [];
  const out: ParsedBackgroundLayer[] = [];
  images.forEach((img, idx) => {
    const open = img.indexOf("(");
    const close = img.lastIndexOf(")");
    if (open <= 0 || close <= open) return;
    const kind = img.slice(0, open).trim().toLowerCase();
    const posRaw = positions.length ? positions[idx % positions.length] : undefined;
    const pos = parsePosition(posRaw, { dp: 0, percent: null }, { dp: 0, percent: null });
    const sizeRaw = sizes.length ? sizes[idx % sizes.length] : undefined;
    const sizeParts = sizeRaw && sizeRaw !== "auto" && sizeRaw !== "cover" && sizeRaw !== "contain"
      ? splitWhitespaceTopLevel(sizeRaw) : undefined;
    const repeat = (repeats.length ? repeats[idx % repeats.length] : "repeat") !== "no-repeat";
    if (kind === "linear-gradient") {
      const lin = parseLinearGradient(img);
      if (!lin) return;
      out.push({
        kind: "linear",
        angle: lin.angle,
        stops: lin.stops,
        posX: pos.x,
        posY: pos.y,
        width: parseLength(sizeParts?.[0]),
        height: parseLength(sizeParts?.[1] ?? sizeParts?.[0]),
        repeat,
      });
    } else if (kind === "radial-gradient") {
      const args = splitTopLevel(img.slice(open + 1, close), ",");
      const first = (args[0] ?? "").trim();
      const hasPreamble = first.includes("circle") || first.includes("ellipse") || first.includes("at ");
      const circle = first.includes("circle");
      const center = first.includes("at ")
        ? parsePosition(first.slice(first.indexOf("at ") + 3).trim(), { dp: 0, percent: 50 }, { dp: 0, percent: 50 })
        : { x: { dp: 0, percent: 50 }, y: { dp: 0, percent: 50 } };
      const stops: ParsedGradientStop[] = [];
      for (const s of (hasPreamble ? args.slice(1) : args)) {
        const parts = splitWhitespaceTopLevel(s);
        if (!parts.length) continue;
        stops.push({ color: parseColor(parts[0])?.kt ?? "Color.Transparent", position: parseLength(parts[1]) });
      }
      if (stops.length >= 2) {
        out.push({
          kind: "radial",
          circle,
          center,
          stops,
          posX: pos.x,
          posY: pos.y,
          width: parseLength(sizeParts?.[0]),
          height: parseLength(sizeParts?.[1] ?? sizeParts?.[0]),
          repeat,
        });
      }
    }
  });
  return out;
}

function parseShadows(raw: string | undefined): ParsedShadow[] {
  if (!raw || raw === "none") return [];
  const out: ParsedShadow[] = [];
  for (const entry of splitTopLevel(raw, ",")) {
    const tokens = splitWhitespaceTopLevel(entry);
    let inset = false;
    let color = "Color.Black";
    const nums: number[] = [];
    for (const tok of tokens) {
      if (tok === "inset") inset = true;
      else if (tok.startsWith("#") || tok.startsWith("rgb") || tok.startsWith("var(") || tok === "transparent" || tok === "black" || tok === "white") {
        color = parseColor(tok)?.kt ?? "Color.Black";
      } else {
        const n = Number.parseFloat(tok.replace(/px$/, ""));
        if (Number.isFinite(n)) nums.push(n);
      }
    }
    if (nums.length >= 2) {
      out.push({ x: nums[0], y: nums[1], blur: nums[2] ?? 0, spread: nums[3] ?? 0, color, inset });
    }
  }
  return out;
}

export function parseTransform(raw: string | undefined): ParsedTransformOp[] {
  if (!raw || raw === "none") return [];
  const out: ParsedTransformOp[] = [];
  for (const fn of splitWhitespaceTopLevel(raw)) {
    const open = fn.indexOf("(");
    const close = fn.lastIndexOf(")");
    if (open <= 0 || close <= open) continue;
    const name = fn.slice(0, open).trim().toLowerCase();
    const args = splitTopLevel(fn.slice(open + 1, close), ",");
    if (name === "translate") {
      out.push({ kind: "translate", x: parseLength(args[0]) ?? { dp: 0, percent: null }, y: parseLength(args[1]) ?? { dp: 0, percent: null } });
    } else if (name === "translatex") {
      out.push({ kind: "translate", x: parseLength(args[0]) ?? { dp: 0, percent: null }, y: { dp: 0, percent: null } });
    } else if (name === "translatey") {
      out.push({ kind: "translate", x: { dp: 0, percent: null }, y: parseLength(args[0]) ?? { dp: 0, percent: null } });
    } else if (name === "scale") {
      const parseScale = (arg: string | undefined) => {
        const n = Number.parseFloat(arg ?? "");
        return Number.isFinite(n) ? (n === 0 ? 0 : n) : 1;
      };
      const sx = parseScale(args[0]);
      const sy = args[1] !== undefined ? parseScale(args[1]) : sx;
      out.push({ kind: "scale", sx, sy });
    } else if (name === "scalex") {
      const n = Number.parseFloat(args[0] ?? "");
      out.push({ kind: "scale", sx: Number.isFinite(n) ? (n === 0 ? 0 : n) : 1, sy: 1 });
    } else if (name === "scaley") {
      const n = Number.parseFloat(args[0] ?? "");
      out.push({ kind: "scale", sx: 1, sy: Number.isFinite(n) ? (n === 0 ? 0 : n) : 1 });
    } else if (name === "rotate") {
      const n = Number.parseFloat((args[0] ?? "").replace(/deg$/, ""));
      out.push({ kind: "rotate", deg: Number.isFinite(n) ? (n === 0 ? 0 : n) : 0 });
    }
  }
  return out;
}

function parseFilters(raw: string | undefined): { kind: "brightness" | "saturate"; amount: number }[] {
  if (!raw || raw === "none") return [];
  const out: { kind: "brightness" | "saturate"; amount: number }[] = [];
  for (const fn of splitWhitespaceTopLevel(raw)) {
    const open = fn.indexOf("(");
    const close = fn.lastIndexOf(")");
    if (open <= 0 || close <= open) continue;
    const name = fn.slice(0, open).trim().toLowerCase();
    const arg = fn.slice(open + 1, close).trim();
    const given = arg.endsWith("%") ? Number.parseFloat(arg.slice(0, -1)) / 100 : Number.parseFloat(arg);
    const amount = Number.isNaN(given) ? 1 : given;
    if (name === "brightness" || name === "saturate") out.push({ kind: name, amount });
  }
  return out;
}

function parseClipPolygon(raw: string | undefined): { x: ParsedLength; y: ParsedLength }[] {
  if (!raw || !raw.startsWith("polygon(") || !raw.endsWith(")")) return [];
  const out: { x: ParsedLength; y: ParsedLength }[] = [];
  for (const pt of splitTopLevel(raw.slice(8, -1), ",")) {
    const coords = splitWhitespaceTopLevel(pt);
    if (coords.length >= 2) {
      out.push({
        x: parseLength(coords[0]) ?? { dp: 0, percent: null },
        y: parseLength(coords[1]) ?? { dp: 0, percent: null },
      });
    }
  }
  return out;
}

/** Bits of `ResolvedTextSpec.declared`; the same numbers as `KilnText*` in the runtime. */
export const textBits = {
  color: 1, size: 2, weight: 4, italic: 8, lineHeight: 16, letterSpacing: 32, textAlign: 64,
  tabular: 128, lineBreak: 256, underline: 512,
} as const;

/**
 * `initial`, `inherit` and `unset` as values the parser below understands: an inherited property
 * without a value takes the one of the ancestors.
 */
function withoutGlobals(raw: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(raw)) {
    if (value === "inherit" || (value === "unset" && isInherited(name))) continue;
    if (value !== "initial" && value !== "unset") out[name] = value;
    else {
      const initial = catalog[name]?.initial;
      if (typeof initial === "string" && value === "initial" && isInherited(name)) out[name] = initial;
    }
  }
  return out;
}

export function resolveDeclarations(authored: Record<string, string>, tag: string, maxLines?: number): ResolvedElementStyle {
  const raw = withoutGlobals(authored);
  const isOverlay = tag === "Overlay";
  const display = raw.display ?? "flex";
  const length = (name: string) => parseLength(raw[name], name);
  const edgeLen = (prefix: string): [ParsedLength, ParsedLength, ParsedLength, ParsedLength] => [
    length(`${prefix}-top`) ?? { dp: 0, percent: null },
    length(`${prefix}-right`) ?? { dp: 0, percent: null },
    length(`${prefix}-bottom`) ?? { dp: 0, percent: null },
    length(`${prefix}-left`) ?? { dp: 0, percent: null },
  ];
  const marginEdge = (side: string): ParsedLength | null =>
    raw[`margin-${side}`] === "auto" ? null : (length(`margin-${side}`) ?? { dp: 0, percent: null });
  const borderWidth = (side: string): number =>
    raw[`border-${side}-style`] === "none" || !raw[`border-${side}-style`] ? 0 : parseNumber(raw[`border-${side}-width`], 0);
  const borderColor = (side: string): string => parseColor(raw[`border-${side}-color`])?.kt ?? "Color.Black";
  const borderStyle = (side: string): string => raw[`border-${side}-style`] ?? "none";
  const insetEdge = (side: string): ParsedLength | null =>
    length(side) ?? (isOverlay ? { dp: 0, percent: null } : null);

  let aspectRatio: number | null = null;
  if (raw["aspect-ratio"] && raw["aspect-ratio"] !== "auto") {
    const parts = raw["aspect-ratio"].split("/").map(s => Number.parseFloat(s.trim()));
    if (parts.length >= 1 && Number.isFinite(parts[0]) && parts[0] > 0) {
      const denom = parts[1] && Number.isFinite(parts[1]) && parts[1] > 0 ? parts[1] : 1;
      aspectRatio = parts[0] / denom;
    }
  }

  const position: "static" | "relative" | "absolute" =
    raw.position === "absolute" ? "absolute"
      : raw.position === "relative" ? "relative"
        : isOverlay ? "absolute" : "static";

  const zRaw = raw["z-index"];
  const zIndex = zRaw !== undefined && zRaw !== "auto" && Number.isFinite(Number.parseInt(zRaw, 10))
    ? Number.parseInt(zRaw, 10) : null;

  const unit = (value: string | undefined) => /(rem|em|px)$/.exec(value?.trim() ?? "")?.[1];
  const sizeRaw = raw["font-size"]?.trim();
  // `em` of `font-size` multiplies the inherited size, which is known only when the screen runs.
  const fontSizeEm = unit(sizeRaw) === "em" ? Number.parseFloat(sizeRaw!) : null;
  const fontSizeSp = fontSizeEm !== null ? 16 : unit(sizeRaw) === "rem" ? Number.parseFloat(sizeRaw!) * 16
    : parseNumber(sizeRaw, 16);
  const fontWeight = raw["font-weight"] === "bold" ? 700
    : raw["font-weight"] === "normal" ? 400
      : Number.parseInt(raw["font-weight"] ?? "400", 10) || 400;
  const ownSize = sizeRaw !== undefined && fontSizeEm === null;
  /** A length relative to the font size: resolved here when the element names its size. */
  const relative = (value: string | undefined, factorToo: boolean): { sp: number | null; em: number | null } => {
    const text = value?.trim();
    if (!text || text === "normal") return { sp: null, em: null };
    const suffix = unit(text);
    const number = Number.parseFloat(text);
    if (!Number.isFinite(number)) return { sp: null, em: null };
    if (suffix === "px" || (!suffix && !factorToo)) return { sp: number, em: null };
    if (suffix === "rem") return { sp: number * 16, em: null };
    return ownSize ? { sp: number * fontSizeSp, em: null } : { sp: null, em: number };
  };
  const lineHeight = relative(raw["line-height"], true);
  const lineHeightText = raw["line-height"]?.trim();
  // A unitless line height is inherited as the factor, `em` as the computed length.
  const lineHeightIsFactor = lineHeightText !== undefined && lineHeightText !== "normal" && !unit(lineHeightText);
  const spacing = relative(raw["letter-spacing"], false);
  const lineHeightSp = lineHeight.sp;
  const letterSpacingSp = spacing.sp ?? 0;
  const textAlignMap: Record<string, string> = {
    center: "TextAlign.Center",
    end: "TextAlign.End",
    right: "TextAlign.Right",
    start: "TextAlign.Start",
    left: "TextAlign.Left",
  };
  const resolvedMaxLines = maxLines ?? (raw["max-lines"] ? Number.parseInt(raw["max-lines"], 10) : null);
  const textColor = parseColor(raw.color);

  const declared = (textColor !== null ? textBits.color : 0) |
    (sizeRaw !== undefined ? textBits.size : 0) |
    (raw["font-weight"] !== undefined ? textBits.weight : 0) |
    (raw["font-style"] !== undefined ? textBits.italic : 0) |
    (raw["line-height"] !== undefined ? textBits.lineHeight : 0) |
    (raw["letter-spacing"] !== undefined ? textBits.letterSpacing : 0) |
    (raw["text-align"] !== undefined ? textBits.textAlign : 0) |
    (raw["font-variant-numeric"] !== undefined ? textBits.tabular : 0) |
    (raw["word-break"] !== undefined ? textBits.lineBreak : 0) |
    (raw["text-decoration"] === "underline" ? textBits.underline : 0);

  const text: ResolvedTextSpec = {
    declared,
    fontSizeEm,
    lineHeightFactor: lineHeightIsFactor ? Number.parseFloat(lineHeightText!) : null,
    lineHeightEm: lineHeight.em,
    letterSpacingEm: spacing.em,
    fontSizeSp,
    fontWeight,
    italic: raw["font-style"] === "italic",
    colorKt: textColor?.kt ?? null,
    // `auto` and `currentColor` are the text colour of whoever draws the caret: unspecified, over an inherited one.
    caretKt: raw["caret-color"] === undefined ? null : parseColor(raw["caret-color"])?.kt ?? "Color.Unspecified",
    lineHeightSp,
    letterSpacingSp,
    textAlignKt: raw["text-align"] ? (textAlignMap[raw["text-align"]] ?? null) : null,
    underline: raw["text-decoration"] === "underline",
    tabular: raw["font-variant-numeric"] === "tabular-nums",
    uppercase: raw["text-transform"] === "uppercase",
    keepAll: raw["word-break"] === "keep-all",
    breakAll: raw["word-break"] === "break-all",
    hyphens: raw.hyphens === "auto" ? "auto" : raw.hyphens === "none" ? "none" : null,
    preLine: raw["white-space"] === "pre-line",
    nowrap: raw["white-space"] === "nowrap",
    maxLines: resolvedMaxLines,
    // KILN-17 item 4: `-webkit-line-clamp` text ends with an ellipsis like the browser does;
    // plain `overflow: hidden` stays clipped.
    ellipsis: raw["text-overflow"] === "ellipsis" || resolvedMaxLines !== null,
    clip: raw.overflow === "hidden",
    needsWhitespaceCollapse: raw["white-space"] === "pre-line" || raw["text-transform"] === "uppercase",
    fontFamilyName: (() => {
      const ff = raw["font-family"]?.trim();
      if (!ff || ["initial", "unset", "inherit"].includes(ff)) return null;
      const first = ff.split(",")[0]?.trim().replace(/^["']|["']$/g, "") ?? "";
      if (!first) return null;
      return first.toLowerCase() === "inter" ? "" : first;
    })(),
  };

  return {
    raw,
    display,
    isHidden: display === "none",
    // Without `display` a `div` or `dialog` is a block container: a column of full-width children (KILN-26).
    direction: raw["flex-direction"] === "column" || (tag === "Box" || tag === "Scroll" || isOverlay) &&
      (raw.display ?? "block") === "block" ? "column" : "row",
    wrap: raw["flex-wrap"] === "wrap",
    justifyContent: raw["justify-content"] ?? "start",
    alignItems: raw["align-items"] ?? "stretch",
    alignSelf: raw["align-self"] ?? "auto",
    alignContent: raw["align-content"] ?? "stretch",
    rowGap: parseNumber(raw["row-gap"], 0),
    columnGap: parseNumber(raw["column-gap"], 0),
    grow: parseNumber(raw["flex-grow"], 0),
    shrink: parseNumber(raw["flex-shrink"], 1),
    basis: length("flex-basis"),
    width: length("width"),
    height: length("height"),
    minWidth: length("min-width"),
    minHeight: length("min-height"),
    maxWidth: length("max-width"),
    maxHeight: length("max-height"),
    margin: [marginEdge("top"), marginEdge("right"), marginEdge("bottom"), marginEdge("left")],
    padding: edgeLen("padding"),
    borderWidths: [borderWidth("top"), borderWidth("right"), borderWidth("bottom"), borderWidth("left")],
    borderColors: [borderColor("top"), borderColor("right"), borderColor("bottom"), borderColor("left")],
    borderStyles: [borderStyle("top"), borderStyle("right"), borderStyle("bottom"), borderStyle("left")],
    boxSizing: raw["box-sizing"] === "content-box" ? "content-box" : "border-box",
    aspectRatio,
    position,
    inset: [insetEdge("top"), insetEdge("right"), insetEdge("bottom"), insetEdge("left")],
    zIndex,
    overflowHidden: raw.overflow === "hidden",
    layoutDirection: raw.direction === "rtl" ? "rtl" : raw.direction === "ltr" ? "ltr" : null,
    backgroundColor: parseColor(raw["background-color"]),
    backgrounds: parseBackgrounds(raw),
    radii: [
      length("border-top-left-radius") ?? { dp: 0, percent: null },
      length("border-top-right-radius") ?? { dp: 0, percent: null },
      length("border-bottom-right-radius") ?? { dp: 0, percent: null },
      length("border-bottom-left-radius") ?? { dp: 0, percent: null },
    ],
    shadows: parseShadows(raw["box-shadow"]),
    opacity: parseNumber(raw.opacity, 1),
    transform: parseTransform(raw.transform),
    transformOrigin: parsePosition(raw["transform-origin"], { dp: 0, percent: 50 }, { dp: 0, percent: 50 }),
    filters: parseFilters(raw.filter),
    clipPolygon: parseClipPolygon(raw["clip-path"]),
    maskImage: raw["mask-image"] && raw["mask-image"] !== "none" ? parseLinearGradient(raw["mask-image"]) : null,
    pointerEventsNone: raw["pointer-events"] === "none",
    visibilityHidden: raw.visibility === "hidden",
    objectFit: raw["object-fit"] === "cover" ? "cover" : "contain",
    text,
  };
}

// === Kotlin Literal Emitters ===

export function ktDouble(n: number): string {
  return Number.isInteger(n) ? `${n}.0` : String(n);
}

export function ktFloat(n: number): string {
  return `${n}f`;
}

export function ktDp(n: number): string {
  return n < 0 ? `(${n}).dp` : `${n}.dp`;
}

/** The dp part of a length as a Kotlin `Double`. */
export function ktLenDouble(len: ParsedLength): string {
  return len.dyn?.dp ?? ktDouble(len.dp);
}

/** The dp part of a length as a Kotlin `Dp`. */
export function ktLenDp(len: ParsedLength): string {
  return len.dyn?.dp ? `(${len.dyn.dp}).dp` : ktDp(len.dp);
}

export function ktLength(len: ParsedLength | null): string {
  if (!len) return "null";
  if (len.dyn) {
    const dp = ktLenDouble(len);
    if (len.percent === null) return `LayoutLength(${dp})`;
    return `LayoutLength(${dp}, ${len.dyn.pct ? `(${len.dyn.pct}) * 100.0` : ktDouble(len.percent)})`;
  }
  if (len.percent === null) return len.dp === 0 ? "LayoutLength()" : `LayoutLength(${ktDouble(len.dp)})`;
  if (len.dp === 0) return `LayoutLength(percent = ${ktDouble(len.percent)})`;
  return `LayoutLength(${ktDouble(len.dp)}, ${ktDouble(len.percent)})`;
}

export function ktAlign(value: string): string {
  switch (value) {
    case "end":
    case "flex-end": return "LayoutAlignment.End";
    case "center": return "LayoutAlignment.Center";
    case "stretch": return "LayoutAlignment.Stretch";
    case "baseline": return "LayoutAlignment.Baseline";
    case "space-between": return "LayoutAlignment.SpaceBetween";
    case "space-around": return "LayoutAlignment.SpaceAround";
    case "space-evenly": return "LayoutAlignment.SpaceEvenly";
    case "auto": return "LayoutAlignment.Auto";
    default: return "LayoutAlignment.Start";
  }
}

export function ktDisplay(value: string): string {
  switch (value) {
    case "none": return "LayoutDisplay.None";
    case "block": return "LayoutDisplay.Block";
    case "inline-block": return "LayoutDisplay.InlineBlock";
    case "inline-flex": return "LayoutDisplay.InlineFlex";
    default: return "LayoutDisplay.Flex";
  }
}

export function ktEasing(easing: string): string {
  switch (easing) {
    case "linear": return "LinearEasing";
    case "ease-in": return "KilnEaseIn";
    case "ease-out": return "KilnEaseOut";
    case "ease-in-out": return "KilnEaseInOut";
    case "ease": return "KilnEase";
    default: {
      const m = /^cubic-bezier\(([^)]+)\)$/.exec(easing);
      if (m) {
        const p = m[1].split(",").map(s => Number.parseFloat(s.trim()));
        if (p.length === 4 && p.every(Number.isFinite)) {
          return `CubicBezierEasing(${p[0]}f, ${p[1]}f, ${p[2]}f, ${p[3]}f)`;
        }
      }
      return "KilnEase";
    }
  }
}

export function isZeroLen(l: ParsedLength | null): boolean {
  return l !== null && !l.dyn && l.dp === 0 && l.percent === null;
}

export function isAllZeroEdges(e: [ParsedLength, ParsedLength, ParsedLength, ParsedLength]): boolean {
  return e.every(isZeroLen);
}

export function isAllZeroDouble(e: [number, number, number, number]): boolean {
  return e[0] === 0 && e[1] === 0 && e[2] === 0 && e[3] === 0;
}

export function isAllNullEdges(e: [ParsedLength | null, ParsedLength | null, ParsedLength | null, ParsedLength | null]): boolean {
  return e[0] === null && e[1] === null && e[2] === null && e[3] === null;
}

export function isAllZeroNullableEdges(e: [ParsedLength | null, ParsedLength | null, ParsedLength | null, ParsedLength | null]): boolean {
  return e.every(isZeroLen);
}

export function ktLengthEdges(e: [ParsedLength, ParsedLength, ParsedLength, ParsedLength]): string {
  if (isAllZeroEdges(e)) return "ZeroLengthEdges";
  if (e.every(x => x.dp === e[0].dp && x.percent === e[0].percent)) return `LayoutEdges(${ktLength(e[0])})`;
  return `LayoutEdges(${e.map(ktLength).join(", ")})`;
}

export function ktNullableLengthEdges(e: [ParsedLength | null, ParsedLength | null, ParsedLength | null, ParsedLength | null], defaultNull: boolean): string {
  if (defaultNull && isAllNullEdges(e)) return "AutoInsetEdges";
  if (!defaultNull && isAllZeroNullableEdges(e)) return "ZeroNullableLengthEdges";
  if (e.every(x => (x === null && e[0] === null) || (x !== null && e[0] !== null && x.dp === e[0].dp && x.percent === e[0].percent))) {
    return `LayoutEdges(${ktLength(e[0])})`;
  }
  return `LayoutEdges(${e.map(ktLength).join(", ")})`;
}

export function ktDoubleEdges(e: [number, number, number, number]): string {
  if (isAllZeroDouble(e)) return "ZeroDoubleEdges";
  if (e[0] === e[1] && e[1] === e[2] && e[2] === e[3]) return `LayoutEdges(${ktDouble(e[0])})`;
  return `LayoutEdges(${e.map(ktDouble).join(", ")})`;
}

export function ktCorners(r: [ParsedLength, ParsedLength, ParsedLength, ParsedLength]): string {
  if (r.every(x => !x.dyn && x.dp === r[0].dp && x.percent === r[0].percent)) return `KilnCorners(${ktLength(r[0])})`;
  return `KilnCorners(${r.map(ktLength).join(", ")})`;
}

export function ktComposeShape(r: [ParsedLength, ParsedLength, ParsedLength, ParsedLength]): string | null {
  if (isAllZeroEdges(r)) return null;
  if (r.some(x => x.dyn)) {
    return r.every(x => x.percent === null) ? `RoundedCornerShape(${r.map(ktLenDp).join(", ")})` : null;
  }
  const allEqual = r.every(x => x.dp === r[0].dp && x.percent === r[0].percent);
  if (allEqual) {
    if (r[0].percent === 50 && r[0].dp === 0) return "CircleShape";
    if (r[0].percent === null) return `RoundedCornerShape(${ktDp(r[0].dp)})`;
    if (r[0].dp === 0) return `RoundedCornerShape(${Math.round(r[0].percent)})`;
  }
  if (r.every(x => x.percent === null)) {
    return `RoundedCornerShape(${r.map(x => ktDp(x.dp)).join(", ")})`;
  }
  if (r.every(x => x.dp === 0 && x.percent !== null)) {
    return `RoundedCornerShape(${r.map(x => Math.round(x.percent!)).join(", ")})`;
  }
  return null;
}

export function ktFlexItemData(s: ResolvedElementStyle): string {
  const args: string[] = [];
  if (s.grow !== 0) args.push(`grow = ${ktDouble(s.grow)}`);
  if (s.shrink !== 1) args.push(`shrink = ${ktDouble(s.shrink)}`);
  if (s.basis) args.push(`basis = ${ktLength(s.basis)}`);
  if (s.alignSelf !== "auto") args.push(`alignSelf = ${ktAlign(s.alignSelf)}`);
  if (s.width) args.push(`width = ${ktLength(s.width)}`);
  if (s.height) args.push(`height = ${ktLength(s.height)}`);
  if (s.minWidth) args.push(`minWidth = ${ktLength(s.minWidth)}`);
  if (s.minHeight) args.push(`minHeight = ${ktLength(s.minHeight)}`);
  if (s.maxWidth) args.push(`maxWidth = ${ktLength(s.maxWidth)}`);
  if (s.maxHeight) args.push(`maxHeight = ${ktLength(s.maxHeight)}`);
  if (!isAllZeroNullableEdges(s.margin)) args.push(`margin = ${ktNullableLengthEdges(s.margin, false)}`);
  if (s.boxSizing === "content-box") {
    args.push("boxSizing = LayoutBoxSizing.ContentBox");
    if (!isAllZeroEdges(s.padding)) args.push(`padding = ${ktLengthEdges(s.padding)}`);
    if (!isAllZeroDouble(s.borderWidths)) args.push(`border = ${ktDoubleEdges(s.borderWidths)}`);
  }
  if (s.aspectRatio !== null) args.push(`aspectRatio = ${ktDouble(s.aspectRatio)}`);
  if (s.position !== "static") {
    args.push(`position = LayoutPosition.${s.position === "absolute" ? "Absolute" : "Relative"}`);
  }
  if (!isAllNullEdges(s.inset)) args.push(`inset = ${ktNullableLengthEdges(s.inset, true)}`);
  if (s.zIndex !== null) args.push(`zIndex = ${ktFloat(s.zIndex)}`);
  if (s.overflowHidden) args.push("overflowHidden = true");
  if (s.display !== "flex") args.push(`display = ${ktDisplay(s.display)}`);

  if (args.length === 0) return "KilnFlexItemData.Default";
  return `KilnFlexItemData(${args.join(", ")})`;
}

export function ktLinearGradient(g: ParsedLinearGradient): string {
  const stops = g.stops.map(s => `KilnGradientStop(${s.color}, ${ktLength(s.position)})`).join(", ");
  return `KilnGradient.Linear(${ktDouble(g.angle)}, listOf(${stops}))`;
}

/**
 * Emits a stock Compose Brush when a single background layer is an axial linear-gradient
 * (0/90/180/270 deg) with percentage/auto stops and no custom tiling; otherwise returns null
 * so the caller falls back to `Modifier.kilnBackgroundLayers(...)`.
 */
export function ktStockBackgroundBrush(layers: ParsedBackgroundLayer[]): string | null {
  if (layers.length !== 1) return null;
  const layer = layers[0];
  if (layer.kind !== "linear" || layer.width !== null || layer.height !== null) return null;
  if (!isZeroLen(layer.posX) || !isZeroLen(layer.posY)) return null;
  const angle = ((layer.angle ?? 180) % 360 + 360) % 360;
  if (angle !== 0 && angle !== 90 && angle !== 180 && angle !== 270) return null;
  if (layer.stops.some(s => s.position !== null && (s.position.dp !== 0 || s.position.percent === null))) return null;

  const n = layer.stops.length;
  const resolvedFracs = layer.stops.map((s, i) => {
    if (s.position !== null && s.position.percent !== null) return s.position.percent / 100;
    if (i === 0) return 0;
    if (i === n - 1) return 1;
    return null;
  });
  // Fill any missing intermediate stops linearly
  let prev = 0;
  for (let i = 1; i < n; i++) {
    if (resolvedFracs[i] !== null) {
      const from = resolvedFracs[prev]!;
      const to = resolvedFracs[i]!;
      for (let j = prev + 1; j < i; j++) {
        resolvedFracs[j] = from + (to - from) * (j - prev) / (i - prev);
      }
      prev = i;
    }
  }
  const reverse = angle === 0 || angle === 270;
  const pairs = layer.stops.map((s, i) => {
    const f = reverse ? 1 - resolvedFracs[i]! : resolvedFracs[i]!;
    return { f: Number(f.toFixed(6)), color: s.color };
  });
  if (reverse) pairs.reverse();
  const stopArgs = pairs.map(p => `${p.f}f to ${p.color}`).join(", ");
  const fn = (angle === 90 || angle === 270) ? "Brush.horizontalGradient" : "Brush.verticalGradient";
  return `${fn}(${stopArgs})`;
}

export interface AxialGradientStrip {
  /** Gradient runs left-to-right (true) or top-to-bottom (false). */
  horizontal: boolean;
  /** Gradient runs against the strip direction (CSS 0/270 deg): the runtime flips the shader axis. */
  reverse: boolean;
  /** `0f to Color(...), 1f to Color(...)`, fractions increasing along the gradient direction. */
  stopArgs: string;
  /** Two stops share a fraction: the strip keeps the default brush path (hard step). */
  duplicate: boolean;
}

/**
 * KILN-17 item 3: resolves the same single axial linear-gradient layer as [ktStockBackgroundBrush]
 * into a bitmap-strip description. The runtime renders a 1×height (or width×1) strip at the exact
 * element size and stretches it, matching the shader pixel for pixel; rounded corners and duplicate
 * stop fractions stay on the brush path.
 */
export function ktAxialGradientStrip(layers: ParsedBackgroundLayer[]): AxialGradientStrip | null {
  if (layers.length !== 1) return null;
  const layer = layers[0];
  if (layer.kind !== "linear" || layer.width !== null || layer.height !== null) return null;
  if (!isZeroLen(layer.posX) || !isZeroLen(layer.posY)) return null;
  const angle = ((layer.angle ?? 180) % 360 + 360) % 360;
  if (angle !== 0 && angle !== 90 && angle !== 180 && angle !== 270) return null;
  if (layer.stops.some(s => s.position !== null && (s.position.dp !== 0 || s.position.percent === null))) return null;

  const n = layer.stops.length;
  const resolvedFracs = layer.stops.map((s, i) => {
    if (s.position !== null && s.position.percent !== null) return s.position.percent / 100;
    if (i === 0) return 0;
    if (i === n - 1) return 1;
    return null;
  });
  let prev = 0;
  for (let i = 1; i < n; i++) {
    if (resolvedFracs[i] !== null) {
      const from = resolvedFracs[prev]!;
      const to = resolvedFracs[i]!;
      for (let j = prev + 1; j < i; j++) {
        resolvedFracs[j] = from + (to - from) * (j - prev) / (i - prev);
      }
      prev = i;
    }
  }
  return {
    horizontal: angle === 90 || angle === 270,
    reverse: angle === 0 || angle === 270,
    stopArgs: resolvedFracs.map((f, i) => `${Number(f!.toFixed(6))}f to ${layer.stops[i].color}`).join(", "),
    duplicate: new Set(resolvedFracs).size !== resolvedFracs.length,
  };
}

export function ktBackgroundLayersExpr(layers: ParsedBackgroundLayer[]): string {
  const items = layers.map(layer => {
    const grad = layer.kind === "linear"
      ? ktLinearGradient({ angle: layer.angle ?? 180, stops: layer.stops })
      : `KilnGradient.Radial(center = KilnPosition(${ktLength(layer.center?.x ?? { dp: 0, percent: 50 })}, ${ktLength(layer.center?.y ?? { dp: 0, percent: 50 })}), circle = ${layer.circle ? "true" : "false"}, stops = listOf(${layer.stops.map(s => `KilnGradientStop(${s.color}, ${ktLength(s.position)})`).join(", ")}))`;
    return `KilnBackground(gradient = ${grad}, position = KilnPosition(${ktLength(layer.posX)}, ${ktLength(layer.posY)}), width = ${ktLength(layer.width)}, height = ${ktLength(layer.height)}, repeat = ${layer.repeat ? "true" : "false"})`;
  });
  return `listOf(${items.join(", ")})`;
}

export function ktShadowShape(r: [ParsedLength, ParsedLength, ParsedLength, ParsedLength]): string {
  if (isAllZeroEdges(r)) return "RectangleShape";
  return ktComposeShape(r) ?? `KilnCornersShape(${ktCorners(r)})`;
}

export function ktStockShadowCall(shadow: ParsedShadow, shapeExpr: string): string {
  const fn = shadow.inset ? "innerShadow" : "dropShadow";
  const args: string[] = [
    `radius = ${ktDp(shadow.blur)}`,
    `color = ${shadow.color}`,
  ];
  if (shadow.spread !== 0) args.push(`spread = ${ktDp(shadow.spread)}`);
  if (shadow.x !== 0 || shadow.y !== 0) {
    args.push(`offset = DpOffset(${ktDp(shadow.x)}, ${ktDp(shadow.y)})`);
  }
  return `.${fn}(${shapeExpr}, Shadow(${args.join(", ")}))`;
}

/**
 * Emits chained stock Compose `Modifier.dropShadow(...)` calls for outer shadows in CSS paint order
 * (CSS lists topmost shadow first, Compose draws modifiers in order so we reverse).
 */
export function ktStockDropShadowChain(
  shadows: ParsedShadow[],
  radii: [ParsedLength, ParsedLength, ParsedLength, ParsedLength],
): string {
  const outer = shadows.filter(s => !s.inset).reverse();
  if (outer.length === 0) return "";
  const shapeExpr = ktShadowShape(radii);
  return outer.map(s => ktStockShadowCall(s, shapeExpr)).join("");
}

/**
 * Emits chained stock Compose `Modifier.innerShadow(...)` calls for inset shadows in CSS paint order.
 */
export function ktStockInnerShadowChain(
  shadows: ParsedShadow[],
  radii: [ParsedLength, ParsedLength, ParsedLength, ParsedLength],
): string {
  const inset = shadows.filter(s => s.inset).reverse();
  if (inset.length === 0) return "";
  const shapeExpr = ktShadowShape(radii);
  return inset.map(s => ktStockShadowCall(s, shapeExpr)).join("");
}

export function ktLineBreak(t: ResolvedTextSpec): string | null {
  return t.keepAll ? "LineBreak.Simple.copy(wordBreak = LineBreak.WordBreak.Phrase)"
    : t.breakAll ? "LineBreak.Simple.copy(strictness = LineBreak.Strictness.Loose)" : null;
}

export function ktTextStyle(t: ResolvedTextSpec): string {
  const args: string[] = [
    `fontSize = ${t.fontSizeSp}.sp`,
    `fontWeight = FontWeight(${t.fontWeight})`,
    "platformStyle = KilnDefaultPlatformTextStyle",
  ];
  // A themed colour is painted through a producer: a text style is a constant of the file.
  if (t.colorKt && !readsTheme(t.colorKt)) args.push(`color = ${t.colorKt}`);
  if (t.italic) {
    args.push("fontStyle = FontStyle.Italic");
    args.push("fontSynthesis = FontSynthesis.Style");
  }
  if (t.lineHeightSp !== null) {
    args.push(`lineHeight = ${t.lineHeightSp}.sp`);
    args.push("lineHeightStyle = KilnDefaultLineHeightStyle");
  }
  if (t.letterSpacingSp !== 0) args.push(`letterSpacing = ${t.letterSpacingSp}.sp`);
  if (t.textAlignKt) args.push(`textAlign = ${t.textAlignKt}`);
  if (t.underline) args.push("textDecoration = TextDecoration.Underline");
  if (t.tabular) args.push('fontFeatureSettings = "tnum"');
  const lineBreak = ktLineBreak(t);
  if (lineBreak) args.push(`lineBreak = ${lineBreak}`);
  if (t.hyphens === "auto") args.push("hyphens = Hyphens.Auto");
  else if (t.hyphens === "none") args.push("hyphens = Hyphens.None");
  return `TextStyle(${args.join(", ")})`;
}

export interface ElementStyleAnalysis {
  scopedClasses: string[];
  hasHover: boolean;
  hasActive: boolean;
  hasFocus: boolean;
  hasFocusVisible: boolean;
  hasDisabled: boolean;
  hasLeaving: boolean;
  hasStarting: boolean;
  mediaConditions: MediaCondition[];
  hasMediaWidth: boolean;
  hasMediaHeight: boolean;
  hasMediaReduced: boolean;
  base: ResolvedElementStyle;
  starting: ResolvedElementStyle | null;
  transitions: ReturnType<typeof motion>["transitions"];
  animations: ReturnType<typeof motion>["animations"];
  exitDurationMs: number;
}

export function analyzeElementStyles(
  css: CssIr | undefined,
  ownSheets: CssModule[],
  keyframes: Keyframes[],
  tag: string,
  allScoped: string[],
  baseScoped: string[],
): ElementStyleAnalysis {
  const classSet = new Set(allScoped);
  const matchingRules = ownSheets.flatMap(sheet =>
    sheet.rules.filter(rule => rule.selectors.some(sel => classSet.has(sel.scoped))),
  );
  const states = new Set(matchingRules.flatMap(r => r.selectors.filter(s => classSet.has(s.scoped)).map(s => s.state)));
  const hasStarting = matchingRules.some(r => r.phase === "starting");
  const mediaKeySet = new Set<string>();
  const mediaConditions: MediaCondition[] = [];
  for (const r of matchingRules) {
    for (const m of r.media) {
      const k = `${m.feature}:${m.value}`;
      if (!mediaKeySet.has(k)) {
        mediaKeySet.add(k);
        mediaConditions.push(m);
      }
    }
  }

  const resolveFor = (classes: string[], extra: { states?: string[]; leaving?: boolean; starting?: boolean; width?: number; height?: number; reducedMotion?: boolean } = {}): { raw: Record<string, string>; decls: Record<string, CssValue>; maxLines?: number } => {
    if (!css || classes.length === 0) return { raw: {}, decls: {} };
    const decls = cascade(css, { classes, ...extra });
    const raw: Record<string, string> = {};
    for (const [k, v] of Object.entries(decls)) raw[k] = v.css;
    // Find winning maxLines from matching rules
    let maxLines: number | undefined;
    for (const sheet of ownSheets) {
      for (const rule of sheet.rules) {
        if (rule.maxLines === undefined || rule.phase === "starting") continue;
        if (rule.selectors.some(s => classes.includes(s.scoped) && !s.ancestor && (s.state === "base" || extra.states?.includes(s.state)))) {
          maxLines = rule.maxLines;
        }
      }
    }
    return { raw, decls, maxLines };
  };

  const baseRes = resolveFor(baseScoped);
  const base = resolveDeclarations(baseRes.raw, tag, baseRes.maxLines);
  const startRes = hasStarting ? resolveFor(baseScoped, { starting: true }) : null;
  const starting = startRes ? resolveDeclarations(startRes.raw, tag, startRes.maxLines) : null;
  const baseMotion = css && baseScoped.length ? motion(baseRes.decls, keyframes) : { transitions: [], animations: [] };

  const exitMs = css ? exitDurationMs({ ...css, modules: ownSheets }, allScoped) : 0;

  return {
    scopedClasses: allScoped,
    hasHover: states.has("hover"),
    hasActive: states.has("active"),
    hasFocus: states.has("focus"),
    hasFocusVisible: states.has("focus-visible"),
    hasDisabled: states.has("disabled"),
    hasLeaving: states.has("leaving"),
    hasStarting,
    mediaConditions,
    hasMediaWidth: mediaConditions.some(m => m.feature.endsWith("width")),
    hasMediaHeight: mediaConditions.some(m => m.feature.endsWith("height")),
    hasMediaReduced: mediaConditions.some(m => m.feature === "prefers-reduced-motion"),
    base,
    starting,
    transitions: baseMotion.transitions,
    animations: baseMotion.animations,
    exitDurationMs: exitMs,
  };
}
