import * as ast from "tsrs/ast";
import { matches } from "../style/grammar.ts";
import { tokenize } from "../style/syntax.ts";

export type UiSvgColor = "none" | "currentColor" | string;

export interface UiSvgPaint {
  fill: UiSvgColor;
  fillRule: "nonzero" | "evenodd";
  stroke: UiSvgColor;
  strokeWidth: number;
  strokeLinecap: "butt" | "round" | "square";
  strokeLinejoin: "miter" | "round" | "bevel";
  strokeMiterlimit: number;
  opacity: number;
  fillOpacity: number;
  strokeOpacity: number;
}

export type UiSvgShape =
  | { kind: "group"; opacity: number; children: UiSvgShape[] }
  | { kind: "path"; d: string; paint: UiSvgPaint }
  | { kind: "circle"; cx: number; cy: number; r: number; paint: UiSvgPaint }
  | { kind: "ellipse"; cx: number; cy: number; rx: number; ry: number; paint: UiSvgPaint }
  | { kind: "rect"; x: number; y: number; width: number; height: number; rx: number; ry: number; paint: UiSvgPaint }
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number; paint: UiSvgPaint }
  | { kind: "polyline"; points: number[]; paint: UiSvgPaint }
  | { kind: "polygon"; points: number[]; paint: UiSvgPaint };

export interface UiSvgStop {
  /** 0…1, never less than the one before. */
  offset: number;
  color: UiSvgColor;
  opacity: number;
  /** The `class` of the `<stop>`; `resolveElements` turns its CSS into `color` and `opacity`. */
  classes?: { module: string; name: string }[];
  span?: { file: string; start: number; end: number };
}

export interface UiSvgGradient {
  id: string;
  units: "objectBoundingBox" | "userSpaceOnUse";
  /** Fractions of the box of the shape, or units of the `viewBox` with `userSpaceOnUse`. */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stops: UiSvgStop[];
}

export interface UiSvgSpec {
  viewBox: [number, number, number, number];
  shapes: UiSvgShape[];
  /** The gradients of the `<defs>`; a paint names one as `url(#id)`. */
  gradients?: UiSvgGradient[];
  /** Where the source writes an `id` of a gradient or a `url()` of one: the web renames them per element. */
  ids?: { start: number; end: number; id: string; url: boolean }[];
}

const DEFAULT_PAINT: UiSvgPaint = {
  fill: "#000000",
  fillRule: "nonzero",
  stroke: "none",
  strokeWidth: 1,
  strokeLinecap: "butt",
  strokeLinejoin: "miter",
  strokeMiterlimit: 4,
  opacity: 1,
  fillOpacity: 1,
  strokeOpacity: 1,
};

const PRESENTATION_ATTRS = new Set([
  "fill", "fill-rule", "stroke", "stroke-width", "stroke-linecap",
  "stroke-linejoin", "stroke-miterlimit", "opacity", "fill-opacity", "stroke-opacity",
]);

const SHAPE_ATTRS: Record<string, ReadonlySet<string>> = {
  g: new Set(),
  path: new Set(["d"]),
  circle: new Set(["cx", "cy", "r"]),
  ellipse: new Set(["cx", "cy", "rx", "ry"]),
  rect: new Set(["x", "y", "width", "height", "rx", "ry"]),
  line: new Set(["x1", "y1", "x2", "y2"]),
  polyline: new Set(["points"]),
  polygon: new Set(["points"]),
};

const ROOT_IGNORED_ATTRS = new Set([
  "id", "class", "style", "aria-label", "ref", "onFocus", "onBlur", "children",
  "viewBox", "preserveAspectRatio", "aria-hidden", "role",
]);

const GRADIENT_ATTRS = new Set(["id", "x1", "y1", "x2", "y2", "gradientUnits", "spreadMethod"]);
const STOP_ATTRS = new Set(["offset", "stop-color", "stop-opacity", "class"]);

/** `url(#id)`, quoted or not. */
const localUrl = /^url\(\s*(["']?)#([^"'()\s]+)\1\s*\)$/;
/** The id which a paint of the form `url(#id)` names. */
export const svgPaintRef = (paint: UiSvgColor): string | undefined => localUrl.exec(paint)?.[2];

type ReportFn = (code: "K127", node: ast.Node, message: string) => void;
/** What `<stop>` needs of the module being parsed: its CSS classes and the position of a node. */
export interface SvgHost {
  classes(expression: ast.Expression): { module: string; name: string }[];
  span(node: ast.Node): { file: string; start: number; end: number };
}

function staticStringAttr(attr: ast.JsxAttribute, report: ReportFn): string | undefined {
  const init = attr.initializer;
  if (!init) return "true";
  if (ast.isStringLiteral(init)) return init.text;
  if (ast.isJsxExpression(init) && init.expression) {
    const expr = init.expression;
    if (ast.isStringLiteral(expr) || ast.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
    if (ast.isNumericLiteral(expr)) return expr.text;
    if (ast.isPrefixUnaryExpression(expr) && expr.operator === ast.SyntaxKind.MinusToken &&
      ast.isNumericLiteral(expr.operand)) return `-${expr.operand.text}`;
    if (expr.kind === ast.SyntaxKind.TrueKeyword) return "true";
    if (expr.kind === ast.SyntaxKind.FalseKeyword) return "false";
  }
  report("K127", init, "SVG attributes must be static literals; switch between two <svg> icons with <Show>.");
  return undefined;
}

function parseColorValue(raw: string): UiSvgColor | undefined {
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (lower === "none") return "none";
  if (lower === "currentcolor") return "currentColor";
  try {
    const tokens = tokenize(trimmed);
    if (matches("<color>", tokens)) return trimmed;
  } catch {
    // invalid syntax
  }
  return undefined;
}

function parseNum(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed)) return undefined;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : undefined;
}

function parsePoints(raw: string): number[] | undefined {
  const nums: number[] = [];
  const re = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/gi;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const gap = raw.slice(last, m.index);
    if (gap && !/^[\s,]+$/.test(gap)) return undefined;
    const n = Number(m[0]);
    if (!Number.isFinite(n)) return undefined;
    nums.push(n);
    last = m.index + m[0].length;
  }
  if (raw.slice(last).trim()) return undefined;
  if (nums.length < 4 || nums.length % 2 !== 0) return undefined;
  return nums;
}

/** Validates SVG path `d` syntax including compact notation and glued arc flags (`a1 1 0 012 2`). */
export function validateSvgPathData(d: string): boolean {
  let i = 0;
  const len = d.length;
  const skipWs = () => { while (i < len && /[\s,]/.test(d[i])) i++; };
  const readNum = (): boolean => {
    skipWs();
    const m = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(d.slice(i));
    if (!m) return false;
    i += m[0].length;
    return true;
  };
  const readFlag = (): boolean => {
    skipWs();
    if (i < len && (d[i] === "0" || d[i] === "1")) { i++; return true; }
    return false;
  };
  const argCounts: Record<string, number> = {
    M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0,
  };
  let cmd = "";
  skipWs();
  while (i < len) {
    const ch = d[i];
    if (/[A-Za-z]/.test(ch)) {
      const upper = ch.toUpperCase();
      if (!(upper in argCounts)) return false;
      cmd = ch;
      i++;
      if (upper === "Z") { skipWs(); continue; }
    } else if (!cmd || cmd.toUpperCase() === "Z") {
      return false;
    } else {
      if (cmd === "M") cmd = "L";
      else if (cmd === "m") cmd = "l";
    }
    const upper = cmd.toUpperCase();
    if (upper === "A") {
      if (!readNum() || !readNum() || !readNum() || !readFlag() || !readFlag() || !readNum() || !readNum()) return false;
    } else {
      const count = argCounts[upper];
      for (let k = 0; k < count; k++) if (!readNum()) return false;
    }
    skipWs();
  }
  return true;
}

function applyPresentation(
  attrs: Map<string, { value: string; node: ast.Node }>,
  inherited: UiSvgPaint,
  report: ReportFn,
): UiSvgPaint {
  const next: UiSvgPaint = { ...inherited };
  for (const [key, { value, node }] of attrs) {
    if (!PRESENTATION_ATTRS.has(key)) continue;
    switch (key) {
      case "fill":
      case "stroke": {
        if (/url\s*\(/i.test(value)) {
          const ref = localUrl.exec(value.trim());
          if (key === "stroke") report("K127", node, "A gradient on stroke is not supported; only fill takes url(#id).");
          else if (ref) next.fill = `url(#${ref[2]})`;
          else report("K127", node, `Unsupported SVG fill "${value}": url(#id) names a gradient of this <svg>, with no fallback colour and no other document.`);
          break;
        }
        const c = parseColorValue(value);
        if (!c) report("K127", node, `Invalid SVG ${key} color "${value}".${value.startsWith("var(") ? ` An SVG attribute takes no token. Hint: ${key}="currentColor" and set color in CSS.` : ""}`);
        else next[key] = c;
        break;
      }
      case "fill-rule":
        if (value === "nonzero" || value === "evenodd") next.fillRule = value;
        else report("K127", node, `Invalid SVG fill-rule "${value}"; expected nonzero or evenodd.`);
        break;
      case "stroke-linecap":
        if (value === "butt" || value === "round" || value === "square") next.strokeLinecap = value;
        else report("K127", node, `Invalid SVG stroke-linecap "${value}".`);
        break;
      case "stroke-linejoin":
        if (value === "miter" || value === "round" || value === "bevel") next.strokeLinejoin = value;
        else report("K127", node, `Invalid SVG stroke-linejoin "${value}".`);
        break;
      case "stroke-width": {
        const n = parseNum(value);
        if (n === undefined || n < 0) report("K127", node, `Invalid SVG stroke-width "${value}".`);
        else next.strokeWidth = n;
        break;
      }
      case "stroke-miterlimit": {
        const n = parseNum(value);
        if (n === undefined || n < 1) report("K127", node, `Invalid SVG stroke-miterlimit "${value}".`);
        else next.strokeMiterlimit = n;
        break;
      }
      case "opacity": {
        const n = parseNum(value);
        if (n === undefined) report("K127", node, `Invalid SVG opacity "${value}".`);
        else next.opacity = Math.max(0, Math.min(1, n));
        break;
      }
      case "fill-opacity": {
        const n = parseNum(value);
        if (n === undefined) report("K127", node, `Invalid SVG fill-opacity "${value}".`);
        else next.fillOpacity = Math.max(0, Math.min(1, n));
        break;
      }
      case "stroke-opacity": {
        const n = parseNum(value);
        if (n === undefined) report("K127", node, `Invalid SVG stroke-opacity "${value}".`);
        else next.strokeOpacity = Math.max(0, Math.min(1, n));
        break;
      }
    }
  }
  return next;
}

export function parseSvgElement(
  node: ast.JsxElement | ast.JsxSelfClosingElement,
  source: ast.SourceFile,
  report: ReportFn,
  host: SvgHost,
): UiSvgSpec {
  const opening = ast.isJsxElement(node) ? node.openingElement : node;
  const rootAttrs = new Map<string, { value: string; node: ast.Node }>();
  let hasAriaLabel = false;
  for (const attr of opening.attributes.properties) {
    if (!ast.isJsxAttribute(attr)) continue;
    const name = attr.name.getText(source);
    if (name === "aria-label") { hasAriaLabel = true; continue; }
    if (ROOT_IGNORED_ATTRS.has(name) && name !== "viewBox" && name !== "preserveAspectRatio" && name !== "aria-hidden" && name !== "role") {
      continue;
    }
    const val = staticStringAttr(attr, report);
    if (val !== undefined) rootAttrs.set(name, { value: val, node: attr });
  }

  // Accessibility: aria-hidden="true" OR role="img" with aria-label
  const ariaHidden = rootAttrs.get("aria-hidden")?.value === "true";
  const roleImg = rootAttrs.get("role")?.value === "img";
  if (!ariaHidden && !(roleImg && hasAriaLabel)) {
    report("K127", opening.tagName, '<svg> requires aria-hidden="true" or role="img" with aria-label.');
  }

  // viewBox is required
  let viewBox: [number, number, number, number] = [0, 0, 24, 24];
  const vb = rootAttrs.get("viewBox");
  if (!vb) {
    report("K127", opening.tagName, "<svg> requires a static viewBox attribute.");
  } else {
    const parts = vb.value.trim().split(/[\s,]+/).map(parseNum);
    if (parts.length !== 4 || parts.some(p => p === undefined) || parts[2]! <= 0 || parts[3]! <= 0) {
      report("K127", vb.node, `Invalid SVG viewBox "${vb.value}".`);
    } else {
      viewBox = [parts[0]!, parts[1]!, parts[2]!, parts[3]!];
    }
  }

  const par = rootAttrs.get("preserveAspectRatio");
  if (par && par.value.trim() !== "xMidYMid meet") {
    report("K127", par.node, `Unsupported SVG preserveAspectRatio "${par.value}"; only "xMidYMid meet" is supported.`);
  }

  const gradients = new Map<string, UiSvgGradient>();
  const ids: NonNullable<UiSvgSpec["ids"]> = [];
  const spanOf = (at: ast.Node) => ({ start: at.getStart(source), end: at.end });
  const noteUrl = (attr: { value: string; node: ast.Node } | undefined) => {
    const ref = attr && localUrl.exec(attr.value.trim());
    if (ref) ids.push({ ...spanOf(attr.node), id: ref[2], url: true });
  };
  /** A reference may stand before its gradient, so all of them are read first. */
  const references: { id: string; node: ast.Node }[] = [];
  const noteReference = (attrs: Map<string, { value: string; node: ast.Node }>) => {
    const fill = attrs.get("fill");
    const ref = fill && localUrl.exec(fill.value.trim());
    if (ref) references.push({ id: ref[2], node: fill.node });
    noteUrl(fill);
  };

  /** The attributes of one tag of `<defs>`; `class` of a `<stop>` is not a literal. */
  function literalAttrs(opening: ast.JsxOpeningLikeElement, tagName: string, allowed: ReadonlySet<string>) {
    const attrs = new Map<string, { value: string; node: ast.Node }>();
    let classes: UiSvgStop["classes"];
    for (const attr of opening.attributes.properties) {
      if (!ast.isJsxAttribute(attr)) {
        report("K127", attr, "Spread attributes are not supported inside <svg>.");
        continue;
      }
      const name = attr.name.getText(source);
      if (!allowed.has(name)) {
        report("K127", attr, `Unsupported attribute "${name}" on <${tagName}>.`);
        continue;
      }
      if (name === "class") {
        const init = attr.initializer;
        if (init && ast.isJsxExpression(init) && init.expression) classes = host.classes(init.expression);
        else report("K127", attr, "A class of <stop> is a CSS module class.");
        continue;
      }
      const value = staticStringAttr(attr, report);
      if (value !== undefined) attrs.set(name, { value, node: attr });
    }
    return { attrs, classes };
  }

  /** A number or a percentage; `whole` is what 100% means. */
  function length(attr: { value: string; node: ast.Node } | undefined, name: string, fallback: number, whole: number): number {
    if (!attr) return fallback;
    const text = attr.value.trim();
    const percent = text.endsWith("%");
    const n = parseNum(percent ? text.slice(0, -1) : text);
    if (n === undefined || (percent && text.slice(0, -1) !== text.slice(0, -1).trim())) {
      report("K127", attr.node, `Invalid SVG ${name} "${attr.value}".`);
      return fallback;
    }
    return percent ? n * whole / 100 : n;
  }

  /** The element children of a tag of `<defs>`; everything else is an error. */
  function elementsOf(children: readonly ast.JsxChild[], parent: string): (ast.JsxElement | ast.JsxSelfClosingElement)[] {
    return children.flatMap(child => {
      if (ast.isJsxText(child)) {
        if (child.text.trim()) report("K127", child, `Text inside <${parent}> is not supported.`);
        return [];
      }
      if (ast.isJsxExpression(child)) {
        if (child.expression) report("K127", child, `Dynamic expressions inside <${parent}> are not supported.`);
        return [];
      }
      return ast.isJsxFragment(child) ? elementsOf(child.children, parent) : [child];
    });
  }
  const childrenOfTag = (element: ast.JsxElement | ast.JsxSelfClosingElement, tagName: string) =>
    ast.isJsxElement(element) ? elementsOf(element.children, tagName) : [];
  const openingOf = (element: ast.JsxElement | ast.JsxSelfClosingElement) =>
    ast.isJsxElement(element) ? element.openingElement : element;

  function readStop(element: ast.JsxElement | ast.JsxSelfClosingElement, floor: number): UiSvgStop {
    if (childrenOfTag(element, "stop").length) report("K127", element, "<stop> cannot have children.");
    const { attrs, classes } = literalAttrs(openingOf(element), "stop", STOP_ATTRS);
    let color: UiSvgColor = "#000000";
    const paint = attrs.get("stop-color");
    if (paint) {
      const parsed = parseColorValue(paint.value);
      if (!parsed || parsed === "none") {
        report("K127", paint.node, `Invalid SVG stop-color "${paint.value}".${paint.value.startsWith("var(") ? " An SVG attribute takes no token. Hint: give <stop> a class and set stop-color in CSS." : ""}`);
      } else color = parsed;
    }
    return {
      offset: Math.max(floor, Math.min(1, Math.max(0, length(attrs.get("offset"), "offset", 0, 1)))),
      color,
      opacity: Math.max(0, Math.min(1, length(attrs.get("stop-opacity"), "stop-opacity", 1, 1))),
      ...(classes?.length ? { classes } : {}),
      span: host.span(element),
    };
  }

  function readGradient(element: ast.JsxElement | ast.JsxSelfClosingElement) {
    const open = openingOf(element);
    const { attrs } = literalAttrs(open, "linearGradient", GRADIENT_ATTRS);
    const units = attrs.get("gradientUnits");
    if (units && units.value !== "objectBoundingBox" && units.value !== "userSpaceOnUse") {
      report("K127", units.node, `Invalid SVG gradientUnits "${units.value}".`);
    }
    const spread = attrs.get("spreadMethod");
    if (spread && spread.value !== "pad") report("K127", spread.node, `Unsupported SVG spreadMethod "${spread.value}"; only pad is supported.`);
    const userSpace = units?.value === "userSpaceOnUse";
    const [width, height] = userSpace ? [viewBox[2], viewBox[3]] : [1, 1];
    const stops: UiSvgStop[] = [];
    for (const child of childrenOfTag(element, "linearGradient")) {
      const name = openingOf(child).tagName.getText(source);
      if (name !== "stop") report("K127", openingOf(child).tagName, `<linearGradient> holds <stop> only, not <${name}>.`);
      else stops.push(readStop(child, stops.at(-1)?.offset ?? 0));
    }
    const id = attrs.get("id");
    const gradient: UiSvgGradient = {
      id: id?.value ?? "",
      units: userSpace ? "userSpaceOnUse" : "objectBoundingBox",
      x1: length(attrs.get("x1"), "x1", 0, width),
      y1: length(attrs.get("y1"), "y1", 0, height),
      x2: length(attrs.get("x2"), "x2", width, width),
      y2: length(attrs.get("y2"), "y2", 0, height),
      stops,
    };
    if (!id) return;
    if (!/^[A-Za-z_][\w.:-]*$/.test(id.value)) report("K127", id.node, `Invalid SVG id "${id.value}".`);
    else if (gradients.has(id.value)) report("K127", id.node, `Duplicate id "${id.value}" in one <svg>.`);
    else {
      gradients.set(id.value, gradient);
      ids.push({ ...spanOf(id.node), id: id.value, url: false });
    }
  }

  function readDefs(element: ast.JsxElement | ast.JsxSelfClosingElement) {
    literalAttrs(openingOf(element), "defs", new Set());
    for (const child of childrenOfTag(element, "defs")) {
      const name = openingOf(child).tagName.getText(source);
      if (name === "linearGradient") readGradient(child);
      else report("K127", openingOf(child).tagName, `<defs> holds <linearGradient> only, not <${name}>.`);
    }
  }

  noteReference(rootAttrs);
  const rootPaint = applyPresentation(rootAttrs, DEFAULT_PAINT, report);
  const rootOpacity = rootPaint.opacity;
  const rootBasePaint: UiSvgPaint = { ...rootPaint, opacity: 1 };

  function paintCount(list: UiSvgShape[]): number {
    let count = 0;
    for (const s of list) {
      if (s.kind === "group") count += paintCount(s.children);
      else {
        const hasFill = s.paint.fill !== "none" && s.kind !== "line";
        const hasStroke = s.paint.stroke !== "none" && s.paint.strokeWidth > 0;
        count += (hasFill ? 1 : 0) + (hasStroke ? 1 : 0);
      }
    }
    return count;
  }

  function applySingleOpacity(list: UiSvgShape[], alpha: number): UiSvgShape[] {
    return list.map(s => s.kind === "group"
      ? { ...s, opacity: s.opacity * alpha }
      : { ...s, paint: { ...s.paint, opacity: s.paint.opacity * alpha } });
  }

  function walkChildren(children: readonly ast.JsxChild[], inherited: UiSvgPaint, into: UiSvgShape[]) {
    for (const child of children) {
      if (ast.isJsxText(child)) {
        if (child.text.trim()) report("K127", child, "Text inside <svg> is not supported.");
        continue;
      }
      if (ast.isJsxExpression(child)) {
        if (child.expression) {
          report("K127", child, "Dynamic expressions inside <svg> are not supported; switch between two <svg> icons with <Show>.");
        }
        continue;
      }
      if (ast.isJsxFragment(child)) {
        walkChildren(child.children, inherited, into);
        continue;
      }
      const open = ast.isJsxElement(child) ? child.openingElement : child;
      const tagName = open.tagName.getText(source);
      if (tagName === "defs") {
        readDefs(child);
        continue;
      }
      if (!(tagName in SHAPE_ATTRS)) {
        report("K127", open.tagName, `Unsupported SVG element <${tagName}>.`);
        continue;
      }
      const allowed = SHAPE_ATTRS[tagName];
      const attrs = new Map<string, { value: string; node: ast.Node }>();
      for (const attr of open.attributes.properties) {
        if (!ast.isJsxAttribute(attr)) {
          report("K127", attr, "Spread attributes are not supported inside <svg>.");
          continue;
        }
        const name = attr.name.getText(source);
        if (name === "transform") {
          report("K127", attr.name, "SVG transform is not supported; bake transforms into coordinates.");
          continue;
        }
        if (!allowed.has(name) && !PRESENTATION_ATTRS.has(name)) {
          report("K127", attr.name, `Unsupported attribute ${name} on <${tagName}>.`);
          continue;
        }
        const val = staticStringAttr(attr, report);
        if (val !== undefined) attrs.set(name, { value: val, node: attr });
      }
      noteReference(attrs);
      const paint = applyPresentation(attrs, { ...inherited, opacity: 1 }, report);
      const numAttr = (k: string, def = 0): number => {
        const entry = attrs.get(k);
        if (!entry) return def;
        const n = parseNum(entry.value);
        if (n === undefined) {
          report("K127", entry.node, `Invalid number "${entry.value}" for ${k} on <${tagName}>.`);
          return def;
        }
        return n;
      };
      if (tagName === "g") {
        const groupChildren: UiSvgShape[] = [];
        if (ast.isJsxElement(child)) walkChildren(child.children, { ...paint, opacity: 1 }, groupChildren);
        if (!groupChildren.length) continue;
        if (paint.opacity < 1 && paintCount(groupChildren) > 1) {
          into.push({ kind: "group", opacity: paint.opacity, children: groupChildren });
        } else if (paint.opacity < 1) {
          into.push(...applySingleOpacity(groupChildren, paint.opacity));
        } else {
          into.push(...groupChildren);
        }
        continue;
      }
      if (ast.isJsxElement(child) && child.children.some(c => !ast.isJsxText(c) || c.text.trim())) {
        report("K127", child, `<${tagName}> cannot have children.`);
      }
      switch (tagName) {
        case "path": {
          const d = attrs.get("d");
          if (!d) report("K127", open.tagName, "<path> requires a d attribute.");
          else if (!validateSvgPathData(d.value)) report("K127", d.node, `Invalid SVG path data "${d.value}".`);
          else into.push({ kind: "path", d: d.value, paint });
          break;
        }
        case "circle": {
          const r = numAttr("r", -1);
          if (r < 0) report("K127", open.tagName, "<circle> requires a non-negative r attribute.");
          else if (r > 0) into.push({ kind: "circle", cx: numAttr("cx"), cy: numAttr("cy"), r, paint });
          break;
        }
        case "ellipse": {
          const rx = numAttr("rx", -1), ry = numAttr("ry", -1);
          if (rx < 0 || ry < 0) report("K127", open.tagName, "<ellipse> requires non-negative rx and ry attributes.");
          else if (rx > 0 && ry > 0) into.push({ kind: "ellipse", cx: numAttr("cx"), cy: numAttr("cy"), rx, ry, paint });
          break;
        }
        case "rect": {
          const width = numAttr("width", -1), height = numAttr("height", -1);
          if (width < 0 || height < 0) {
            report("K127", open.tagName, "<rect> requires non-negative width and height attributes.");
          } else if (width > 0 && height > 0) {
            const hasRx = attrs.has("rx"), hasRy = attrs.has("ry");
            let rx = hasRx ? Math.max(0, numAttr("rx")) : 0;
            let ry = hasRy ? Math.max(0, numAttr("ry")) : 0;
            if (hasRx && !hasRy) ry = rx;
            else if (!hasRx && hasRy) rx = ry;
            rx = Math.min(rx, width / 2);
            ry = Math.min(ry, height / 2);
            into.push({ kind: "rect", x: numAttr("x"), y: numAttr("y"), width, height, rx, ry, paint });
          }
          break;
        }
        case "line":
          into.push({ kind: "line", x1: numAttr("x1"), y1: numAttr("y1"), x2: numAttr("x2"), y2: numAttr("y2"), paint });
          break;
        case "polyline":
        case "polygon": {
          const pts = attrs.get("points");
          const parsed = pts ? parsePoints(pts.value) : undefined;
          if (!parsed) report("K127", pts?.node ?? open.tagName, `<${tagName}> requires a valid points attribute.`);
          else into.push({ kind: tagName, points: parsed, paint });
          break;
        }
      }
    }
  }

  const rawShapes: UiSvgShape[] = [];
  if (ast.isJsxElement(node)) walkChildren(node.children, rootBasePaint, rawShapes);
  const shapes = rootOpacity < 1 && paintCount(rawShapes) > 1
    ? [{ kind: "group" as const, opacity: rootOpacity, children: rawShapes }]
    : rootOpacity < 1 ? applySingleOpacity(rawShapes, rootOpacity) : rawShapes;
  for (const { id, node: at } of references) {
    if (!gradients.has(id)) report("K127", at, `No <linearGradient id="${id}"> in this <svg>.`);
  }
  return {
    viewBox,
    shapes,
    // Without a reference an id changes nothing, and the source stays as it is.
    ...(gradients.size ? { gradients: [...gradients.values()] } : {}),
    ...(references.length ? { ids } : {}),
  };
}
