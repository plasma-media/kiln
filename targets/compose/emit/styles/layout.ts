import { inDraw, readsTheme, themeRef, THEME_SET } from "./theme-colors.ts";
import {
  isAllZeroDouble,
  isAllZeroEdges,
  ktAxialGradientStrip,
  ktBackgroundLayersExpr,
  ktComposeShape,
  ktCorners,
  ktDouble,
  ktDoubleEdges,
  ktDp,
  ktFloat,
  ktLength,
  ktLinearGradient,
  ktShadowShape,
  ktStockBackgroundBrush,
  ktStockDropShadowChain,
  ktStockInnerShadowChain,
  ktLenDouble,
  type ParsedLength,
  type ParsedTransformOp,
  type ResolvedElementStyle,
} from "./styles.ts";

export type ContainerKind = "box" | "row" | "column" | "flex";

export type SymbolicAxis =
  | { kind: "fixed"; dp: number }
  | { kind: "unbounded" }
  | { kind: "boundedUnknown" };

export interface ParentLayoutContext {
  kind: "root" | ContainerKind;
  isRow: boolean;
  wraps: boolean;
  alignItems: string;
  justifyContent: string;
  /** Kotlin Double? expression for parent's content-box width in dp (or null if indefinite/unknown). */
  basisWExpr: string | null;
  /**
   * `basisWExpr` is the width the box ends up with: measured, or declared along a chain from a
   * measurement in which nothing can make another width of it (KILN-76).
   */
  exactW?: boolean;
  /** Kotlin Double? expression for parent's content-box height in dp (or null if indefinite/unknown). */
  basisHExpr: string | null;
  /** Compile-time constant content-box width in dp, if statically known. */
  staticW: number | null;
  /** Compile-time constant content-box height in dp, if statically known. */
  staticH: number | null;
  /**
   * Compose gives no upper bound along this axis (scroll, lazy list, content-sized ancestor).
   * Says nothing about CSS: an axis is indefinite there when its `basis*Expr` is null.
   */
  openW: boolean;
  openH: boolean;
  /** True when container cross axis is definite (fixed px or definite BWC). */
  definiteCross: boolean;
  /** Parent border widths (for absolute child padding-box offset). */
  parentBorder: [number, number, number, number];
  /** Parent padding (for static absolute positioning). */
  parentPad: [number, number, number, number];
  /** True for the single growing child with max-main in a Rule A Row/Column. */
  singleFlexMax: boolean;
  /** The first item of a container which reports its CSS baseline: its baseline is that one. */
  baselineSource?: boolean;
  /** The children statically fit the main size, so none of them shrinks. */
  mainFits?: boolean;
  /**
   * KILN-77: the variable in which the parent, a `KilnFlex`, measures its own main size; unset where
   * that size is declared, or where the constraints of the `KilnFlex` may not be the measured ones.
   */
  selfMeasured?: string;
  /** The root of a list item: the direction of its list. */
  listItem?: "h" | "v";
  /** A child of a `Scroll`: the direction of the scrolling. */
  scrollsAlong?: "h" | "v";
}

export interface FlowChildSummary {
  id: string;
  isText: boolean;
  isEmptyLeaf: boolean;
  isDynamicCount: boolean;
  /** All reachable style variants (base, @media, conditional classes). */
  variants: ResolvedElementStyle[];
}

export interface ContainerDecision {
  kind: ContainerKind;
  reason: string;
  /** Index of the single growing child with max-main when Rule A uses weight(N, fill=false). */
  singleFlexMaxIndex: number | null;
}

export function isLengthZero(len: ParsedLength | null): boolean {
  return len !== null && !len.dyn && len.dp === 0 && (len.percent === null || len.percent === 0);
}

export function resolveStaticLength(len: ParsedLength | null, parentStatic: number | null): number | null {
  if (!len || len.dyn) return null;
  if (len.percent === null) return len.dp;
  if (parentStatic === null) return null;
  return (parentStatic * len.percent) / 100 + len.dp;
}

export function resolveStaticOuterSize(
  s: ResolvedElementStyle,
  len: ParsedLength | null,
  parentStaticAxis: number | null,
  parentStaticW: number | null,
  horiz: boolean,
): number | null {
  const raw = resolveStaticLength(len, parentStaticAxis);
  if (raw === null) return null;
  const p0 = resolveStaticLength(horiz ? s.padding[3] : s.padding[0], parentStaticW);
  const p1 = resolveStaticLength(horiz ? s.padding[1] : s.padding[2], parentStaticW);
  if (p0 === null || p1 === null) return null;
  const b0 = horiz ? s.borderWidths[3] : s.borderWidths[0];
  const b1 = horiz ? s.borderWidths[1] : s.borderWidths[2];
  const edge = Math.max(0, p0) + Math.max(0, p1) + b0 + b1;
  return s.boxSizing === "content-box" ? Math.max(0, raw) + edge : Math.max(raw, edge);
}

export function resolveStaticEdgeSum(s: ResolvedElementStyle, parentStaticW: number | null, horiz: boolean): number | null {
  const p0 = resolveStaticLength(horiz ? s.padding[3] : s.padding[0], parentStaticW);
  const p1 = resolveStaticLength(horiz ? s.padding[1] : s.padding[2], parentStaticW);
  if (p0 === null || p1 === null) return null;
  const b0 = horiz ? s.borderWidths[3] : s.borderWidths[0];
  const b1 = horiz ? s.borderWidths[1] : s.borderWidths[2];
  return Math.max(0, p0) + Math.max(0, p1) + b0 + b1;
}

/**
 * Outer size (with padding and border) plus margins of a child along the container's main axis,
 * if it is known at compile time in this variant.
 */
export function staticChildOuter(
  cv: ResolvedElementStyle,
  containerMain: number | null,
  containerW: number | null,
  isRow: boolean,
): number | null {
  const resolved = resolveStaticLength(cv.basis ?? (isRow ? cv.width : cv.height), containerMain);
  const m0 = resolveStaticLength(isRow ? cv.margin[3] : cv.margin[0], containerW);
  const m1 = resolveStaticLength(isRow ? cv.margin[1] : cv.margin[2], containerW);
  if (resolved === null || m0 === null || m1 === null) return null;
  const edge = resolveStaticEdgeSum(cv, containerW, isRow);
  if (edge === null && cv.boxSizing === "content-box") return null;
  const outer = cv.boxSizing === "content-box" ? Math.max(0, resolved) + edge! : Math.max(resolved, edge ?? resolved);
  return outer + m0 + m1;
}

/**
 * Size of the flow content of a container along its main axis: children, margins and gaps, without
 * the container's own padding and border. Null when anything in it is only known at run time.
 */
export function staticContentMain(
  containerVariants: ResolvedElementStyle[],
  flowChildren: FlowChildSummary[],
  containerMain: number | null,
  containerW: number | null,
): number | null {
  if (flowChildren.some(child => child.isDynamicCount)) return null;
  let total = 0;
  for (const s of containerVariants) {
    const isRow = s.direction === "row";
    let sum = (isRow ? s.columnGap : s.rowGap) * Math.max(0, flowChildren.length - 1);
    for (const child of flowChildren) {
      let worst = 0;
      for (const cv of child.variants) {
        const outer = cv.grow > 0 ? null : staticChildOuter(cv, containerMain, containerW, isRow);
        if (outer === null) return null;
        worst = Math.max(worst, outer);
      }
      sum += worst;
    }
    total = Math.max(total, sum);
  }
  return total;
}

/**
 * Classifies a container's main axis symbolically at compile time:
 * - `fixed`: known constant pixel content-box main size across all variants
 * - `unbounded`: CSS `auto` main size AND provably unbounded (cannot shrink children!)
 * - `boundedUnknown`: size unknown at compile time or bounded by parent/viewport (children CAN shrink!)
 */
export function classifySymbolicMainAxis(
  variants: ResolvedElementStyle[],
  parentCtx: ParentLayoutContext,
  isRoot: boolean,
): SymbolicAxis {
  const isRow = variants[0].direction === "row";
  const resolvedSet: number[] = [];

  for (const s of variants) {
    const ownLen = isRow ? s.width : s.height;
    const ownMax = isRow ? s.maxWidth : s.maxHeight;
    const ownMin = isRow ? s.minWidth : s.minHeight;
    const ownOuter = resolveStaticOuterSize(
      s,
      ownLen,
      isRow ? parentCtx.staticW : parentCtx.staticH,
      parentCtx.staticW,
      isRow,
    );
    const otherOuter = resolveStaticOuterSize(
      s,
      isRow ? s.height : s.width,
      isRow ? parentCtx.staticH : parentCtx.staticW,
      parentCtx.staticW,
      !isRow,
    );
    const edge = resolveStaticEdgeSum(s, parentCtx.staticW, isRow);

    let definiteOuter = ownOuter;
    if (definiteOuter === null && s.aspectRatio !== null && otherOuter !== null && edge !== null) {
      const otherEdge = resolveStaticEdgeSum(s, parentCtx.staticW, !isRow);
      if (otherEdge !== null) {
        const innerOther = s.boxSizing === "border-box" ? otherOuter : Math.max(0, otherOuter - otherEdge);
        const derived = isRow ? innerOther * s.aspectRatio : innerOther / s.aspectRatio;
        definiteOuter = s.boxSizing === "border-box" ? Math.max(derived, edge) : Math.max(0, derived) + edge;
      }
    }

    // Stretched from parent flex container with statically known cross dimension (never for position:absolute or Box!)
    const effectiveAlign = s.alignSelf === "auto" ? parentCtx.alignItems : s.alignSelf;
    const isParentFlex = parentCtx.kind === "row" || parentCtx.kind === "column" || parentCtx.kind === "flex";
    if (definiteOuter === null && isParentFlex && s.position !== "absolute") {
      if (isRow && !parentCtx.isRow && effectiveAlign === "stretch" && parentCtx.staticW !== null) {
        const mL = resolveStaticLength(s.margin[3], parentCtx.staticW) ?? 0;
        const mR = resolveStaticLength(s.margin[1], parentCtx.staticW) ?? 0;
        definiteOuter = Math.max(0, parentCtx.staticW - mL - mR);
      } else if (!isRow && parentCtx.isRow && effectiveAlign === "stretch" && parentCtx.staticH !== null) {
        const mT = resolveStaticLength(s.margin[0], parentCtx.staticW) ?? 0;
        const mB = resolveStaticLength(s.margin[2], parentCtx.staticW) ?? 0;
        definiteOuter = Math.max(0, parentCtx.staticH - mT - mB);
      }
    }

    // Root block/flex container with auto width fills viewport width if staticW is known
    if (definiteOuter === null && isRoot && isRow && s.width === null && s.display !== "inline-flex" && s.display !== "inline-block") {
      if (parentCtx.staticW !== null) definiteOuter = parentCtx.staticW;
    }

    if (definiteOuter !== null && edge !== null) {
      const minO = resolveStaticOuterSize(s, ownMin, isRow ? parentCtx.staticW : parentCtx.staticH, parentCtx.staticW, isRow);
      const maxO = resolveStaticOuterSize(s, ownMax, isRow ? parentCtx.staticW : parentCtx.staticH, parentCtx.staticW, isRow);
      let clamped = definiteOuter;
      if (minO !== null) clamped = Math.max(clamped, minO);
      if (maxO !== null) clamped = Math.min(clamped, maxO);
      resolvedSet.push(Math.max(0, clamped - edge));
      continue;
    }

    // Check if provably unbounded in CSS (main size == auto, no max-main, not stretched/dual-inset)
    const dualInset = isRow
      ? (s.position === "absolute" && s.inset[3] !== null && s.inset[1] !== null)
      : (s.position === "absolute" && s.inset[0] !== null && s.inset[2] !== null);
    if (ownLen === null && ownMax === null && !dualInset) {
      if (!isRow) {
        // Column with height: auto -> unbounded unless flex-stretched to a definite height by parent Row
        const stretchedH = isParentFlex && s.position !== "absolute" && parentCtx.isRow && effectiveAlign === "stretch" && parentCtx.basisHExpr !== null;
        if (!stretchedH) continue; // unbounded for this variant
      } else {
        // Row with width: auto -> unbounded ONLY when inside unbounded horizontal context (LazyRow/Scroll)
        // OR when display: inline-flex (sizes to content, never stretches to parent)
        if (parentCtx.openW || s.display === "inline-flex") continue;
      }
    }

    return { kind: "boundedUnknown" };
  }

  if (resolvedSet.length === variants.length && resolvedSet.length > 0) {
    // Every variant has a statically known fixed px size (e.g. .railItem 40px -> 34px with 3px focus border).
    // Taking the minimum available content-box size across variants is 100% sound for overflow checking!
    return { kind: "fixed", dp: Math.min(...resolvedSet) };
  }
  if (resolvedSet.length === 0) {
    return { kind: "unbounded" };
  }
  return { kind: "boundedUnknown" };
}

/**
 * Picks `Row`/`Column`/`Box` where the result is provably equal to CSS, else `KilnFlex`.
 * Never assumes unknown runtime dimensions; checks every reachable variant combination.
 */
export function pickStockContainer(
  containerVariants: ResolvedElementStyle[],
  parentCtx: ParentLayoutContext,
  flowChildren: FlowChildSummary[],
  isRoot: boolean,
  hasDefiniteCross: boolean,
): ContainerDecision {
  if (flowChildren.length === 0) {
    return { kind: "box", reason: "empty/abs-only", singleFlexMaxIndex: null };
  }

  // Direction must be consistent across all variants to pick Row/Column
  const dirs = new Set(containerVariants.map(v => v.direction));
  if (dirs.size > 1) {
    return { kind: "flex", reason: "dynamic-direction", singleFlexMaxIndex: null };
  }
  const isRow = containerVariants[0].direction === "row";
  const ruleAKind: ContainerKind = isRow ? "row" : "column";

  // Each child has as many variants as the worlds it was seen in, and so has the container: what is asked of
  // the children is asked once for each value of the container which it depends on (KILN-55).
  const someChild = (test: (cv: ResolvedElementStyle) => boolean) => flowChildren.some(ch => ch.variants.some(test));
  const overflows = new Map<number, boolean>();
  const stretches = new Map<string, boolean>();
  let mainAuto: boolean | undefined;
  let selfBaseline: boolean | undefined;

  // Check conditions 1–5 across ALL container & child variants
  for (const s of containerVariants) {
    const mainGap = isRow ? s.columnGap : s.rowGap;

    // 1. flex-wrap: wrap -> KilnFlex
    if (s.wrap) return { kind: "flex", reason: "wrap", singleFlexMaxIndex: null };

    // 1b. A child taller (wider) than the line it is aligned in: stock containers clamp it, CSS lets it out.
    const cross = isRow ? s.height : s.width;
    if (cross && cross.percent === null && !cross.dyn) {
      let out = overflows.get(cross.dp);
      if (out === undefined) {
        overflows.set(cross.dp, out = someChild(cv => {
          const size = isRow ? cv.height : cv.width;
          const min = isRow ? cv.minHeight : cv.minWidth;
          return [size, min].some(length => length !== null && length.percent === null && length.dp > cross.dp);
        }));
      }
      if (out) return { kind: "flex", reason: "cross-overflow", singleFlexMaxIndex: null };
    }

    // 2. gap > 0 + space-between/around/evenly -> KilnFlex
    if (mainGap > 0 && (s.justifyContent === "space-between" || s.justifyContent === "space-around" || s.justifyContent === "space-evenly")) {
      return { kind: "flex", reason: "gap+space-justify", singleFlexMaxIndex: null };
    }

    // 3. auto main margins + gap > 0 -> KilnFlex
    if (mainGap > 0 && (mainAuto ??= someChild(cv =>
      isRow ? (cv.margin[3] === null || cv.margin[1] === null) : (cv.margin[0] === null || cv.margin[2] === null)))) {
      return { kind: "flex", reason: "auto-margin+gap", singleFlexMaxIndex: null };
    }

    // 4. Cross-axis stretch on auto-cross child when container cross size is indefinite -> KilnFlex
    if (!hasDefiniteCross) {
      let hasIndefStretch = stretches.get(s.alignItems);
      if (hasIndefStretch === undefined) {
        stretches.set(s.alignItems, hasIndefStretch = someChild(cv => {
          const align = cv.alignSelf === "auto" ? s.alignItems : cv.alignSelf;
          const crossAuto = isRow ? cv.height === null : cv.width === null;
          return align === "stretch" && crossAuto && cv.aspectRatio === null;
        }));
      }
      if (hasIndefStretch) {
        return { kind: "flex", reason: "indefinite-cross-stretch", singleFlexMaxIndex: null };
      }
    }

    // 5. Baseline with non-text child -> KilnFlex
    const hasBaseline = s.alignItems === "baseline" || (selfBaseline ??= someChild(cv => cv.alignSelf === "baseline"));
    if (hasBaseline && flowChildren.some(ch => !ch.isText)) {
      return { kind: "flex", reason: "non-text-baseline", singleFlexMaxIndex: null };
    }
  }

  // Classify container main axis symbolically
  const mainAxis = classifySymbolicMainAxis(containerVariants, parentCtx, isRoot);

  // Condition 6a: Provably unbounded CSS indefinite main axis (e.g. auto-height Column)
  if (mainAxis.kind === "unbounded") {
    const anyGrow = flowChildren.some(ch => ch.variants.some(cv => cv.grow > 0));
    if (!anyGrow) {
      return { kind: ruleAKind, reason: "A:unbounded-indefinite-no-grow", singleFlexMaxIndex: null };
    }
    return { kind: "flex", reason: "indefinite-main+grow", singleFlexMaxIndex: null };
  }

  // Dynamic child count (<For> / slot) inside bounded or fixed container -> KilnFlex
  if (flowChildren.some(ch => ch.isDynamicCount)) {
    return { kind: "flex", reason: "dynamic-count-in-bounded", singleFlexMaxIndex: null };
  }

  // Analyze growing vs non-growing children (must be consistent across variants)
  const growingIndices: number[] = [];
  const nonGrowingIndices: number[] = [];
  for (let i = 0; i < flowChildren.length; i++) {
    const ch = flowChildren[i];
    const grows = ch.variants.map(v => v.grow > 0);
    if (grows.every(Boolean)) growingIndices.push(i);
    else if (grows.every(g => !g)) nonGrowingIndices.push(i);
    else return { kind: "flex", reason: "dynamic-grow-variant", singleFlexMaxIndex: null };
  }

  // 7a: sum(grow) >= 1.0 when any child grows
  if (growingIndices.length > 0) {
    const minTotalGrow = growingIndices.reduce((acc, idx) =>
      acc + Math.min(...flowChildren[idx].variants.map(v => v.grow)), 0);
    if (minTotalGrow < 1 - 1e-6) {
      return { kind: "flex", reason: "grow-sum<1", singleFlexMaxIndex: null };
    }
  }

  // 7b: every growing child must have basis == 0 (0px or 0%) in every variant
  for (const idx of growingIndices) {
    for (const v of flowChildren[idx].variants) {
      if (!isLengthZero(v.basis)) {
        return { kind: "flex", reason: "grow+nonzero-basis", singleFlexMaxIndex: null };
      }
    }
  }

  // 7c: min/max on growing children -> allow ONLY single growing child with max-only (no min > 0)
  let singleFlexMaxIndex: number | null = null;
  const growingWithMinMax: number[] = [];
  for (const idx of growingIndices) {
    const hasMinMax = flowChildren[idx].variants.some(v => {
      const mn = isRow ? v.minWidth : v.minHeight;
      const mx = isRow ? v.maxWidth : v.maxHeight;
      return (mn !== null && (mn.dp > 0 || (mn.percent !== null && mn.percent > 0))) || mx !== null;
    });
    if (hasMinMax) growingWithMinMax.push(idx);
  }
  if (growingWithMinMax.length > 0) {
    const ok = growingIndices.length === 1 && growingWithMinMax.length === 1 &&
      flowChildren[growingIndices[0]].variants.every(v => {
        const mn = isRow ? v.minWidth : v.minHeight;
        const mx = isRow ? v.maxWidth : v.maxHeight;
        return (mn === null || isLengthZero(mn)) && mx !== null;
      });
    if (!ok) {
      return { kind: "flex", reason: "multi-grow+min/max", singleFlexMaxIndex: null };
    }
    singleFlexMaxIndex = growingIndices[0];
  }

  // Condition 6b: Fixed compile-time px main size
  if (mainAxis.kind === "fixed") {
    const maxGap = Math.max(...containerVariants.map(v => isRow ? v.columnGap : v.rowGap));
    let worstMainSum = maxGap * Math.max(0, flowChildren.length - 1);
    let allFixedKnown = true;

    for (const idx of nonGrowingIndices) {
      let worstChild = 0;
      for (const cv of flowChildren[idx].variants) {
        const outer = staticChildOuter(cv, mainAxis.dp, isRow ? mainAxis.dp : parentCtx.staticW, isRow);
        if (outer !== null) {
          worstChild = Math.max(worstChild, outer);
        } else {
          allFixedKnown = false;
          if (cv.shrink > 0) {
            return { kind: "flex", reason: "unknown-size+shrink>0", singleFlexMaxIndex: null };
          }
        }
      }
      if (!allFixedKnown) break;
      worstMainSum += worstChild;
    }

    if (allFixedKnown && worstMainSum > mainAxis.dp + 1e-6) {
      const anyShrink = nonGrowingIndices.some(idx => flowChildren[idx].variants.some(v => v.shrink > 0));
      const anyCenterEnd = containerVariants.some(v => v.justifyContent === "center" || v.justifyContent === "end" || v.justifyContent === "flex-end");
      const why = anyShrink ? "overflow+shrink" : anyCenterEnd ? "overflow+center/end" : "overflow+no-clamp";
      return { kind: "flex", reason: why, singleFlexMaxIndex: null };
    }
    if (!allFixedKnown) {
      const anyCenterEnd = containerVariants.some(v => v.justifyContent === "center" || v.justifyContent === "end" || v.justifyContent === "flex-end");
      const anyOverflowClip = containerVariants.some(v => v.overflowHidden);
      if (anyCenterEnd || anyOverflowClip) {
        return { kind: "flex", reason: "unknown-overflow", singleFlexMaxIndex: null };
      }
    }

    const reason = singleFlexMaxIndex !== null
      ? "A:single-flex-max(weight,fill=false)"
      : growingIndices.length > 0
        ? "A:fixed+flex-zero-basis"
        : allFixedKnown
          ? "A:all-fixed-no-overflow"
          : "A:flex-none-no-shrink";
    return { kind: ruleAKind, reason, singleFlexMaxIndex };
  }

  // Condition 6c: BoundedUnknown (auto-width Row in bounded parent, or %-width container with unknown parent px)
  // Provably equivalent to Row/Column ONLY when:
  //   - All children are flex:N (basis:0) (empty nonGrowingIndices -> sum(N)=0 <= W for all W >= 0!), OR
  //   - Growing children present AND every non-growing child has shrink == 0 AND justify not center/end
  //     AND container is not relying on unclipped overflow of fixed children.
  // Weight consumes the upper bound even when it is only a cap on an auto size.
  if (growingIndices.length > 0 && containerVariants.some(s => {
    if (isRow) return s.width === null && s.display === "inline-flex";
    const align = s.alignSelf === "auto" ? parentCtx.alignItems : s.alignSelf;
    const stretched = parentCtx.kind !== "root" && parentCtx.kind !== "box" &&
      parentCtx.isRow && align === "stretch" && parentCtx.basisHExpr !== null;
    const dualInset = s.position === "absolute" && s.inset[0] !== null && s.inset[2] !== null;
    return s.height === null && !stretched && !dualInset;
  })) {
    return { kind: "flex", reason: "bounded-content+grow", singleFlexMaxIndex: null };
  }
  if (nonGrowingIndices.length === 0 && growingIndices.length > 0) {
    return {
      kind: ruleAKind,
      reason: singleFlexMaxIndex !== null ? "A:single-flex-max(weight,fill=false)" : "A:all-flex-zero-basis",
      singleFlexMaxIndex,
    };
  }
  if (growingIndices.length > 0) {
    const allNonGrowNoShrink = nonGrowingIndices.every(idx =>
      flowChildren[idx].variants.every(v => v.shrink === 0),
    );
    const noCenterEnd = containerVariants.every(v =>
      v.justifyContent !== "center" && v.justifyContent !== "end" && v.justifyContent !== "flex-end",
    );
    if (allNonGrowNoShrink && noCenterEnd) {
      return {
        kind: ruleAKind,
        reason: singleFlexMaxIndex !== null ? "A:single-flex-max(weight,fill=false)" : "A:bounded-flex-zero-basis+shrink0",
        singleFlexMaxIndex,
      };
    }
  }

  return { kind: "flex", reason: "bounded-unknown-may-shrink", singleFlexMaxIndex: null };
}

// =========================================================================
// Compose Expression Emitters
// =========================================================================

export function ktRowArrangement(justify: string, gap: number | string): string {
  const gapDp = typeof gap === "number" ? gap : 1;
  const spacing = typeof gap === "number" ? ktDp(gap) : `(${gap}).dp`;
  if (gapDp > 0) {
    switch (justify) {
      case "end":
      case "flex-end": return `Arrangement.spacedBy(${spacing}, Alignment.End)`;
      case "center": return `Arrangement.spacedBy(${spacing}, Alignment.CenterHorizontally)`;
      default: return `Arrangement.spacedBy(${spacing}, Alignment.Start)`;
    }
  }
  switch (justify) {
    case "end":
    case "flex-end": return "Arrangement.End";
    case "center": return "Arrangement.Center";
    case "space-between": return "Arrangement.SpaceBetween";
    case "space-around": return "Arrangement.SpaceAround";
    case "space-evenly": return "Arrangement.SpaceEvenly";
    default: return "Arrangement.Start";
  }
}

export function ktColumnArrangement(justify: string, gap: number | string): string {
  const gapDp = typeof gap === "number" ? gap : 1;
  const spacing = typeof gap === "number" ? ktDp(gap) : `(${gap}).dp`;
  if (gapDp > 0) {
    switch (justify) {
      case "end":
      case "flex-end": return `Arrangement.spacedBy(${spacing}, Alignment.Bottom)`;
      case "center": return `Arrangement.spacedBy(${spacing}, Alignment.CenterVertically)`;
      default: return `Arrangement.spacedBy(${spacing}, Alignment.Top)`;
    }
  }
  switch (justify) {
    case "end":
    case "flex-end": return "Arrangement.Bottom";
    case "center": return "Arrangement.Center";
    case "space-between": return "Arrangement.SpaceBetween";
    case "space-around": return "Arrangement.SpaceAround";
    case "space-evenly": return "Arrangement.SpaceEvenly";
    default: return "Arrangement.Top";
  }
}

export function ktKilnFlexStyleExpr(s: ResolvedElementStyle, reportsBaseline = false): string {
  const args: string[] = [];
  if (s.direction !== "row") args.push("column = true");
  if (s.wrap) args.push("wrap = true");
  if (s.justifyContent !== "start" && s.justifyContent !== "flex-start") args.push(`justify = ${ktAlignEnum(s.justifyContent)}`);
  if (s.alignItems !== "stretch") args.push(`alignItems = ${ktAlignEnum(s.alignItems)}`);
  if (s.wrap && s.alignContent !== "stretch") args.push(`alignContent = ${ktAlignEnum(s.alignContent)}`);
  for (const [name, property, value] of [["rowGap", "row-gap", s.rowGap], ["columnGap", "column-gap", s.columnGap]] as const) {
    const dyn = s.dyn?.[property];
    if (dyn) args.push(`${name} = (${dyn}).toDouble()`);
    else if (value !== 0) args.push(`${name} = ${ktDouble(value)}`);
  }
  if (reportsBaseline) args.push("reportsBaseline = true");
  if (s.direction === "row" && s.width === null && s.display === "inline-flex") args.push("shrinkWrap = true");
  return `KilnFlexStyle(${args.join(", ")})`;
}

export function lengthUsesPercent(len: ParsedLength | null): boolean {
  return len !== null && len.percent !== null;
}

export function styleUsesPercent(s: ResolvedElementStyle): boolean {
  return [
    s.width, s.height, s.minWidth, s.minHeight, s.maxWidth, s.maxHeight, s.basis,
    ...s.padding, ...s.margin, ...s.inset,
  ].some(lengthUsesPercent) || (s.aspectRatio !== null && s.position === "absolute");
}

/**
 * Emits a Kotlin Double? expression resolving a ParsedLength against a parent basis Double? expression.
 * Returns null when the length is null or uses % while basisExpr is null.
 */
export function ktResolveLenDouble(len: ParsedLength | null, basisExpr: string | null): string | null {
  if (!len) return null;
  if (len.percent === null) return ktLenDouble(len);
  // A running percentage part is zero while the value at rest is a length: that needs no parent.
  if (len.dyn?.pct) return `(${basisExpr ?? "null as Double?"}).kilnCalc(${len.dyn.pct}, ${ktLenDouble(len)})`;
  if (basisExpr === null) return null;
  return `(${basisExpr}).kilnPct(${len.dyn?.pct ?? ktDouble(len.percent / 100)}, ${ktLenDouble(len)})`;
}

type TransformLayer = { phase: number; ops: { op: ParsedTransformOp; index: number }[] };

/**
 * Splits a CSS transform list into layers which `graphicsLayer` can express: it always applies
 * scale, then rotation, then translation, so inside one layer CSS order must be translate*,
 * rotate*, scale*. Layers chain left to right, the first one is the outermost.
 */
function transformLayers(ops: ParsedTransformOp[]): TransformLayer[] {
  const layers: TransformLayer[] = [];
  ops.forEach((op, index) => {
    const phase = op.kind === "translate" ? 0 : op.kind === "rotate" ? 1 : 2;
    let layer = layers.at(-1);
    if (!layer || phase < layer.phase) layers.push(layer = { phase, ops: [] });
    layer.phase = phase;
    layer.ops.push({ op, index });
  });
  return layers;
}

/** The properties of every `graphicsLayer` of a style, outermost first, in the order they are written. */
export function ktLayerProps(s: ResolvedElementStyle): Map<string, string>[] {
  const alpha = s.visibilityHidden ? "0f" : s.dyn?.opacity ?? (s.opacity !== 1 ? ktFloat(s.opacity) : null);
  const layers = transformLayers(s.transform);
  if (!layers.length) return alpha === null ? [] : [new Map([["alpha", alpha]])];
  const origin = s.transformOrigin;
  const chain: Map<string, string>[] = [];
  layers.forEach((layer, position) => {
    const ops = new Map<string, string>();
    if (position === 0 && alpha !== null) ops.set("alpha", alpha);
    const factors: [string[], string[]] = [[], []];
    const shifts: [string[], string[]] = [[], []];
    const turns: string[] = [];
    for (const { op, index } of layer.ops) {
      const dyn = (name: string) => s.dyn?.[`t${index}.${name}`];
      if (op.kind === "scale") {
        [["sx", op.sx ?? 1], ["sy", op.sy ?? 1]].forEach(([name, value], axis) => {
          const literal = dyn(name as string) ?? (value !== 1 ? ktFloat(value as number) : null);
          if (literal !== null) factors[axis].push(literal);
        });
      } else if (op.kind === "rotate") {
        const literal = dyn("deg") ?? ((op.deg ?? 0) !== 0 ? ktFloat(op.deg!) : null);
        if (literal !== null) turns.push(literal);
      } else {
        ([["x", op.x, "this.size.width"], ["y", op.y, "this.size.height"]] as const).forEach(([name, length, extent], axis) => {
          if (!length) return;
          const dp = dyn(name);
          const percent = dyn(`${name}p`) ?? (length.percent !== null ? ktFloat(length.percent / 100) : null);
          if (dp === undefined && percent === null && length.dp === 0) return;
          const parts = [`${dp ?? ktFloat(length.dp)} * this.density`];
          if (percent !== null) parts.push(`${extent} * ${percent}`);
          shifts[axis].push(parts.join(" + "));
        });
      }
    }
    if (factors[0].length) ops.set("scaleX", factors[0].join(" * "));
    if (factors[1].length) ops.set("scaleY", factors[1].join(" * "));
    if (shifts[0].length) ops.set("translationX", shifts[0].join(" + "));
    if (shifts[1].length) ops.set("translationY", shifts[1].join(" + "));
    if (turns.length) ops.set("rotationZ", turns.join(" + "));
    const centred = (l: ParsedLength) => l.percent === 50 && l.dp === 0;
    if (!centred(origin.x) || !centred(origin.y)) {
      if (origin.x.percent !== null && origin.y.percent !== null && origin.x.dp === 0 && origin.y.dp === 0) {
        ops.set("transformOrigin", `TransformOrigin(${ktFloat(origin.x.percent / 100)}, ${ktFloat(origin.y.percent / 100)})`);
      } else {
        const fraction = (l: ParsedLength, extent: string) => {
          const parts = [`${ktFloat(l.dp)} * this.density`];
          if (l.percent !== null) parts.push(`${extent} * ${ktFloat(l.percent / 100)}`);
          return `(${parts.join(" + ")}) / ${extent}.coerceAtLeast(1f)`;
        };
        ops.set("transformOrigin", `TransformOrigin(${fraction(origin.x, "this.size.width")}, ${fraction(origin.y, "this.size.height")})`);
      }
    }
    if (ops.size > 0) chain.push(ops);
  });
  return chain;
}

export const ktLayerBlock = (ops: Map<string, string>) =>
  [...ops].map(([name, value]) => `this.${name} = ${value}`).join("; ");

function ktGraphicsLayers(s: ResolvedElementStyle): string {
  return ktLayerProps(s).map(ops => `.graphicsLayer { ${ktLayerBlock(ops)} }`).join("");
}

/** Whether `ktBorderModifier` draws this border with the `border` of Compose: one width, colour and solid line. */
export function isStockBorder(s: ResolvedElementStyle): boolean {
  const sides = ["top", "right", "bottom", "left"];
  const same = <T>(values: T[]) => values.every(value => value === values[0]);
  const colors = sides.map((side, i) => s.dyn?.[`border-${side}-color`] ?? s.borderColors[i]);
  const animated = sides.some(side => s.dyn?.[`border-${side}-width`]) && s.borderStyles.some(style => style !== "none");
  return !colors.some(readsTheme) && same(sides.map((side, i) => s.dyn?.[`border-${side}-width`] ?? ktDouble(s.borderWidths[i]))) &&
    same(colors) && s.borderStyles.every(style => style === "solid" || animated && style === "none");
}

export function ktBorderModifier(s: ResolvedElementStyle): string {
  const sides = ["top", "right", "bottom", "left"];
  const widthDyn = sides.map(side => s.dyn?.[`border-${side}-width`]);
  // `border-style: none` computes the width to zero at once, even while the width is animated.
  const animated = widthDyn.some(Boolean) && s.borderStyles.some(style => style !== "none");
  if (isAllZeroDouble(s.borderWidths) && !animated) return "";
  const widths = sides.map((_, i) => widthDyn[i] ?? ktDouble(s.borderWidths[i]));
  const colors = sides.map((side, i) => s.dyn?.[`border-${side}-color`] ?? s.borderColors[i]);
  const shape = ktShadowShape(s.radii);
  const styles = s.borderStyles.map(style => animated && style === "none" ? "solid" : style);
  const same = (values: string[]) => values.every(value => value === values[0]);
  const themed = colors.some(readsTheme);
  if (isStockBorder(s)) {
    // A colour in motion is read where the border is drawn; the drawing is that of `border`.
    const running = /^(__kiln_an_\d+)\.value$/.exec(colors[0])?.[1];
    if (!widthDyn[0] && running && (isAllZeroEdges(s.radii) || ktComposeShape(s.radii) !== null)) {
      return `.kilnLateStockBorder(${ktDp(s.borderWidths[0])}, ${shape}, ${running})`;
    }
    if (!widthDyn[0]) return `.border(${ktDp(s.borderWidths[0])}, ${colors[0]}, ${shape})`;
    return `.then(if (${widths[0]} > 0f) Modifier.border((${widths[0]}).dp, ${colors[0]}, ${shape}) else Modifier)`;
  }
  const edges = sides.map((_, i) =>
    `KilnBorder(${colors[i]}, KilnBorderStyle.${styles[i] === "dashed" ? "Dashed" : "Solid"})`);
  const widthEdges = widthDyn.some(Boolean)
    ? `LayoutEdges(${widths.map((width, i) => widthDyn[i] ? `(${width}).toDouble()` : width).join(", ")})`
    : ktDoubleEdges(s.borderWidths);
  // A themed colour is read where the border is drawn.
  if (themed) {
    return `.kilnThemedBorder(kilnTheme(${THEME_SET}), ${widthEdges}, ${ktCorners(s.radii)}) { __kilnT -> LayoutEdges(${inDraw(edges.join(", "))}) }`;
  }
  return `.kilnBorder(${widthEdges}, LayoutEdges(${edges.join(", ")}), ${ktCorners(s.radii)})`;
}

/**
 * Stock paint modifiers of one resolved style, as separate groups in exact CSS paint order:
 * graphics layers, outer shadows, background, inner shadows, clip, border, effects.
 */
export function ktPaintGroup(
  s: ResolvedElementStyle,
  index: number,
  opts: { includeClip?: boolean; isImage?: boolean } = {},
): string {
  // Each group reads only its own style fields: the variants of an element are tracked by what is read.
  if (index === 0) {
    const layers = ktGraphicsLayers(s);
    // KILN-17 item 2: a clean Image whose only paint is an alpha-bearing graphicsLayer composites
    // with modulated alpha — an opacity animation modulates the layer at composite time instead of
    // re-rendering the image every frame. Any other paint group (shadow, background, border, clip,
    // polygon/filter/mask) keeps the default strategy.
    const fades = !s.visibilityHidden && (s.dyn?.opacity != null || s.opacity !== 1);
    if (!opts.isImage || !fades || !layers.startsWith(".graphicsLayer { ") ||
        [1, 2, 3, 4, 5].some(group => ktPaintGroup(s, group, opts) !== "")) return layers;
    return layers.replace(".graphicsLayer { ", ".graphicsLayer { this.compositingStrategy = CompositingStrategy.ModulateAlpha; ");
  }
  // `clip-path`, `filter` and `mask-image` act on everything the element paints, its own shadow
  // and background included.
  if (index === 1) {
    let effects = "";
    if (s.clipPolygon.length >= 3) {
      const pts = s.clipPolygon.map(p => `KilnPosition(${ktLength(p.x)}, ${ktLength(p.y)})`).join(", ");
      effects += `.kilnClipPolygon(listOf(${pts}))`;
    }
    if (s.filters.length > 0) {
      const flt = s.filters.map(f =>
        `KilnFilter.${f.kind === "brightness" ? "Brightness" : "Saturate"}(${ktFloat(f.amount)})`,
      ).join(", ");
      effects += `.kilnFilter(listOf(${flt}))`;
    }
    if (s.maskImage) effects += `.kilnMaskImage(${ktLinearGradient(s.maskImage)})`;
    return effects + ktStockDropShadowChain(s.shadows, s.radii);
  }
  if (index === 2) {
    const animatedColor = s.dyn?.["background-color"];
    const hasColor = Boolean(s.backgroundColor && s.backgroundColor.alpha > 0);
    if (!animatedColor && !hasColor && !s.backgrounds.length) return "";
    const shapeExpr = ktShadowShape(s.radii);
    const hasRadius = !isAllZeroEdges(s.radii);
    let background = "";
    if (animatedColor) {
      // Read in the draw phase; `drawOutline` keeps children unclipped, as CSS does.
      background += hasRadius
        ? `.drawBehind { this.drawOutline(${shapeExpr}.createOutline(this.size, this.layoutDirection, this), ${animatedColor}) }`
        : `.drawBehind { this.drawRect(${animatedColor}) }`;
    } else if (hasColor && themeRef(s.backgroundColor!.kt)) {
      background += `.kilnThemeFill(${themeRef(s.backgroundColor!.kt)}${hasRadius ? `, ${shapeExpr}` : ""})`;
    } else if (hasColor) {
      background += hasRadius
        ? `.background(${s.backgroundColor!.kt}, ${shapeExpr})`
        : `.background(${s.backgroundColor!.kt})`;
    }
    if (s.backgrounds.length > 0 && readsTheme(ktBackgroundLayersExpr(s.backgrounds))) {
      background += `.kilnThemedLayers(kilnTheme(${THEME_SET}), ${ktCorners(s.radii)}) { __kilnT -> ${
        inDraw(ktBackgroundLayersExpr(s.backgrounds))} }`;
    } else if (s.backgrounds.length > 0) {
      // KILN-17 item 3: an axial gradient without rounded corners or duplicate stop fractions is
      // drawn as a stretched bitmap strip (rendered once, pixel-exact) instead of a per-frame
      // shader fill. Rounded corners and duplicate fractions keep the stock brush path.
      const axial = ktAxialGradientStrip(s.backgrounds);
      if (axial && !hasRadius && !axial.duplicate) {
        background += `.kilnAxialGradient(listOf(${axial.stopArgs}), horizontal = ${axial.horizontal}, reverse = ${axial.reverse})`;
      } else {
        const stockBrush = ktStockBackgroundBrush(s.backgrounds);
        background += !stockBrush ? `.kilnBackgroundLayers(${ktBackgroundLayersExpr(s.backgrounds)}, ${ktCorners(s.radii)})`
          : hasRadius ? `.background(${stockBrush}, ${shapeExpr})` : `.background(${stockBrush})`;
      }
    }
    return background;
  }
  if (index === 3) return ktStockInnerShadowChain(s.shadows, s.radii);
  if (index === 4) {
    if (opts.includeClip === false || (!s.overflowHidden && !opts.isImage)) return "";
    const hasRadius = !isAllZeroEdges(s.radii);
    if (!s.overflowHidden && !hasRadius) return "";
    return hasRadius ? `.clip(${ktShadowShape(s.radii)})` : ".clipToBounds()";
  }
  return index === 5 ? ktBorderModifier(s) : "";
}

/** All the paint groups of a style, in the order of `ktPaintGroup`. */
export function ktPaintGroups(
  s: ResolvedElementStyle,
  opts: { includeClip?: boolean; isImage?: boolean } = {},
): string[] {
  return [0, 1, 2, 3, 4, 5].map(group => ktPaintGroup(s, group, opts));
}

/**
 * On an axis of an absolute element which is stretched between two insets the margins only move the
 * edges, so they are added to the insets.
 */
export function insetsWithMargins(s: ResolvedElementStyle): ResolvedElementStyle {
  if (s.position !== "absolute") return s;
  const inset: ResolvedElementStyle["inset"] = [...s.inset];
  const margin: ResolvedElementStyle["margin"] = [...s.margin];
  let changed = false;
  for (const [start, end, size] of [[3, 1, s.width], [0, 2, s.height]] as const) {
    if (size !== null || !s.inset[start] || !s.inset[end]) continue;
    for (const side of [start, end]) {
      const edge = s.inset[side]!;
      const by = s.margin[side];
      if (!by?.dp || by.percent !== null || by.dyn || edge.percent !== null || edge.dyn) continue;
      inset[side] = { dp: edge.dp + by.dp, percent: null };
      margin[side] = { dp: 0, percent: null };
      changed = true;
    }
  }
  return changed ? { ...s, inset, margin } : s;
}

/**
 * Checks whether a `position: absolute` child can use a direct 1-line BoxScope modifier
 * (`matchParentSize()`, `align(BottomStart).fillMaxWidth()...`, `offset(x, y)`) instead of
 * wrapping in `KilnAbsoluteSlot`. Covers 100% of TV Home absolute elements with 0 wrapper boxes!
 */
export function trySimpleAbsoluteModifier(
  s: ResolvedElementStyle,
  parentCtx: ParentLayoutContext,
  /** The parent border differs between variants: absorb it here, so that no variant needs a slot. */
  allowBorder = false,
): { mod: string; stretchW: boolean; stretchH: boolean } | null {
  s = insetsWithMargins(s);
  if (s.position !== "absolute") return null;
  if (!allowBorder && !isAllZeroDouble(parentCtx.parentBorder)) return null;
  const [borderTop, borderRight, borderBottom, borderLeft] = parentCtx.parentBorder;
  /** Moves a `TopStart`-anchored box from the border box into the padding box. */
  const intoPaddingBox = borderLeft || borderTop ? `.offset(x = ${ktDp(borderLeft)}, y = ${ktDp(borderTop)})` : "";
  // Require no auto margins, no percent insets unless parent has static px, and no align-self override
  if (s.margin.some(m => m === null)) return null;
  if (s.alignSelf !== "auto" && s.alignSelf !== "stretch") return null;
  if (s.aspectRatio !== null) return null;

  const top = resolveStaticLength(s.inset[0], parentCtx.staticH);
  const right = resolveStaticLength(s.inset[1], parentCtx.staticW);
  const bottom = resolveStaticLength(s.inset[2], parentCtx.staticH);
  const left = resolveStaticLength(s.inset[3], parentCtx.staticW);

  // If any inset uses % and couldn't resolve statically -> use KilnAbsoluteSlot
  if ((s.inset[0] && top === null) || (s.inset[1] && right === null) ||
      (s.inset[2] && bottom === null) || (s.inset[3] && left === null)) {
    return null;
  }
  // Static position (all null) -> KilnAbsoluteSlot
  if (top === null && right === null && bottom === null && left === null) return null;

  const zPart = s.zIndex !== null ? `.zIndex(${ktFloat(s.zIndex)})` : "";

  // Case 1: inset: 0 (all four edges 0, no conflicting explicit size that needs overflow centering)
  if (top === 0 && right === 0 && bottom === 0 && left === 0 && s.width === null && s.height === null) {
    const inside = isAllZeroDouble(parentCtx.parentBorder) ? ""
      : `.absolutePadding(left = ${ktDp(borderLeft)}, top = ${ktDp(borderTop)}, right = ${ktDp(borderRight)}, bottom = ${ktDp(borderBottom)})`;
    return { mod: `.matchParentSize()${zPart}${inside}`, stretchW: true, stretchH: true };
  }
  if (top === 0 && right === 0 && bottom === 0 && left === 0 && s.width !== null && s.height !== null) {
    return { mod: `.align(Alignment.TopStart)${zPart}${intoPaddingBox}`, stretchW: false, stretchH: false };
  }

  // Case 2: bottom bar (left>=0, right>=0, bottom>=0, top==null, width==null)
  if (left !== null && right !== null && bottom !== null && top === null && s.width === null && left >= 0 && right >= 0 && bottom >= 0) {
    const [l, r, b] = [left + borderLeft, right + borderRight, bottom + borderBottom];
    const pad = (l > 0 || r > 0 || b > 0)
      ? `.absolutePadding(left = ${ktDp(l)}, right = ${ktDp(r)}, bottom = ${ktDp(b)})`
      : "";
    return { mod: `.align(Alignment.BottomStart)${zPart}${pad}.fillMaxWidth()`, stretchW: true, stretchH: false };
  }

  // Case 3: top bar (left>=0, right>=0, top>=0, bottom==null, width==null)
  if (left !== null && right !== null && top !== null && bottom === null && s.width === null && left >= 0 && right >= 0 && top >= 0) {
    const [l, t, r] = [left + borderLeft, top + borderTop, right + borderRight];
    const pad = (l > 0 || r > 0 || t > 0)
      ? `.absolutePadding(left = ${ktDp(l)}, top = ${ktDp(t)}, right = ${ktDp(r)})`
      : "";
    return { mod: `.align(Alignment.TopStart)${zPart}${pad}.fillMaxWidth()`, stretchW: true, stretchH: false };
  }

  // Case 4: single corner anchor (e.g., left+top, right+top, left+bottom, right+bottom) without dual-axis stretch
  const dualX = left !== null && right !== null;
  const dualY = top !== null && bottom !== null;
  if (!dualX && !dualY) {
    const align = right !== null && bottom !== null ? "Alignment.BottomEnd"
      : right !== null ? "Alignment.TopEnd"
        : bottom !== null ? "Alignment.BottomStart"
          : "Alignment.TopStart";
    const ox = left !== null ? left + borderLeft : right !== null ? -right - borderRight : borderLeft;
    const oy = top !== null ? top + borderTop : bottom !== null ? -bottom - borderBottom : borderTop;
    const off = (ox !== 0 || oy !== 0) ? `.offset(x = ${ktDp(ox)}, y = ${ktDp(oy)})` : "";
    return { mod: `.align(${align})${zPart}${off}`, stretchW: false, stretchH: false };
  }

  return null;
}

export function ktAlignEnum(a: string): string {
  switch (a) {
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

export function ktShapeExpr(s: ResolvedElementStyle): string | null {
  return ktComposeShape(s.radii);
}
