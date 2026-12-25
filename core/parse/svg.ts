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

export interface UiSvgSpec {
  viewBox: [number, number, number, number];
  shapes: UiSvgShape[];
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

type ReportFn = (code: "K127", node: ast.Node, message: string) => void;

function staticStringAttr(attr: ast.JsxAttribute, report: ReportFn): string | undefined {
  const init = attr.initializer;
  if (!init) return "true";
  if (ast.isStringLiteral(init)) return init.text;
  if (ast.isJsxExpression(init) && init.expression) {
    const expr = init.expression;
    if (ast.isStringLiteral(expr) || ast.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
    if (ast.isNumericLiteral(expr)) return expr.text;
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
  return { viewBox, shapes };
}
