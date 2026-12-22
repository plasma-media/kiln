import {
  isAllZeroDouble,
  isAllZeroEdges,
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
  type ParsedLength,
  type ResolvedElementStyle,
} from "./compose-styles.ts";

export type ContainerKind = "box" | "row" | "column" | "flexbox";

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
  /** Kotlin Double? expression for parent's content-box height in dp (or null if indefinite/unknown). */
  basisHExpr: string | null;
  /** Compile-time constant content-box width in dp, if statically known. */
  staticW: number | null;
  /** Compile-time constant content-box height in dp, if statically known. */
  staticH: number | null;
  /** True when parent's main axis is unbounded (e.g., LazyColumn/LazyRow/Scroll/unbounded Column). */
  unboundedW: boolean;
  unboundedH: boolean;
  /** True when container cross axis is definite (fixed px or definite BWC). */
  definiteCross: boolean;
  /** Parent border widths (for absolute child padding-box offset). */
  parentBorder: [number, number, number, number];
  /** Parent padding (for static absolute positioning). */
  parentPad: [number, number, number, number];
  /** True for the single growing child with max-main in a Rule A Row/Column. */
  singleFlexMax: boolean;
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
  return len !== null && len.dp === 0 && (len.percent === null || len.percent === 0);
}

export function resolveStaticLength(len: ParsedLength | null, parentStatic: number | null): number | null {
  if (!len) return null;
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
    const isParentFlex = parentCtx.kind === "row" || parentCtx.kind === "column" || parentCtx.kind === "flexbox";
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
        // Column with height: auto -> unbounded unless stretched to a definite height by parent Row
        const stretchedH = parentCtx.kind !== "root" && parentCtx.isRow && effectiveAlign === "stretch" && parentCtx.basisHExpr !== null;
        if (!stretchedH) continue; // unbounded for this variant
      } else {
        // Row with width: auto -> unbounded ONLY when inside unbounded horizontal context (LazyRow/Scroll)
        // OR when display: inline-flex (sizes to content, never stretches to parent)
        if (parentCtx.unboundedW || s.display === "inline-flex") continue;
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
 * Exact symbolic Rule A/B/C container picker for the real Compose compiler.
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
    return { kind: "flexbox", reason: "dynamic-direction", singleFlexMaxIndex: null };
  }
  const isRow = containerVariants[0].direction === "row";
  const ruleAKind: ContainerKind = isRow ? "row" : "column";

  // Check conditions 1–5 across ALL container & child variants
  for (const s of containerVariants) {
    const mainGap = isRow ? s.columnGap : s.rowGap;

    // 1. flex-wrap: wrap -> FlexBox
    if (s.wrap) return { kind: "flexbox", reason: "wrap", singleFlexMaxIndex: null };

    // 2. gap > 0 + space-between/around/evenly -> FlexBox
    if (mainGap > 0 && (s.justifyContent === "space-between" || s.justifyContent === "space-around" || s.justifyContent === "space-evenly")) {
      return { kind: "flexbox", reason: "gap+space-justify", singleFlexMaxIndex: null };
    }

    // 3. auto main margins + gap > 0 -> FlexBox
    const hasMainAuto = flowChildren.some(ch => ch.variants.some(cv =>
      isRow ? (cv.margin[3] === null || cv.margin[1] === null) : (cv.margin[0] === null || cv.margin[2] === null),
    ));
    if (hasMainAuto && mainGap > 0) {
      return { kind: "flexbox", reason: "auto-margin+gap", singleFlexMaxIndex: null };
    }

    // 4. Cross-axis stretch on auto-cross child when container cross size is indefinite -> FlexBox
    if (!hasDefiniteCross) {
      const hasIndefStretch = flowChildren.some(ch => ch.variants.some(cv => {
        const align = cv.alignSelf === "auto" ? s.alignItems : cv.alignSelf;
        const crossAuto = isRow ? cv.height === null : cv.width === null;
        return align === "stretch" && crossAuto && cv.aspectRatio === null;
      }));
      if (hasIndefStretch) {
        return { kind: "flexbox", reason: "indefinite-cross-stretch", singleFlexMaxIndex: null };
      }
    }

    // 5. Baseline with non-text child -> FlexBox
    const hasBaseline = s.alignItems === "baseline" || flowChildren.some(ch => ch.variants.some(cv => cv.alignSelf === "baseline"));
    if (hasBaseline && flowChildren.some(ch => !ch.isText)) {
      return { kind: "flexbox", reason: "non-text-baseline", singleFlexMaxIndex: null };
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
    return { kind: "flexbox", reason: "indefinite-main+grow", singleFlexMaxIndex: null };
  }

  // Dynamic child count (<For> / slot) inside bounded or fixed container -> FlexBox
  if (flowChildren.some(ch => ch.isDynamicCount)) {
    return { kind: "flexbox", reason: "dynamic-count-in-bounded", singleFlexMaxIndex: null };
  }

  // Analyze growing vs non-growing children (must be consistent across variants)
  const growingIndices: number[] = [];
  const nonGrowingIndices: number[] = [];
  for (let i = 0; i < flowChildren.length; i++) {
    const ch = flowChildren[i];
    const grows = ch.variants.map(v => v.grow > 0);
    if (grows.every(Boolean)) growingIndices.push(i);
    else if (grows.every(g => !g)) nonGrowingIndices.push(i);
    else return { kind: "flexbox", reason: "dynamic-grow-variant", singleFlexMaxIndex: null };
  }

  // 7a: sum(grow) >= 1.0 when any child grows
  if (growingIndices.length > 0) {
    const minTotalGrow = growingIndices.reduce((acc, idx) =>
      acc + Math.min(...flowChildren[idx].variants.map(v => v.grow)), 0);
    if (minTotalGrow < 1 - 1e-6) {
      return { kind: "flexbox", reason: "grow-sum<1", singleFlexMaxIndex: null };
    }
  }

  // 7b: every growing child must have basis == 0 (0px or 0%) in every variant
  for (const idx of growingIndices) {
    for (const v of flowChildren[idx].variants) {
      if (!isLengthZero(v.basis)) {
        return { kind: "flexbox", reason: "grow+nonzero-basis", singleFlexMaxIndex: null };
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
      return { kind: "flexbox", reason: "multi-grow+min/max", singleFlexMaxIndex: null };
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
        const mainLen = cv.basis ?? (isRow ? cv.width : cv.height);
        const containerW = isRow ? mainAxis.dp : parentCtx.staticW;
        const resolved = resolveStaticLength(mainLen, mainAxis.dp);
        const m0 = resolveStaticLength(isRow ? cv.margin[3] : cv.margin[0], containerW);
        const m1 = resolveStaticLength(isRow ? cv.margin[1] : cv.margin[2], containerW);
        if (resolved !== null && m0 !== null && m1 !== null) {
          let outer = resolved;
          if (cv.boxSizing === "content-box") {
            const edge = resolveStaticEdgeSum(cv, containerW, isRow);
            if (edge === null) { allFixedKnown = false; break; }
            outer = Math.max(0, resolved) + edge;
          } else {
            const edge = resolveStaticEdgeSum(cv, containerW, isRow);
            if (edge !== null) outer = Math.max(resolved, edge);
          }
          worstChild = Math.max(worstChild, outer + Math.max(0, m0) + Math.max(0, m1));
        } else {
          allFixedKnown = false;
          if (cv.shrink > 0) {
            return { kind: "flexbox", reason: "unknown-size+shrink>0", singleFlexMaxIndex: null };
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
      return { kind: "flexbox", reason: why, singleFlexMaxIndex: null };
    }
    if (!allFixedKnown) {
      const anyCenterEnd = containerVariants.some(v => v.justifyContent === "center" || v.justifyContent === "end" || v.justifyContent === "flex-end");
      const anyOverflowClip = containerVariants.some(v => v.overflowHidden);
      if (anyCenterEnd || anyOverflowClip) {
        return { kind: "flexbox", reason: "unknown-overflow", singleFlexMaxIndex: null };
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

  return { kind: "flexbox", reason: "bounded-unknown-may-shrink", singleFlexMaxIndex: null };
}

// =========================================================================
// Stock Compose Expression Emitters
// =========================================================================

export function ktRowArrangement(justify: string, gapDp: number): string {
  if (gapDp > 0) {
    switch (justify) {
      case "end":
      case "flex-end": return `Arrangement.spacedBy(${ktDp(gapDp)}, Alignment.End)`;
      case "center": return `Arrangement.spacedBy(${ktDp(gapDp)}, Alignment.CenterHorizontally)`;
      default: return `Arrangement.spacedBy(${ktDp(gapDp)}, Alignment.Start)`;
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

export function ktColumnArrangement(justify: string, gapDp: number): string {
  if (gapDp > 0) {
    switch (justify) {
      case "end":
      case "flex-end": return `Arrangement.spacedBy(${ktDp(gapDp)}, Alignment.Bottom)`;
      case "center": return `Arrangement.spacedBy(${ktDp(gapDp)}, Alignment.CenterVertically)`;
      default: return `Arrangement.spacedBy(${ktDp(gapDp)}, Alignment.Top)`;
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

export function ktFlexJustify(j: string): string {
  switch (j) {
    case "end":
    case "flex-end": return "FlexJustifyContent.End";
    case "center": return "FlexJustifyContent.Center";
    case "space-between": return "FlexJustifyContent.SpaceBetween";
    case "space-around": return "FlexJustifyContent.SpaceAround";
    case "space-evenly": return "FlexJustifyContent.SpaceEvenly";
    default: return "FlexJustifyContent.Start";
  }
}

export function ktFlexAlignItems(a: string): string {
  switch (a) {
    case "end":
    case "flex-end": return "FlexAlignItems.End";
    case "center": return "FlexAlignItems.Center";
    case "stretch": return "FlexAlignItems.Stretch";
    default: return "FlexAlignItems.Start";
  }
}

export function ktFlexAlignContent(a: string): string {
  switch (a) {
    case "end":
    case "flex-end": return "FlexAlignContent.End";
    case "center": return "FlexAlignContent.Center";
    case "stretch": return "FlexAlignContent.Stretch";
    case "space-between": return "FlexAlignContent.SpaceBetween";
    case "space-around": return "FlexAlignContent.SpaceAround";
    default: return "FlexAlignContent.Start";
  }
}

export function ktFlexBoxConfigExpr(s: ResolvedElementStyle, hasMainAutoMargin: boolean): string {
  const lines: string[] = [];
  lines.push(`direction(${s.direction === "row" ? "ComposeFlexDirection.Row" : "ComposeFlexDirection.Column"})`);
  if (s.wrap) lines.push("wrap(FlexWrap.Wrap)");
  const effJustify = hasMainAutoMargin ? "start" : s.justifyContent;
  if (effJustify !== "start") lines.push(`justifyContent(${ktFlexJustify(effJustify)})`);
  if (s.alignItems === "baseline") {
    lines.push("alignItems(FirstBaseline)");
  } else if (s.alignItems !== "start") {
    lines.push(`alignItems(${ktFlexAlignItems(s.alignItems)})`);
  }
  if (s.wrap && s.alignContent !== "start") {
    lines.push(`alignContent(${ktFlexAlignContent(s.alignContent)})`);
  }
  if (s.rowGap !== 0) lines.push(`rowGap(${ktDp(s.rowGap)})`);
  if (s.columnGap !== 0) lines.push(`columnGap(${ktDp(s.columnGap)})`);
  return `FlexBoxConfig { ${lines.join("; ")} }`;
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
 * Emits a Kotlin Double expression resolving a ParsedLength against a parent basis Double expression.
 * Returns null when the length is null or uses % while basisExpr is null.
 */
export function ktResolveLenDouble(len: ParsedLength | null, basisExpr: string | null): string | null {
  if (!len) return null;
  if (len.percent === null) return ktDouble(len.dp);
  if (basisExpr === null) return null;
  const pct = len.percent / 100;
  const scaled = pct === 1 ? basisExpr : `(${basisExpr} * ${ktDouble(pct)})`;
  if (len.dp === 0) return scaled;
  return len.dp > 0 ? `(${scaled} + ${ktDouble(len.dp)})` : `(${scaled} - ${ktDouble(-len.dp)})`;
}

/**
 * Emits stock paint modifier chain (graphicsLayer, dropShadow, background, innerShadow, border,
 * clip, mask-image, filter, clip-path) in exact CSS paint order.
 */
export function ktPaintModifiers(
  s: ResolvedElementStyle,
  opts: {
    skipBackground?: boolean;
    animatedOpacityExpr?: string;
    animatedScaleExpr?: string;
    animatedTxExpr?: string;
    animatedTyExpr?: string;
    animatedRotExpr?: string;
    animatedBgColorExpr?: string;
    includeClip?: boolean;
    isImage?: boolean;
    focusVisibleVar?: string;
    focusStyle?: ResolvedElementStyle | null;
  } = {},
): string {
  let chain = "";
  const shapeExpr = ktShadowShape(s.radii);
  const hasRadius = !isAllZeroEdges(s.radii);

  // 1. graphicsLayer (opacity, transform, transform-origin) — lambda reads State.value with 0 recompositions
  const hasStaticTransform = s.transform.length > 0;
  const hasAnimLayer = Boolean(
    opts.animatedOpacityExpr || opts.animatedScaleExpr || opts.animatedTxExpr || opts.animatedTyExpr || opts.animatedRotExpr,
  );
  if (hasAnimLayer || hasStaticTransform || s.opacity !== 1 || s.visibilityHidden) {
    const ops: string[] = [];
    if (s.visibilityHidden) {
      ops.push("alpha = 0f");
    } else if (opts.animatedOpacityExpr) {
      ops.push(`alpha = ${opts.animatedOpacityExpr}`);
    } else if (s.opacity !== 1) {
      ops.push(`alpha = ${ktFloat(s.opacity)}`);
    }

    if (opts.animatedScaleExpr) {
      ops.push(`scaleX = ${opts.animatedScaleExpr}`);
      ops.push(`scaleY = ${opts.animatedScaleExpr}`);
    } else {
      const sc = s.transform.find(t => t.kind === "scale");
      if (sc && sc.kind === "scale") {
        if ((sc.sx ?? 1) !== 1) ops.push(`scaleX = ${ktFloat(sc.sx ?? 1)}`);
        if ((sc.sy ?? 1) !== 1) ops.push(`scaleY = ${ktFloat(sc.sy ?? 1)}`);
      }
    }
    if (opts.animatedTxExpr) {
      ops.push(`translationX = ${opts.animatedTxExpr} * density`);
    } else {
      const tr = s.transform.find(t => t.kind === "translate");
      if (tr && tr.kind === "translate" && tr.x && (tr.x.dp !== 0 || tr.x.percent !== null)) {
        if (tr.x.percent !== null) ops.push(`translationX = ${ktFloat(tr.x.dp)} * density + size.width * ${ktFloat(tr.x.percent / 100)}`);
        else ops.push(`translationX = ${ktFloat(tr.x.dp)} * density`);
      }
    }
    if (opts.animatedTyExpr) {
      ops.push(`translationY = ${opts.animatedTyExpr} * density`);
    } else {
      const tr = s.transform.find(t => t.kind === "translate");
      if (tr && tr.kind === "translate" && tr.y && (tr.y.dp !== 0 || tr.y.percent !== null)) {
        if (tr.y.percent !== null) ops.push(`translationY = ${ktFloat(tr.y.dp)} * density + size.height * ${ktFloat(tr.y.percent / 100)}`);
        else ops.push(`translationY = ${ktFloat(tr.y.dp)} * density`);
      }
    }
    if (opts.animatedRotExpr) {
      ops.push(`rotationZ = ${opts.animatedRotExpr}`);
    } else {
      const rot = s.transform.find(t => t.kind === "rotate");
      if (rot && rot.kind === "rotate" && (rot.deg ?? 0) !== 0) {
        ops.push(`rotationZ = ${ktFloat(rot.deg ?? 0)}`);
      }
    }
    if (s.transformOrigin.x.percent !== 50 || s.transformOrigin.y.percent !== 50 ||
        s.transformOrigin.x.dp !== 0 || s.transformOrigin.y.dp !== 0) {
      const fx = (s.transformOrigin.x.percent ?? 50) / 100;
      const fy = (s.transformOrigin.y.percent ?? 50) / 100;
      ops.push(`transformOrigin = TransformOrigin(${ktFloat(fx)}, ${ktFloat(fy)})`);
    }
    if (ops.length > 0) {
      chain += `.graphicsLayer { ${ops.join("; ")} }`;
    }
  }

  // 2. Outer shadows (BEFORE background & clip so shadows extend outside border box!)
  chain += ktStockDropShadowChain(s.shadows, s.radii);
  if (opts.focusVisibleVar && opts.focusStyle && JSON.stringify(opts.focusStyle.shadows) !== JSON.stringify(s.shadows)) {
    const fvDrop = ktStockDropShadowChain(opts.focusStyle.shadows, opts.focusStyle.radii);
    if (fvDrop) chain += `.then(if (${opts.focusVisibleVar}) Modifier${fvDrop} else Modifier)`;
  }

  // 3. Background color / animated background / gradient layers
  if (!opts.skipBackground) {
    if (opts.animatedBgColorExpr) {
      if (hasRadius) {
        chain += `.clip(${shapeExpr}).drawBehind { drawRect(${opts.animatedBgColorExpr}) }`;
      } else {
        chain += `.drawBehind { drawRect(${opts.animatedBgColorExpr}) }`;
      }
    } else if (s.backgroundColor && s.backgroundColor.alpha > 0) {
      chain += hasRadius
        ? `.background(${s.backgroundColor.kt}, ${shapeExpr})`
        : `.background(${s.backgroundColor.kt})`;
    }
    if (opts.focusVisibleVar && opts.focusStyle?.backgroundColor && opts.focusStyle.backgroundColor.alpha > 0 &&
        opts.focusStyle.backgroundColor.kt !== s.backgroundColor?.kt) {
      const fvShape = ktShadowShape(opts.focusStyle.radii);
      const fvHasRad = !isAllZeroEdges(opts.focusStyle.radii);
      const fvBg = fvHasRad
        ? `.background(${opts.focusStyle.backgroundColor.kt}, ${fvShape})`
        : `.background(${opts.focusStyle.backgroundColor.kt})`;
      chain += `.then(if (${opts.focusVisibleVar}) Modifier${fvBg} else Modifier)`;
    }
    if (s.backgrounds.length > 0) {
      const stockBrush = ktStockBackgroundBrush(s.backgrounds);
      if (stockBrush) {
        chain += hasRadius
          ? `.background(${stockBrush}, ${shapeExpr})`
          : `.background(${stockBrush})`;
      } else {
        chain += `.kilnBackgroundLayers(${ktBackgroundLayersExpr(s.backgrounds)}, ${ktCorners(s.radii)})`;
      }
    }
  }

  // 4. Inset shadows (AFTER background, BEFORE border)
  chain += ktStockInnerShadowChain(s.shadows, s.radii);
  if (opts.focusVisibleVar && opts.focusStyle && JSON.stringify(opts.focusStyle.shadows) !== JSON.stringify(s.shadows)) {
    const fvInner = ktStockInnerShadowChain(opts.focusStyle.shadows, opts.focusStyle.radii);
    if (fvInner) chain += `.then(if (${opts.focusVisibleVar}) Modifier${fvInner} else Modifier)`;
  }

  // 5. Clipping (BEFORE border so child content clips to rounded corners while border draws cleanly on top)
  if (opts.includeClip !== false) {
    if (s.overflowHidden || (opts.isImage && hasRadius)) {
      chain += hasRadius ? `.clip(${shapeExpr})` : ".clipToBounds()";
    }
  }

  // 6. Borders (stock Modifier.border for uniform solid border; Modifier.kilnBorder for per-side/dashed)
  const emitBorderMod = (st: ResolvedElementStyle): string => {
    if (isAllZeroDouble(st.borderWidths)) return "";
    const bw = st.borderWidths;
    const bc = st.borderColors;
    const bs = st.borderStyles;
    const sh = ktShadowShape(st.radii);
    const uniformSolid = bw[0] === bw[1] && bw[1] === bw[2] && bw[2] === bw[3] &&
      bc[0] === bc[1] && bc[1] === bc[2] && bc[2] === bc[3] &&
      bs.every(x => x === "solid");
    if (uniformSolid) return `.border(${ktDp(bw[0])}, ${bc[0]}, ${sh})`;
    const borderEdges = `LayoutEdges(${[0, 1, 2, 3].map(i =>
      `KilnBorder(${bc[i]}, KilnBorderStyle.${bs[i] === "dashed" ? "Dashed" : "Solid"})`,
    ).join(", ")})`;
    return `.kilnBorder(${ktDoubleEdges(bw)}, ${borderEdges}, ${ktCorners(st.radii)})`;
  };
  chain += emitBorderMod(s);
  if (opts.focusVisibleVar && opts.focusStyle &&
      (JSON.stringify(opts.focusStyle.borderWidths) !== JSON.stringify(s.borderWidths) ||
       JSON.stringify(opts.focusStyle.borderColors) !== JSON.stringify(s.borderColors))) {
    const fvBorder = emitBorderMod(opts.focusStyle);
    if (fvBorder) chain += `.then(if (${opts.focusVisibleVar}) Modifier${fvBorder} else Modifier)`;
  }

  // 7. Expensive effects (only emitted when actually declared in CSS)
  if (s.clipPolygon.length >= 3) {
    const pts = s.clipPolygon.map(p => `KilnPosition(${ktLength(p.x)}, ${ktLength(p.y)})`).join(", ");
    chain += `.kilnClipPolygon(listOf(${pts}))`;
  }
  if (s.filters.length > 0) {
    const flt = s.filters.map(f =>
      `KilnFilter.${f.kind === "brightness" ? "Brightness" : "Saturate"}(${ktFloat(f.amount)})`,
    ).join(", ");
    chain += `.kilnFilter(listOf(${flt}))`;
  }
  if (s.maskImage) {
    chain += `.kilnMaskImage(${ktLinearGradient(s.maskImage)})`;
  }

  return chain;
}

/**
 * Checks whether a `position: absolute` child can use a direct 1-line BoxScope modifier
 * (`matchParentSize()`, `align(BottomStart).fillMaxWidth()...`, `offset(x, y)`) instead of
 * wrapping in `KilnAbsoluteSlot`. Covers 100% of TV Home absolute elements with 0 wrapper boxes!
 */
export function trySimpleAbsoluteModifier(
  s: ResolvedElementStyle,
  parentCtx: ParentLayoutContext,
): { mod: string; stretchW: boolean; stretchH: boolean } | null {
  if (s.position !== "absolute") return null;
  if (!isAllZeroDouble(parentCtx.parentBorder)) return null;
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
    return { mod: `.matchParentSize()${zPart}`, stretchW: true, stretchH: true };
  }
  if (top === 0 && right === 0 && bottom === 0 && left === 0 && s.width !== null && s.height !== null) {
    return { mod: `.align(Alignment.TopStart)${zPart}`, stretchW: false, stretchH: false };
  }

  // Case 2: bottom bar (left>=0, right>=0, bottom>=0, top==null, width==null)
  if (left !== null && right !== null && bottom !== null && top === null && s.width === null && left >= 0 && right >= 0 && bottom >= 0) {
    const pad = (left > 0 || right > 0 || bottom > 0)
      ? `.absolutePadding(left = ${ktDp(left)}, right = ${ktDp(right)}, bottom = ${ktDp(bottom)})`
      : "";
    return { mod: `.align(Alignment.BottomStart)${zPart}${pad}.fillMaxWidth()`, stretchW: true, stretchH: false };
  }

  // Case 3: top bar (left>=0, right>=0, top>=0, bottom==null, width==null)
  if (left !== null && right !== null && top !== null && bottom === null && s.width === null && left >= 0 && right >= 0 && top >= 0) {
    const pad = (left > 0 || right > 0 || top > 0)
      ? `.absolutePadding(left = ${ktDp(left)}, top = ${ktDp(top)}, right = ${ktDp(right)})`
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
    const ox = left ?? (right !== null ? -right : 0);
    const oy = top ?? (bottom !== null ? -bottom : 0);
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
