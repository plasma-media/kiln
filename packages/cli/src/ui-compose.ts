import type { CssIr, CssModule, Keyframes, MediaCondition } from "@plasma-media/kiln-css-compiler";
import { emitKotlinModule, kotlinPackageForModule, ktIdent, type KotlinFragments, type LogicExpr } from "@plasma-media/kiln-logic";
import { serialize } from "@plasma-media/kiln-ir";
import type { UiClass, UiComponent, UiModule, UiNode, UiValue } from "@plasma-media/kiln-frontend";
import {
  analyzeElementStyles,
  isAllZeroDouble,
  isAllZeroEdges,
  ktDouble,
  ktDp,
  ktEasing,
  ktFloat,
  ktStockDropShadowChain,
  ktStockInnerShadowChain,
  ktTextStyle,
  parseColor,
  resolveDeclarations,
  resolveVariant,
  type ElementStyleAnalysis,
  type ParsedLength,
  type ResolvedElementStyle,
} from "./compose-styles.ts";
import {
  ktAlignEnum,
  ktColumnArrangement,
  ktFlexBoxConfigExpr,
  ktPaintModifiers,
  ktResolveLenDouble,
  ktRowArrangement,
  pickStockContainer,
  resolveStaticEdgeSum,
  resolveStaticLength,
  resolveStaticOuterSize,
  styleUsesPercent,
  trySimpleAbsoluteModifier,
  type ContainerKind,
  type FlowChildSummary,
  type ParentLayoutContext,
} from "./compose-layout.ts";

export function identifier(name: string): string {
  return Array.from(name, char => /^[A-Za-z0-9]$/.test(char)
    ? char : `_${char.codePointAt(0)!.toString(16)}_`).join("");
}

export const uiPackage = (file: string) =>
  "kiln.generated." + file.split("/").map(segment => "m_" + identifier(segment)).join(".");

const ktStr = (value: string) => JSON.stringify(value).replaceAll("$", "\\$");
const propGetter = (name: string) => ktIdent(`__kiln_prop_${name}`);

interface ComponentRootMeta {
  component: UiComponent;
  moduleFile: string;
  baseStyle: ResolvedElementStyle;
  variants: ResolvedElementStyle[];
  isAbsolute: boolean;
  isText: boolean;
  isEmptyLeaf: boolean;
  isSinglePrimitiveRoot: boolean;
}

function collectClassScoped(
  attr: UiValue | undefined,
  css: CssIr | undefined,
): { baseScoped: string[]; allScoped: string[]; conditionals: { scoped: string; test: LogicExpr }[]; hasDynamicExpr: boolean } {
  if (!attr) return { baseScoped: [], allScoped: [], conditionals: [], hasDynamicExpr: false };
  if (attr.kind === "classes") {
    const baseScoped: string[] = [];
    const allScoped: string[] = [];
    const conditionals: { scoped: string; test: LogicExpr }[] = [];
    for (const entry of attr.entries) {
      const scoped = css?.modules.find(sheet => sheet.file === entry.module)?.classes[entry.name];
      if (!scoped) continue;
      allScoped.push(scoped);
      if (entry.test) conditionals.push({ scoped, test: entry.test });
      else baseScoped.push(scoped);
    }
    return { baseScoped, allScoped, conditionals, hasDynamicExpr: false };
  }
  return { baseScoped: [], allScoped: [], conditionals: [], hasDynamicExpr: true };
}

function allVariantCombinations(
  css: CssIr | undefined,
  ownSheets: CssModule[],
  tag: string,
  baseScoped: string[],
  conditionals: { scoped: string; test: LogicExpr }[],
  analysis: ElementStyleAnalysis,
): ResolvedElementStyle[] {
  const results: ResolvedElementStyle[] = [];
  const seen = new Set<string>();
  const add = (s: ResolvedElementStyle) => {
    const key = JSON.stringify(s.raw);
    if (!seen.has(key)) {
      seen.add(key);
      results.push(s);
    }
  };
  const flagCount = Math.min(conditionals.length, 4);
  const classSets: string[][] = [];
  for (let mask = 0; mask < (1 << flagCount); mask++) {
    const cls = [...baseScoped];
    for (let i = 0; i < flagCount; i++) {
      if ((mask & (1 << i)) !== 0) cls.push(conditionals[i].scoped);
    }
    classSets.push(cls);
  }
  if (classSets.length === 0) classSets.push([]);

  const widths: (number | undefined)[] = [undefined];
  const heights: (number | undefined)[] = [undefined];
  for (const m of analysis.mediaConditions) {
    const val = Number.parseFloat(m.value);
    if (!Number.isFinite(val)) continue;
    if (m.feature === "min-width") widths.push(val, Math.max(0, val - 1));
    else if (m.feature === "max-width") widths.push(val, val + 1);
    else if (m.feature === "min-height") heights.push(val, Math.max(0, val - 1));
    else if (m.feature === "max-height") heights.push(val, val + 1);
  }
  const reducedOpts = analysis.hasMediaReduced ? [false, true] : [undefined];

  for (const cls of classSets) {
    for (const w of widths) {
      for (const h of heights) {
        for (const r of reducedOpts) {
          add(resolveVariant(css, ownSheets, tag, cls, { width: w, height: h, reducedMotion: r }));
          if (analysis.hasFocusVisible) {
            add(resolveVariant(css, ownSheets, tag, cls, { states: ["focus-visible"], width: w, height: h, reducedMotion: r }));
          }
          if (analysis.hasFocus) {
            add(resolveVariant(css, ownSheets, tag, cls, { states: ["focus"], width: w, height: h, reducedMotion: r }));
          }
          if (analysis.hasHover) {
            add(resolveVariant(css, ownSheets, tag, cls, { states: ["hover"], width: w, height: h, reducedMotion: r }));
          }
          if (analysis.hasActive) {
            add(resolveVariant(css, ownSheets, tag, cls, { states: ["active"], width: w, height: h, reducedMotion: r }));
          }
          if (analysis.hasDisabled) {
            add(resolveVariant(css, ownSheets, tag, cls, { states: ["disabled"], width: w, height: h, reducedMotion: r }));
          }
        }
      }
    }
  }
  return results.length ? results : [analysis.base];
}

function buildComponentMetaMap(modules: UiModule[], css: CssIr | undefined): Map<string, ComponentRootMeta> {
  const map = new Map<string, ComponentRootMeta>();
  for (const mod of modules) {
    const ownStyles = new Set(mod.imports.flatMap(i => i.css ? [i.css] : []));
    const ownSheets = (css?.modules ?? []).filter(s => ownStyles.has(s.file));
    const keyframes = ownSheets.flatMap(s => s.keyframes);
    for (const comp of mod.components) {
      const key = `${mod.file}::${comp.name}`;
      if (comp.body.kind === "tag" && comp.body.category === "primitive") {
        const cls = collectClassScoped(comp.body.attributes.class, css);
        const analysis = analyzeElementStyles(css, ownSheets, keyframes, comp.body.name, cls.allScoped, cls.baseScoped);
        const variants = allVariantCombinations(css, ownSheets, comp.body.name, cls.baseScoped, cls.conditionals, analysis);
        const baseStyle = analysis.base;
        map.set(key, {
          component: comp,
          moduleFile: mod.file,
          baseStyle,
          variants,
          isAbsolute: baseStyle.position === "absolute",
          isText: comp.body.name === "Text",
          isEmptyLeaf: comp.body.children.length === 0 && comp.body.name !== "Text" && comp.body.name !== "Image" && comp.body.name !== "Input",
          isSinglePrimitiveRoot: true,
        });
      } else {
        const empty = resolveDeclarations({}, "Box");
        map.set(key, {
          component: comp,
          moduleFile: mod.file,
          baseStyle: empty,
          variants: [empty],
          isAbsolute: false,
          isText: false,
          isEmptyLeaf: false,
          isSinglePrimitiveRoot: false,
        });
      }
    }
  }
  return map;
}

function flattenChildren(nodes: UiNode[]): UiNode[] {
  const out: UiNode[] = [];
  for (const n of nodes) {
    if (n.kind === "fragment") out.push(...flattenChildren(n.children));
    else out.push(n);
  }
  return out;
}

function isDefinitelyAbsoluteNode(
  node: UiNode,
  css: CssIr | undefined,
  ownSheets: CssModule[],
  keyframes: Keyframes[],
  compMeta: Map<string, ComponentRootMeta>,
): boolean {
  if (node.kind === "tag" && node.category === "primitive") {
    const cls = collectClassScoped(node.attributes.class, css);
    const analysis = analyzeElementStyles(css, ownSheets, keyframes, node.name, cls.allScoped, cls.baseScoped);
    return analysis.base.position === "absolute";
  }
  if (node.kind === "tag" && node.category === "component" && node.componentFile) {
    return compMeta.get(`${node.componentFile}::${node.name}`)?.isAbsolute ?? false;
  }
  if (node.kind === "tag" && node.category === "flow") {
    if (node.name === "Show" || node.name === "Loading" || node.name === "Errored") {
      const inner = node.children.length === 1 && node.children[0].kind === "callback"
        ? flattenChildren([node.children[0].body])
        : flattenChildren(node.children);
      const fb = node.attributes.fallback?.kind === "node"
        ? (node.attributes.fallback.node.kind === "callback"
          ? flattenChildren([node.attributes.fallback.node.body])
          : flattenChildren([node.attributes.fallback.node]))
        : [];
      const all = [...inner, ...fb];
      return all.length > 0 && all.every(c =>
        isDefinitelyHiddenNode(c, css, ownSheets, keyframes) || isDefinitelyAbsoluteNode(c, css, ownSheets, keyframes, compMeta),
      );
    }
    if (node.name === "For") {
      const inner = node.children.length === 1 && node.children[0].kind === "callback"
        ? flattenChildren([node.children[0].body])
        : flattenChildren(node.children);
      return inner.length > 0 && inner.every(c =>
        isDefinitelyHiddenNode(c, css, ownSheets, keyframes) || isDefinitelyAbsoluteNode(c, css, ownSheets, keyframes, compMeta),
      );
    }
  }
  return false;
}

function isDefinitelyHiddenNode(
  node: UiNode,
  css: CssIr | undefined,
  ownSheets: CssModule[],
  keyframes: Keyframes[],
): boolean {
  if (node.kind === "tag" && node.category === "primitive") {
    const cls = collectClassScoped(node.attributes.class, css);
    const analysis = analyzeElementStyles(css, ownSheets, keyframes, node.name, cls.allScoped, cls.baseScoped);
    return analysis.base.isHidden && cls.conditionals.length === 0 && analysis.mediaConditions.length === 0;
  }
  if (node.kind === "tag" && node.category === "flow" && node.name === "For") {
    const inner = node.children.length === 1 && node.children[0].kind === "callback"
      ? flattenChildren([node.children[0].body])
      : flattenChildren(node.children);
    return inner.length > 0 && inner.every(c => isDefinitelyHiddenNode(c, css, ownSheets, keyframes));
  }
  return false;
}

function summarizeFlowChildren(
  nodes: UiNode[],
  css: CssIr | undefined,
  ownSheets: CssModule[],
  keyframes: Keyframes[],
  compMeta: Map<string, ComponentRootMeta>,
): { flowSummaries: FlowChildSummary[]; hasAbsolute: boolean; childUsesPercent: boolean } {
  const flat = flattenChildren(nodes);
  const flowSummaries: FlowChildSummary[] = [];
  let hasAbsolute = false;
  let childUsesPercent = false;

  const inspect = (node: UiNode) => {
    if (isDefinitelyHiddenNode(node, css, ownSheets, keyframes)) return;
    if (isDefinitelyAbsoluteNode(node, css, ownSheets, keyframes, compMeta)) {
      hasAbsolute = true;
      if (node.kind === "tag" && node.category === "primitive") {
        const cls = collectClassScoped(node.attributes.class, css);
        const analysis = analyzeElementStyles(css, ownSheets, keyframes, node.name, cls.allScoped, cls.baseScoped);
        if (styleUsesPercent(analysis.base)) childUsesPercent = true;
      }
      return;
    }
    if (node.kind === "tag" && node.category === "primitive") {
      const cls = collectClassScoped(node.attributes.class, css);
      const analysis = analyzeElementStyles(css, ownSheets, keyframes, node.name, cls.allScoped, cls.baseScoped);
      const variants = allVariantCombinations(css, ownSheets, node.name, cls.baseScoped, cls.conditionals, analysis);
      if (variants.some(styleUsesPercent)) childUsesPercent = true;
      if (variants.some(v => v.position === "absolute")) hasAbsolute = true;
      flowSummaries.push({
        id: node.name,
        isText: node.name === "Text",
        isEmptyLeaf: node.children.length === 0 && node.name !== "Text" && node.name !== "Image" && node.name !== "Input" && node.name !== "VirtualList",
        isDynamicCount: false,
        variants,
      });
      return;
    }
    if (node.kind === "tag" && node.category === "component" && node.componentFile) {
      const meta = compMeta.get(`${node.componentFile}::${node.name}`);
      const variants = meta?.variants ?? [resolveDeclarations({}, "Box")];
      if (variants.some(styleUsesPercent)) childUsesPercent = true;
      flowSummaries.push({
        id: node.name,
        isText: meta?.isText ?? false,
        isEmptyLeaf: meta?.isEmptyLeaf ?? false,
        isDynamicCount: false,
        variants,
      });
      return;
    }
    if (node.kind === "tag" && node.category === "flow") {
      if (node.name === "For") {
        const inner = node.children.length === 1 && node.children[0].kind === "callback"
          ? flattenChildren([node.children[0].body])
          : flattenChildren(node.children);
        const variants: ResolvedElementStyle[] = [];
        let allText = inner.length > 0;
        for (const c of inner) {
          if (c.kind === "tag" && c.category === "primitive") {
            const cls = collectClassScoped(c.attributes.class, css);
            const analysis = analyzeElementStyles(css, ownSheets, keyframes, c.name, cls.allScoped, cls.baseScoped);
            const vs = allVariantCombinations(css, ownSheets, c.name, cls.baseScoped, cls.conditionals, analysis);
            if (vs.some(styleUsesPercent)) childUsesPercent = true;
            variants.push(...vs);
            if (c.name !== "Text") allText = false;
          } else if (c.kind === "tag" && c.category === "component" && c.componentFile) {
            const meta = compMeta.get(`${c.componentFile}::${c.name}`);
            if (meta) {
              variants.push(...meta.variants);
              if (!meta.isText) allText = false;
            } else {
              variants.push(resolveDeclarations({}, "Box"));
              allText = false;
            }
          } else {
            variants.push(resolveDeclarations({}, "Box"));
            allText = false;
          }
        }
        flowSummaries.push({
          id: "For",
          isText: allText,
          isEmptyLeaf: false,
          isDynamicCount: true,
          variants: variants.length ? variants : [resolveDeclarations({}, "Box")],
        });
        return;
      }
      if (node.name === "Show" || node.name === "Switch" || node.name === "Loading" || node.name === "Errored") {
        const branchNodes: UiNode[] = [];
        if (node.name === "Switch") {
          for (const ch of node.children) {
            if (ch.kind === "tag" && ch.name === "Match") {
              const inner = ch.children.length === 1 && ch.children[0].kind === "callback"
                ? flattenChildren([ch.children[0].body])
                : flattenChildren(ch.children);
              branchNodes.push(...inner);
            }
          }
        } else {
          const inner = node.children.length === 1 && node.children[0].kind === "callback"
            ? flattenChildren([node.children[0].body])
            : flattenChildren(node.children);
          branchNodes.push(...inner);
        }
        if (node.attributes.fallback?.kind === "node") {
          const fb = node.attributes.fallback.node;
          branchNodes.push(...(fb.kind === "callback" ? flattenChildren([fb.body]) : flattenChildren([fb])));
        }
        const variants: ResolvedElementStyle[] = [];
        let allText = branchNodes.length > 0;
        let isDyn = false;
        for (const b of branchNodes) {
          if (isDefinitelyHiddenNode(b, css, ownSheets, keyframes)) continue;
          if (isDefinitelyAbsoluteNode(b, css, ownSheets, keyframes, compMeta)) {
            hasAbsolute = true;
            continue;
          }
          if (b.kind === "tag" && b.category === "primitive") {
            const cls = collectClassScoped(b.attributes.class, css);
            const analysis = analyzeElementStyles(css, ownSheets, keyframes, b.name, cls.allScoped, cls.baseScoped);
            const vs = allVariantCombinations(css, ownSheets, b.name, cls.baseScoped, cls.conditionals, analysis);
            if (vs.some(styleUsesPercent)) childUsesPercent = true;
            variants.push(...vs);
            if (b.name !== "Text") allText = false;
          } else if (b.kind === "tag" && b.category === "component" && b.componentFile) {
            const meta = compMeta.get(`${b.componentFile}::${b.name}`);
            variants.push(...(meta?.variants ?? [resolveDeclarations({}, "Box")]));
            if (!meta?.isText) allText = false;
          } else {
            isDyn = true;
            allText = false;
            variants.push(resolveDeclarations({}, "Box"));
          }
        }
        if (variants.length > 0 || isDyn) {
          flowSummaries.push({
            id: node.name,
            isText: allText,
            isEmptyLeaf: false,
            isDynamicCount: isDyn,
            variants: variants.length ? variants : [resolveDeclarations({}, "Box")],
          });
        }
        return;
      }
    }
    if (node.kind === "slot" || node.kind === "conditional") {
      flowSummaries.push({
        id: node.kind,
        isText: false,
        isEmptyLeaf: false,
        isDynamicCount: true,
        variants: [resolveDeclarations({}, "Box")],
      });
      return;
    }
    if (node.kind === "value") {
      flowSummaries.push({
        id: "value",
        isText: true,
        isEmptyLeaf: false,
        isDynamicCount: false,
        variants: [resolveDeclarations({}, "Text")],
      });
    }
  };

  for (const ch of flat) inspect(ch);
  return { flowSummaries, hasAbsolute, childUsesPercent };
}

function defaultRootContext(): ParentLayoutContext {
  return {
    kind: "root",
    isRow: true,
    wraps: false,
    alignItems: "start",
    justifyContent: "start",
    basisWExpr: null,
    basisHExpr: null,
    staticW: null,
    staticH: null,
    unboundedW: false,
    unboundedH: true,
    definiteCross: false,
    parentBorder: [0, 0, 0, 0],
    parentPad: [0, 0, 0, 0],
    singleFlexMax: false,
  };
}

export function emitComposeUi(
  module: UiModule,
  modules: UiModule[],
  css: CssIr | undefined,
  logicFiles: Set<string>,
  outputs: Map<string, string>,
  contractsPackage = "kiln.generated.contracts",
) {
  const first = module.components.find(component => component.exported) ?? module.components[0];
  const fileName = `Screen_${identifier(first.name)}.kt`;
  const packageName = uiPackage(module.file);

  const imports = [
    "app.kiln.runtime.*",
    "androidx.compose.runtime.*",
    "androidx.compose.foundation.*",
    "androidx.compose.foundation.interaction.*",
    "androidx.compose.foundation.layout.*",
    "androidx.compose.foundation.layout.FlexDirection as ComposeFlexDirection",
    "androidx.compose.foundation.shape.*",
    "androidx.compose.foundation.text.BasicText",
    "androidx.compose.animation.core.*",
    "androidx.compose.ui.*",
    "androidx.compose.ui.draw.*",
    "androidx.compose.ui.graphics.*",
    "androidx.compose.ui.graphics.shadow.Shadow",
    "androidx.compose.ui.layout.ContentScale",
    "androidx.compose.ui.layout.FirstBaseline",
    "androidx.compose.ui.platform.LocalConfiguration",
    "androidx.compose.ui.platform.LocalDensity",
    "androidx.compose.ui.platform.LocalLayoutDirection",
    "androidx.compose.ui.platform.testTag",
    "androidx.compose.ui.semantics.contentDescription",
    "androidx.compose.ui.semantics.heading",
    "androidx.compose.ui.semantics.semantics",
    "androidx.compose.ui.text.TextStyle",
    "androidx.compose.ui.text.font.FontStyle",
    "androidx.compose.ui.text.font.FontSynthesis",
    "androidx.compose.ui.text.font.FontWeight",
    "androidx.compose.ui.text.style.Hyphens",
    "androidx.compose.ui.text.style.LineBreak",
    "androidx.compose.ui.text.style.TextAlign",
    "androidx.compose.ui.text.style.TextDecoration",
    "androidx.compose.ui.text.style.TextOverflow",
    "androidx.compose.ui.unit.Dp",
    "androidx.compose.ui.unit.DpOffset",
    "androidx.compose.ui.unit.LayoutDirection as ComposeLayoutDirection",
    "androidx.compose.ui.unit.dp",
    "androidx.compose.ui.unit.sp",
  ];

  const usesTranslation = module.imports.some(entry => entry.specifier === "@plasma-media/kiln" &&
    entry.names.some(name => !name.typeOnly && name.imported === "useTranslation"));
  if (usesTranslation) imports.push(`${contractsPackage}.*`);
  for (const entry of module.imports) {
    if (!entry.file || !logicFiles.has(entry.file)) continue;
    const pkg = kotlinPackageForModule(entry.file);
    imports.push(`${pkg}.*`);
    for (const name of entry.names) if (!name.typeOnly && name.imported !== name.local) {
      imports.push(`${pkg}.${ktIdent(name.imported)} as ${ktIdent(name.local)}`);
    }
  }

  const ownStyles = new Set(module.imports.flatMap(item => item.css ? [item.css] : []));
  const ownSheets = (css?.modules ?? []).filter(sheet => ownStyles.has(sheet.file));
  const keyframes = ownSheets.flatMap(sheet => sheet.keyframes);
  const compMeta = buildComponentMetaMap(modules, css);

  const render: KotlinFragments["render"] = writer => {
    let tempId = 0;
    const next = (prefix = "__kiln_v") => `${prefix}${++tempId}`;

    // Hoisted file-level constants collected across all components, emitted BEFORE functions
    const hoistedExprToName = new Map<string, string>();
    const hoistedDecls: string[] = [];
    const hoist = (prefix: string, expr: string): string => {
      const key = `${prefix}::${expr}`;
      const existing = hoistedExprToName.get(key);
      if (existing) return existing;
      const name = `__kiln_${prefix}_${hoistedDecls.length + 1}`;
      hoistedExprToName.set(key, name);
      hoistedDecls.push(`private val ${name} = ${expr}`);
      return name;
    };

    // We buffer component lines so hoisted file-level vals can be emitted cleanly at the top
    const bufferedLines: { text: string; span?: UiNode["span"] }[] = [];
    const emit = (indent: string, code: string, span?: UiNode["span"]) => {
      bufferedLines.push({ text: indent + code, span });
    };

    let componentUsesFlexBox = false;

    function hasOnCleanup(stmts: UiComponent["setup"]): boolean {
      return JSON.stringify(stmts).includes('"kilnUi_onCleanup"');
    }

    function emitSetup(statements: UiComponent["setup"], indent: string) {
      const needsOwner = hasOnCleanup(statements);
      const owner = needsOwner ? next("__kiln_owner_") : undefined;
      const prevOwner = needsOwner ? next("__kiln_prev_") : undefined;
      if (owner && prevOwner) {
        emit(indent, `val ${owner} = kilnUiOwner()`);
        emit(indent, `val ${prevOwner} = ${owner}.enter()`);
      }
      // Capture writer.statement output via a tiny proxy? No: emit directly into writer?
      // Wait: writer.statement writes directly to `writer`, NOT `bufferedLines`!
      // Therefore, we emit hoisted constants AFTER components (private val at file level works in Kotlin
      // anywhere in the file, and top-level vals are initialized before functions run!).
      // Wait — check Kotlin top-level initialization order: in Kotlin, top-level `private val`s at the
      // bottom of a file are completely valid AND initialized in static `<clinit>` before any function runs!
      // That lets us stream directly to `writer` while preserving 100% exact source maps for every statement!
      void statements;
      void indent;
    }

    // Direct streaming emitter to `writer` (preserves 100% exact source maps for logic statements & spans!)
    const line = (indent: string, code: string, span?: UiNode["span"]) => writer.line(indent + code, span);
    void bufferedLines;
    void emit;
    void emitSetup;

    function runSetup(statements: UiComponent["setup"], indent: string) {
      const needsOwner = hasOnCleanup(statements);
      const owner = needsOwner ? next("__kiln_owner_") : undefined;
      const prevOwner = needsOwner ? next("__kiln_prev_") : undefined;
      if (owner && prevOwner) {
        line(indent, `val ${owner} = kilnUiOwner()`);
        line(indent, `val ${prevOwner} = ${owner}.enter()`);
      }
      statements.forEach(stmt => writer.statement(stmt, indent));
      if (owner && prevOwner) line(indent, `${owner}.leave(${prevOwner})`);
    }

    const evalExpr = (expr: LogicExpr, indent: string): string => {
      const name = next("__kiln_e_");
      line(indent, `val ${name} = ${writer.expression(expr)}`, expr.span);
      return name;
    };

    const readAttr = (node: Extract<UiNode, { kind: "tag" }>, name: string, fallback: string, indent: string): string => {
      const prop = node.attributes[name];
      return prop?.kind === "value" ? evalExpr(prop.expression, indent) : fallback;
    };

    /**
     * Builds the Kotlin expression for a parent-scope outer modifier (`weight`, `align`, `flex`,
     * `zIndex`, `offset`, `absolutePadding` for margin) for a flow child of `parentCtx`.
     */
    function buildParentScopeMod(
      s: ResolvedElementStyle,
      parentCtx: ParentLayoutContext,
      opts: {
        isText: boolean;
        isEmptyLeaf: boolean;
        baseModExpr: string;
        basisWExpr: string | null;
        basisHExpr: string | null;
        resolvedWExpr: string | null;
        resolvedHExpr: string | null;
        resolvedBasisExpr: string | null;
        effMaxWExpr: string | null;
        effMaxHExpr: string | null;
        mLeftExpr: string;
        mTopExpr: string;
        mRightExpr: string;
        mBottomExpr: string;
        densityExpr?: string;
      },
    ): {
      outerMod: string;
      needsInnerClampBox: boolean;
      mainHandledByParent: boolean;
      crossStretchViaModifier: boolean;
      mainAutoBefore: boolean;
      mainAutoAfter: boolean;
    } {
      const parentIsRow = parentCtx.isRow;
      const effectiveAlign = s.alignSelf === "auto" ? parentCtx.alignItems : s.alignSelf;
      const crossAutoBefore = parentIsRow ? s.margin[0] === null : s.margin[3] === null;
      const crossAutoAfter = parentIsRow ? s.margin[2] === null : s.margin[1] === null;
      const mainAutoBefore = parentIsRow ? s.margin[3] === null : s.margin[0] === null;
      const mainAutoAfter = parentIsRow ? s.margin[1] === null : s.margin[2] === null;

      let mod = opts.baseModExpr;
      let needsInnerClampBox = false;
      let mainHandledByParent = false;
      let crossStretchViaModifier = false;

      const effectiveMainExpr = s.basis !== null
        ? opts.resolvedBasisExpr
        : parentIsRow ? opts.resolvedWExpr : opts.resolvedHExpr;
      const effectiveCrossExpr = parentIsRow ? opts.resolvedHExpr : opts.resolvedWExpr;

      if (parentCtx.kind === "flexbox") {
        const hasMaxMain = parentIsRow ? opts.effMaxWExpr !== null : opts.effMaxHExpr !== null;
        const hasMaxCross = parentIsRow ? opts.effMaxHExpr !== null : opts.effMaxWExpr !== null;
        needsInnerClampBox = (hasMaxMain && (s.grow > 0 || s.shrink > 0)) ||
          (hasMaxCross && effectiveAlign === "stretch" && effectiveCrossExpr === null);
        // Also keep explicit .width/.height when grow == 0 && shrink == 0 so nested FlexBox/Row intrinsicWidth sees fixed child size
        mainHandledByParent = !needsInnerClampBox && (effectiveMainExpr !== null || s.basis !== null) && (s.grow > 0 || s.shrink > 0);

        const flexOps: string[] = [];
        if (s.grow !== 0) flexOps.push(`grow(${ktFloat(s.grow)})`);
        if (s.shrink !== 1) flexOps.push(`shrink(${ktFloat(s.shrink)})`);
        if (effectiveMainExpr !== null) {
          const mBefore = parentIsRow ? opts.mLeftExpr : opts.mTopExpr;
          const mAfter = parentIsRow ? opts.mRightExpr : opts.mBottomExpr;
          const mainMargin = (mBefore === "0.0" && mAfter === "0.0")
            ? null
            : mBefore === "0.0" ? mAfter : mAfter === "0.0" ? mBefore : `(${mBefore} + ${mAfter})`;
          const isNullable = effectiveMainExpr.includes(".kiln");
          const totalBasis = mainMargin
            ? (isNullable ? `(${effectiveMainExpr}).kilnAdd(${mainMargin})` : `(${effectiveMainExpr} + ${mainMargin})`)
            : effectiveMainExpr;
          const useFloor = parentCtx.wraps && ((s.basis?.percent != null) || (parentIsRow ? s.width?.percent != null : s.height?.percent != null)) && opts.densityExpr;
          if (isNullable) {
            const setB = useFloor ? `basis(kilnFloorPxDp(it, ${opts.densityExpr}))` : "basis(it.dp)";
            flexOps.push(`(${totalBasis})?.let { ${setB} } ?: basis(FlexBasis.Auto)`);
          } else if (useFloor) {
            flexOps.push(`basis(kilnFloorPxDp(${totalBasis}, ${opts.densityExpr}))`);
          } else {
            flexOps.push(`basis((${totalBasis}).dp)`);
          }
        } else {
          flexOps.push("basis(FlexBasis.Auto)");
        }

        // AlignSelf (including stock FlexConfigScope.alignSelf lambda for non-text baseline with margin-bottom!)
        if (effectiveAlign === "baseline" && !opts.isText && opts.isEmptyLeaf && opts.mBottomExpr !== "0.0") {
          flexOps.push(`alignSelf { it.measuredHeight - (${opts.mBottomExpr}).dp.roundToPx() }`);
        } else {
          const selfAlign = crossAutoBefore && crossAutoAfter ? "FlexAlignSelf.Center"
            : crossAutoBefore ? "FlexAlignSelf.End"
              : crossAutoAfter ? "FlexAlignSelf.Start"
                : effectiveAlign === "stretch" && effectiveCrossExpr !== null ? "FlexAlignSelf.Start"
                  : effectiveAlign === "start" || effectiveAlign === "flex-start" ? "FlexAlignSelf.Start"
                    : effectiveAlign === "end" || effectiveAlign === "flex-end" ? "FlexAlignSelf.End"
                      : effectiveAlign === "center" ? "FlexAlignSelf.Center"
                        : effectiveAlign === "stretch" ? "FlexAlignSelf.Stretch"
                          : effectiveAlign === "baseline" ? "FlexAlignSelf.Baseline"
                            : "FlexAlignSelf.Start";
          flexOps.push(`alignSelf(${selfAlign})`);
        }
        mod += `.flex { ${flexOps.join("; ")} }`;
      } else if (parentCtx.kind === "row") {
        if (s.grow > 0) {
          mainHandledByParent = true;
          if (parentCtx.singleFlexMax && opts.effMaxWExpr !== null) {
            mod += `.weight(${ktFloat(s.grow)}, fill = false).widthIn(max = (${opts.effMaxWExpr}).dp)`;
          } else {
            mod += `.weight(${ktFloat(s.grow)}, fill = true)`;
          }
        }
        if (crossAutoBefore && crossAutoAfter) mod += ".align(Alignment.CenterVertically)";
        else if (crossAutoBefore) mod += ".align(Alignment.Bottom)";
        else if (crossAutoAfter) mod += ".align(Alignment.Top)";
        else if (effectiveAlign === "baseline") mod += ".alignByBaseline()";
        else if (effectiveAlign === "center") mod += ".align(Alignment.CenterVertically)";
        else if (effectiveAlign === "end" || effectiveAlign === "flex-end") mod += ".align(Alignment.Bottom)";
        else if (effectiveAlign === "stretch" && effectiveCrossExpr === null && parentCtx.definiteCross) {
          crossStretchViaModifier = true;
          mod += ".align(Alignment.Top)";
        } else if (effectiveAlign !== "start" && effectiveAlign !== "flex-start") {
          mod += ".align(Alignment.Top)";
        }
      } else if (parentCtx.kind === "column") {
        if (s.grow > 0) {
          mainHandledByParent = true;
          if (parentCtx.singleFlexMax && opts.effMaxHExpr !== null) {
            mod += `.weight(${ktFloat(s.grow)}, fill = false).heightIn(max = (${opts.effMaxHExpr}).dp)`;
          } else {
            mod += `.weight(${ktFloat(s.grow)}, fill = true)`;
          }
        }
        if (crossAutoBefore && crossAutoAfter) mod += ".align(Alignment.CenterHorizontally)";
        else if (crossAutoBefore) mod += ".align(Alignment.End)";
        else if (crossAutoAfter) mod += ".align(Alignment.Start)";
        else if (effectiveAlign === "center") mod += ".align(Alignment.CenterHorizontally)";
        else if (effectiveAlign === "end" || effectiveAlign === "flex-end") mod += ".align(Alignment.End)";
        else if (effectiveAlign === "stretch" && effectiveCrossExpr === null && parentCtx.definiteCross) {
          crossStretchViaModifier = true;
          mod += ".align(Alignment.Start)";
        }
      }

      if (s.zIndex !== null) mod += `.zIndex(${ktFloat(s.zIndex)})`;
      if (s.position === "relative") {
        const dx = ktResolveLenDouble(s.inset[3], opts.basisWExpr) ??
          (s.inset[1] ? ktResolveLenDouble(s.inset[1], opts.basisWExpr)?.replace(/^/, "-(")?.concat(")") ?? null : null);
        const dy = ktResolveLenDouble(s.inset[0], opts.basisHExpr) ??
          (s.inset[2] ? ktResolveLenDouble(s.inset[2], opts.basisHExpr)?.replace(/^/, "-(")?.concat(")") ?? null : null);
        if (dx || dy) {
          mod += `.offset(x = (${dx ?? "0.0"}).dp, y = (${dy ?? "0.0"}).dp)`;
        }
      }
      if (opts.mLeftExpr !== "0.0" || opts.mTopExpr !== "0.0" || opts.mRightExpr !== "0.0" || opts.mBottomExpr !== "0.0") {
        const parts: string[] = [];
        if (opts.mLeftExpr !== "0.0") parts.push(`left = (${opts.mLeftExpr}).coerceAtLeast(0.0).dp`);
        if (opts.mTopExpr !== "0.0") parts.push(`top = (${opts.mTopExpr}).coerceAtLeast(0.0).dp`);
        if (opts.mRightExpr !== "0.0") parts.push(`right = (${opts.mRightExpr}).coerceAtLeast(0.0).dp`);
        if (opts.mBottomExpr !== "0.0") parts.push(`bottom = (${opts.mBottomExpr}).coerceAtLeast(0.0).dp`);
        mod += `.absolutePadding(${parts.join(", ")})`;
      }

      return {
        outerMod: mod,
        needsInnerClampBox,
        mainHandledByParent,
        crossStretchViaModifier,
        mainAutoBefore,
        mainAutoAfter,
      };
    }

    /**
     * Resolves outer border-box dimensions (width/height/min/max/basis/edges) as Kotlin Double expressions
     * (simplifying pure static constants at compile time!).
     */
    function computeBoxDimensions(
      s: ResolvedElementStyle,
      parentCtx: ParentLayoutContext,
      isRoot: boolean,
    ) {
      const pW = parentCtx.basisWExpr;
      const pH = parentCtx.basisHExpr;
      const stW = parentCtx.staticW;
      const stH = parentCtx.staticH;

      const resolveD = (len: ParsedLength | null, basisExpr: string | null, staticBasis: number | null): { expr: string | null; num: number | null } => {
        if (!len) return { expr: null, num: null };
        const st = resolveStaticLength(len, staticBasis);
        if (st !== null) return { expr: ktDouble(st), num: st };
        const ex = ktResolveLenDouble(len, basisExpr);
        return { expr: ex, num: null };
      };

      // Padding % ALWAYS uses containing block WIDTH
      const pTop = resolveD(s.padding[0], pW, stW);
      const pRight = resolveD(s.padding[1], pW, stW);
      const pBottom = resolveD(s.padding[2], pW, stW);
      const pLeft = resolveD(s.padding[3], pW, stW);

      const pTopExpr = pTop.num !== null ? ktDouble(Math.max(0, pTop.num)) : pTop.expr ? `((${pTop.expr}) ?: 0.0).coerceAtLeast(0.0)` : "0.0";
      const pRightExpr = pRight.num !== null ? ktDouble(Math.max(0, pRight.num)) : pRight.expr ? `((${pRight.expr}) ?: 0.0).coerceAtLeast(0.0)` : "0.0";
      const pBottomExpr = pBottom.num !== null ? ktDouble(Math.max(0, pBottom.num)) : pBottom.expr ? `((${pBottom.expr}) ?: 0.0).coerceAtLeast(0.0)` : "0.0";
      const pLeftExpr = pLeft.num !== null ? ktDouble(Math.max(0, pLeft.num)) : pLeft.expr ? `((${pLeft.expr}) ?: 0.0).coerceAtLeast(0.0)` : "0.0";

      const edgeHNum = (pLeft.num !== null && pRight.num !== null)
        ? Math.max(0, pLeft.num) + Math.max(0, pRight.num) + s.borderWidths[3] + s.borderWidths[1]
        : null;
      const edgeVNum = (pTop.num !== null && pBottom.num !== null)
        ? Math.max(0, pTop.num) + Math.max(0, pBottom.num) + s.borderWidths[0] + s.borderWidths[2]
        : null;
      const edgeHExpr = edgeHNum !== null
        ? ktDouble(edgeHNum)
        : `(${pLeftExpr} + ${pRightExpr} + ${ktDouble(s.borderWidths[3] + s.borderWidths[1])})`;
      const edgeVExpr = edgeVNum !== null
        ? ktDouble(edgeVNum)
        : `(${pTopExpr} + ${pBottomExpr} + ${ktDouble(s.borderWidths[0] + s.borderWidths[2])})`;

      const resolveOuter = (len: ParsedLength | null, horiz: boolean): { expr: string | null; num: number | null } => {
        if (!len) return { expr: null, num: null };
        const st = resolveStaticOuterSize(s, len, horiz ? stW : stH, stW, horiz);
        if (st !== null) return { expr: ktDouble(st), num: st };
        const raw = ktResolveLenDouble(len, horiz ? pW : pH);
        if (raw === null) return { expr: null, num: null };
        const edge = horiz ? edgeHExpr : edgeVExpr;
        return {
          expr: `(${raw}).kilnOuter(${s.boxSizing === "content-box"}, ${edge})`,
          num: null,
        };
      };

      const rawMinW = resolveOuter(s.minWidth, true);
      const rawMaxW = resolveOuter(s.maxWidth, true);
      const effMinWNum = rawMinW.num !== null && edgeHNum !== null ? Math.max(rawMinW.num, edgeHNum) : null;
      const effMinWExpr = effMinWNum !== null ? ktDouble(effMinWNum) : rawMinW.expr ? `(${rawMinW.expr})?.let { kotlin.math.max(it, ${edgeHExpr}) }` : null;
      const effMaxWNum = rawMaxW.num !== null && (effMinWNum !== null || edgeHNum !== null)
        ? Math.max(rawMaxW.num, effMinWNum ?? edgeHNum!)
        : null;
      const effMaxWExpr = effMaxWNum !== null ? ktDouble(effMaxWNum)
        : rawMaxW.expr ? `(${rawMaxW.expr})?.let { kotlin.math.max(it, (${effMinWExpr ?? edgeHExpr}) ?: ${edgeHExpr}) }` : null;

      const rawMinH = resolveOuter(s.minHeight, false);
      const rawMaxH = resolveOuter(s.maxHeight, false);
      const effMinHNum = rawMinH.num !== null && edgeVNum !== null ? Math.max(rawMinH.num, edgeVNum) : null;
      const effMinHExpr = effMinHNum !== null ? ktDouble(effMinHNum) : rawMinH.expr ? `(${rawMinH.expr})?.let { kotlin.math.max(it, ${edgeVExpr}) }` : null;
      const effMaxHNum = rawMaxH.num !== null && (effMinHNum !== null || edgeVNum !== null)
        ? Math.max(rawMaxH.num, effMinHNum ?? edgeVNum!)
        : null;
      const effMaxHExpr = effMaxHNum !== null ? ktDouble(effMaxHNum)
        : rawMaxH.expr ? `(${rawMaxH.expr})?.let { kotlin.math.max(it, (${effMinHExpr ?? edgeVExpr}) ?: ${edgeVExpr}) }` : null;

      let wObj = resolveOuter(s.width, true);
      let hObj = resolveOuter(s.height, false);

      // Clamp resolvedW/H against effMin/effMax
      const clampObj = (
        obj: { expr: string | null; num: number | null },
        mnNum: number | null, mnExpr: string | null,
        mxNum: number | null, mxExpr: string | null,
        edgeN: number | null, edgeE: string,
      ) => {
        if (obj.expr === null) return obj;
        if (obj.num !== null && (mnExpr === null || mnNum !== null) && (mxExpr === null || mxNum !== null) && edgeN !== null) {
          let v = obj.num;
          v = Math.max(v, mnNum ?? edgeN);
          if (mxNum !== null) v = Math.min(v, mxNum);
          return { expr: ktDouble(v), num: v };
        }
        return { expr: `(${obj.expr}).kilnClamp(${mnExpr ?? "null"}, ${mxExpr ?? "null"}, ${edgeE})`, num: null };
      };
      wObj = clampObj(wObj, effMinWNum, effMinWExpr, effMaxWNum, effMaxWExpr, edgeHNum, edgeHExpr);
      hObj = clampObj(hObj, effMinHNum, effMinHExpr, effMaxHNum, effMaxHExpr, edgeVNum, edgeVExpr);

      // Aspect ratio when one axis is known
      if (s.aspectRatio !== null) {
        if (wObj.expr !== null && hObj.expr === null) {
          if (wObj.num !== null && edgeHNum !== null && edgeVNum !== null) {
            const innerW = s.boxSizing === "border-box" ? wObj.num : Math.max(0, wObj.num - edgeHNum);
            const rawH = innerW / s.aspectRatio;
            const h = s.boxSizing === "border-box" ? Math.max(rawH, edgeVNum) : Math.max(0, rawH) + edgeVNum;
            hObj = clampObj({ expr: ktDouble(h), num: h }, effMinHNum, effMinHExpr, effMaxHNum, effMaxHExpr, edgeVNum, edgeVExpr);
          } else {
            const hExpr = `(${wObj.expr}).kilnRatio(${ktDouble(s.aspectRatio)}, false, ${s.boxSizing === "content-box"}, ${edgeVExpr}, ${edgeHExpr})`;
            hObj = clampObj({ expr: hExpr, num: null }, effMinHNum, effMinHExpr, effMaxHNum, effMaxHExpr, edgeVNum, edgeVExpr);
          }
        } else if (hObj.expr !== null && wObj.expr === null) {
          if (hObj.num !== null && edgeHNum !== null && edgeVNum !== null) {
            const innerH = s.boxSizing === "border-box" ? hObj.num : Math.max(0, hObj.num - edgeVNum);
            const rawW = innerH * s.aspectRatio;
            const w = s.boxSizing === "border-box" ? Math.max(rawW, edgeHNum) : Math.max(0, rawW) + edgeHNum;
            wObj = clampObj({ expr: ktDouble(w), num: w }, effMinWNum, effMinWExpr, effMaxWNum, effMaxWExpr, edgeHNum, edgeHExpr);
          } else {
            const wExpr = `(${hObj.expr}).kilnRatio(${ktDouble(s.aspectRatio)}, true, ${s.boxSizing === "content-box"}, ${edgeHExpr}, ${edgeVExpr})`;
            wObj = clampObj({ expr: wExpr, num: null }, effMinWNum, effMinWExpr, effMaxWNum, effMaxWExpr, edgeHNum, edgeHExpr);
          }
        }
      }

      // Margin % ALWAYS uses containing block WIDTH
      const mTop = resolveD(s.margin[0], pW, stW);
      const mRight = resolveD(s.margin[1], pW, stW);
      const mBottom = resolveD(s.margin[2], pW, stW);
      const mLeft = resolveD(s.margin[3], pW, stW);
      const mTopExpr = mTop.num !== null ? ktDouble(Math.max(0, mTop.num)) : mTop.expr ? `((${mTop.expr}) ?: 0.0).coerceAtLeast(0.0)` : "0.0";
      const mRightExpr = mRight.num !== null ? ktDouble(Math.max(0, mRight.num)) : mRight.expr ? `((${mRight.expr}) ?: 0.0).coerceAtLeast(0.0)` : "0.0";
      const mBottomExpr = mBottom.num !== null ? ktDouble(Math.max(0, mBottom.num)) : mBottom.expr ? `((${mBottom.expr}) ?: 0.0).coerceAtLeast(0.0)` : "0.0";
      const mLeftExpr = mLeft.num !== null ? ktDouble(Math.max(0, mLeft.num)) : mLeft.expr ? `((${mLeft.expr}) ?: 0.0).coerceAtLeast(0.0)` : "0.0";

      // flex-basis
      const basisRes = resolveD(s.basis, parentCtx.isRow ? pW : pH, parentCtx.isRow ? stW : stH);
      let resolvedBasisExpr: string | null = null;
      if (basisRes.expr !== null) {
        const extra = s.boxSizing === "content-box" ? (parentCtx.isRow ? edgeHExpr : edgeVExpr) : "0.0";
        const isNull = basisRes.expr.includes(".kiln");
        const b = isNull
          ? `(${basisRes.expr}).kilnOuter(${s.boxSizing === "content-box"}, ${extra})`
          : extra === "0.0" ? `(${basisRes.expr}).coerceAtLeast(0.0)` : `((${basisRes.expr}).coerceAtLeast(0.0) + ${extra})`;
        const mn = parentCtx.isRow ? effMinWExpr : effMinHExpr;
        const mx = parentCtx.isRow ? effMaxWExpr : effMaxHExpr;
        resolvedBasisExpr = (mn || mx)
          ? (isNull ? `(${b}).kilnClamp(${mn ?? "null"}, ${mx ?? "null"}, 0.0)` : `(${b}).coerceIn(${mn ?? "0.0"}, ${mx ?? "Double.POSITIVE_INFINITY"})`)
          : b;
      }

      // Own definite content-box sizes for passing down to children
      const effectiveAlign = s.alignSelf === "auto" ? parentCtx.alignItems : s.alignSelf;
      const isParentFlex = parentCtx.kind === "row" || parentCtx.kind === "column" || parentCtx.kind === "flexbox";
      let ownStaticW: number | null = null;
      let ownBasisWExpr: string | null = null;
      if (wObj.num !== null && edgeHNum !== null) {
        ownStaticW = Math.max(0, wObj.num - edgeHNum);
        ownBasisWExpr = ktDouble(ownStaticW);
      } else if (wObj.expr !== null) {
        ownBasisWExpr = `(${wObj.expr}).kilnSub(${edgeHExpr})`;
      } else if (isParentFlex && s.position !== "absolute" && !parentCtx.isRow && effectiveAlign === "stretch" && pW !== null) {
        if (stW !== null && mLeft.num !== null && mRight.num !== null && edgeHNum !== null) {
          ownStaticW = Math.max(0, stW - mLeft.num - mRight.num - edgeHNum);
          ownBasisWExpr = ktDouble(ownStaticW);
        } else {
          ownBasisWExpr = `(${pW}).kilnSub(${mLeftExpr} + ${mRightExpr} + ${edgeHExpr})`;
        }
      } else if (isRoot && s.width === null && s.display !== "inline-flex" && s.display !== "inline-block" && pW !== null) {
        if (stW !== null && edgeHNum !== null) {
          ownStaticW = Math.max(0, stW - edgeHNum);
          ownBasisWExpr = ktDouble(ownStaticW);
        } else {
          ownBasisWExpr = `(${pW}).kilnSub(${edgeHExpr})`;
        }
      }

      let ownStaticH: number | null = null;
      let ownBasisHExpr: string | null = null;
      if (hObj.num !== null && edgeVNum !== null) {
        ownStaticH = Math.max(0, hObj.num - edgeVNum);
        ownBasisHExpr = ktDouble(ownStaticH);
      } else if (hObj.expr !== null) {
        ownBasisHExpr = `(${hObj.expr}).kilnSub(${edgeVExpr})`;
      } else if (isParentFlex && s.position !== "absolute" && parentCtx.isRow && effectiveAlign === "stretch" && pH !== null) {
        if (stH !== null && mTop.num !== null && mBottom.num !== null && edgeVNum !== null) {
          ownStaticH = Math.max(0, stH - mTop.num - mBottom.num - edgeVNum);
          ownBasisHExpr = ktDouble(ownStaticH);
        } else {
          ownBasisHExpr = `(${pH}).kilnSub(${mTopExpr} + ${mBottomExpr} + ${edgeVExpr})`;
        }
      }

      return {
        pTopExpr, pRightExpr, pBottomExpr, pLeftExpr,
        edgeHExpr, edgeVExpr, edgeHNum, edgeVNum,
        effMinWExpr, effMaxWExpr, effMinHExpr, effMaxHExpr,
        resolvedWExpr: wObj.expr, resolvedWNum: wObj.num,
        resolvedHExpr: hObj.expr, resolvedHNum: hObj.num,
        resolvedBasisExpr,
        mTopExpr, mRightExpr, mBottomExpr, mLeftExpr,
        ownStaticW, ownBasisWExpr,
        ownStaticH, ownBasisHExpr,
      };
    }

    function ktMediaConditionExpr(m: MediaCondition): string {
      const val = Number.parseFloat(m.value);
      switch (m.feature) {
        case "min-width": return `(__cfg.screenWidthDp >= ${val})`;
        case "max-width": return `(__cfg.screenWidthDp <= ${val})`;
        case "min-height": return `(__cfg.screenHeightDp >= ${val})`;
        case "max-height": return `(__cfg.screenHeightDp <= ${val})`;
        case "prefers-reduced-motion":
          return m.value === "reduce" ? "__reduced" : "(!__reduced)";
        default: return "true";
      }
    }

    function emitTextValueExpr(children: UiNode[], indent: string): string {
      const flat = flattenChildren(children);
      if (flat.length === 0) return '""';
      const parts = flat.map(ch => {
        if (ch.kind === "value") {
          const e = ch.expression;
          if (e.kind === "stringLiteral") return ktStr(e.value);
          return `kilnTextValue(${writer.expression(e)})`;
        }
        return '""';
      });
      if (parts.length === 1) return parts[0];
      return `buildString { ${parts.map(p => `append(${p})`).join("; ")} }`;
    }

    /**
     * Emits a UiNode directly as stock Jetpack Compose code (`Unit`), preserving parent layout scope.
     */
    function emitNode(
      node: UiNode,
      indent: string,
      parentCtx: ParentLayoutContext,
      opts: {
        isComponentRoot?: boolean;
        rootModifierExpr?: string;
        absStretchW?: boolean | string;
        absStretchH?: boolean | string;
        absRatioWExpr?: string;
        absRatioHExpr?: string;
      } = {},
    ) {
      if (node.kind === "fragment") {
        for (const ch of node.children) emitNode(ch, indent, parentCtx);
        return;
      }
      if (node.kind === "slot") {
        line(indent, `${ktIdent(node.name)}()`, node.span);
        return;
      }
      if (node.kind === "value") {
        const expr = evalExpr(node.expression, indent);
        const textVal = `kilnTextValue(${expr})`;
        line(indent, `if (${textVal}.isNotEmpty()) BasicText(text = ${textVal}, style = kilnMergeTextStyle(TextStyle(platformStyle = KilnDefaultPlatformTextStyle), explicitColor = false, explicitSize = false))`, node.span);
        return;
      }
      if (node.kind === "callback") {
        emitNode(node.body, indent, parentCtx, opts);
        return;
      }
      if (node.kind === "conditional") {
        line(indent, "KilnScope {", node.span);
        const pad = indent + "    ";
        const test = evalExpr(node.test, pad);
        line(pad, `if (kilnUiTruthy(${test})) {`);
        emitNode(node.yes, pad + "    ", parentCtx, opts);
        line(pad, "} else {");
        emitNode(node.no, pad + "    ", parentCtx, opts);
        line(pad, "}");
        line(indent, "}");
        return;
      }

      // === Component Call ===
      if (node.category === "component") {
        const targetMod = modules.find(m => m.file === node.componentFile);
        const targetComp = targetMod?.components.find(c => c.name === node.name);
        const pkg = node.componentFile && uiPackage(node.componentFile);
        const slot = targetComp?.props.find(p => p.name === "children");
        const meta = node.componentFile ? compMeta.get(`${node.componentFile}::${node.name}`) : undefined;

        // Compute parent-scope modifier to pass to the component's `modifier` parameter!
        let callModExpr = "Modifier";
        let mainAutoBefore = false;
        let mainAutoAfter = false;
        if (meta && parentCtx.kind !== "root") {
          const s = meta.baseStyle;
          if (s.position === "absolute" && parentCtx.kind === "box") {
            const simple = trySimpleAbsoluteModifier(s, parentCtx);
            if (simple) {
              callModExpr = `Modifier${simple.mod}`;
            } else {
              emitAbsoluteWrapper(node, s, indent, parentCtx, (swExpr, shExpr, rwExpr, rhExpr) => {
                void swExpr; void shExpr; void rwExpr; void rhExpr;
                emitComponentInvoke(node, targetComp, pkg, slot, indent + "    ", "Modifier", false, false);
              });
              return;
            }
          } else {
            const dims = computeBoxDimensions(s, parentCtx, false);
            const scopeRes = buildParentScopeMod(s, parentCtx, {
              isText: meta.isText,
              isEmptyLeaf: meta.isEmptyLeaf,
              baseModExpr: "Modifier",
              basisWExpr: parentCtx.basisWExpr,
              basisHExpr: parentCtx.basisHExpr,
              resolvedWExpr: dims.resolvedWExpr,
              resolvedHExpr: dims.resolvedHExpr,
              resolvedBasisExpr: dims.resolvedBasisExpr,
              effMaxWExpr: dims.effMaxWExpr,
              effMaxHExpr: dims.effMaxHExpr,
              mLeftExpr: dims.mLeftExpr,
              mTopExpr: dims.mTopExpr,
              mRightExpr: dims.mRightExpr,
              mBottomExpr: dims.mBottomExpr,
            });
            callModExpr = scopeRes.outerMod;
            mainAutoBefore = scopeRes.mainAutoBefore;
            mainAutoAfter = scopeRes.mainAutoAfter;
          }
        }
        if (mainAutoBefore) emitMainAutoSpacer(indent, parentCtx);
        emitComponentInvoke(node, targetComp, pkg, slot, indent, callModExpr, false, false);
        if (mainAutoAfter) emitMainAutoSpacer(indent, parentCtx);
        return;
      }

      // === Control Flow ===
      if (node.category === "flow") {
        emitFlowNode(node, indent, parentCtx);
        return;
      }

      // === Primitive Tag ===
      emitPrimitiveNode(node, indent, parentCtx, opts);
    }

    function emitMainAutoSpacer(indent: string, parentCtx: ParentLayoutContext) {
      if (parentCtx.kind === "flexbox") {
        line(indent, "Spacer(Modifier.flex { grow(1f); shrink(0f); basis(0.dp) })");
      } else if (parentCtx.kind === "row" || parentCtx.kind === "column") {
        line(indent, "Spacer(Modifier.weight(1f))");
      }
    }

    function emitComponentInvoke(
      node: Extract<UiNode, { kind: "tag" }>,
      targetComp: UiComponent | undefined,
      pkg: string | undefined,
      slot: UiComponent["props"][number] | undefined,
      indent: string,
      modifierExpr: string,
      _absStretchW: boolean,
      _absStretchH: boolean,
    ) {
      const args: string[] = [];
      for (const [name, attr] of Object.entries(node.attributes)) {
        if (attr.kind === "value") {
          args.push(`${ktIdent(name)} = ${writer.expression(attr.expression)}`);
        }
      }
      if (modifierExpr !== "Modifier") {
        args.push(`modifier = ${modifierExpr}`);
      }
      const qualified = pkg ? `${pkg}.Ui_${identifier(node.name)}` : `Ui_${identifier(node.name)}`;
      if (slot && node.children.length > 0) {
        line(indent, `${qualified}(`, node.span);
        for (const arg of args) line(indent + "    ", `${arg},`);
        line(indent + "    ", "children = {");
        for (const ch of node.children) emitNode(ch, indent + "        ", defaultRootContext());
        line(indent + "    ", "},");
        line(indent, ")");
      } else if (args.length === 0) {
        line(indent, `${qualified}()`, node.span);
      } else {
        line(indent, `${qualified}(`, node.span);
        for (const arg of args) line(indent + "    ", `${arg},`);
        line(indent, ")");
      }
    }

    function emitFlowNode(
      node: Extract<UiNode, { kind: "tag" }>,
      indent: string,
      parentCtx: ParentLayoutContext,
    ) {
      const emitFallback = (attr: UiValue | undefined, pad: string) => {
        if (attr?.kind === "node") emitNode(attr.node, pad, parentCtx);
        else if (attr?.kind === "value") {
          const e = evalExpr(attr.expression, pad);
          line(pad, `BasicText(text = kilnTextValue(${e}), style = kilnMergeTextStyle(TextStyle(platformStyle = KilnDefaultPlatformTextStyle), explicitColor = false, explicitSize = false))`);
        }
      };
      const emitBody = (children: UiNode[], values: string[], pad: string) => {
        const cb = children.length === 1 && children[0].kind === "callback" ? children[0] : undefined;
        if (!cb) {
          for (const ch of children) emitNode(ch, pad, parentCtx);
          return;
        }
        cb.parameters.forEach((param, index) => line(pad, `val ${ktIdent(param.name)} = ${values[index] ?? "null"}`, param.span));
        runSetup(cb.setup, pad);
        emitNode(cb.body, pad, parentCtx);
      };

      // Compute max exitDurationMs if any direct child uses :leaving
      let exitDurationMs = 0;
      if (node.name === "Show") {
        const flat = node.children.length === 1 && node.children[0].kind === "callback"
          ? flattenChildren([node.children[0].body])
          : flattenChildren(node.children);
        for (const ch of flat) {
          if (ch.kind === "tag" && ch.category === "primitive") {
            const cls = collectClassScoped(ch.attributes.class, css);
            const an = analyzeElementStyles(css, ownSheets, keyframes, ch.name, cls.allScoped, cls.baseScoped);
            exitDurationMs = Math.max(exitDurationMs, an.exitDurationMs);
          }
        }
      }

      line(indent, "KilnScope {", node.span);
      const pad = indent + "    ";

      if (node.name === "Show" || node.name === "Match") {
        const when = readAttr(node, "when", "false", pad);
        const keyed = node.attributes.keyed?.kind === "value" &&
          node.attributes.keyed.expression.kind === "booleanLiteral" &&
          node.attributes.keyed.expression.value;
        if (node.name === "Show" && exitDurationMs > 0 && !keyed) {
          line(pad, `KilnShowPresence(visible = kilnUiTruthy(${when}), exitDurationMs = ${Math.round(exitDurationMs)}L, fallback = {`);
          emitFallback(node.attributes.fallback, pad + "    ");
          line(pad, "}) {");
          emitBody(node.children, [`{ requireNotNull(${when}) }`], pad + "    ");
          line(pad, "}");
        } else {
          line(pad, `if (kilnUiTruthy(${when})) {`);
          if (keyed) line(pad + "    ", `key(kilnUiIdentity(${when})) {`);
          const childPad = keyed ? pad + "        " : pad + "    ";
          emitBody(node.children, [keyed ? `requireNotNull(${when})` : `{ requireNotNull(${when}) }`], childPad);
          if (keyed) line(pad + "    ", "}");
          if (node.attributes.fallback) {
            line(pad, "} else {");
            emitFallback(node.attributes.fallback, pad + "    ");
          }
          line(pad, "}");
        }
      } else if (node.name === "Switch") {
        const matches = node.children.filter((m): m is Extract<UiNode, { kind: "tag" }> => m.kind === "tag" && m.name === "Match");
        let opened = false;
        for (const [idx, m] of matches.entries()) {
          const cond = m.attributes.when;
          if (cond?.kind !== "value") continue;
          const condExpr = writer.expression(cond.expression);
          line(pad, `${opened ? "} else if" : "if"} (kilnUiTruthy(${condExpr})) {`, m.span);
          line(pad + "    ", `key(${idx}) {`);
          emitBody(m.children, [], pad + "        ");
          line(pad + "    ", "}");
          opened = true;
        }
        if (opened) {
          if (node.attributes.fallback) {
            line(pad, "} else {");
            emitFallback(node.attributes.fallback, pad + "    ");
          }
          line(pad, "}");
        } else {
          emitFallback(node.attributes.fallback, pad);
        }
      } else if (node.name === "Loading") {
        const whenLoading = readAttr(node, "when", "false", pad);
        const keepPrevious = readAttr(node, "keepPrevious", "true", pad);
        line(pad, `KilnLoading(whenLoading = kilnUiTruthy(${whenLoading}), keepPrevious = kilnUiTruthy(${keepPrevious}), fallback = {`);
        emitFallback(node.attributes.fallback, pad + "    ");
        line(pad, "}, content = {");
        for (const ch of node.children) emitNode(ch, pad + "    ", parentCtx);
        line(pad, "})");
      } else if (node.name === "Errored") {
        const errorProp = readAttr(node, "error", "null", pad);
        const onReset = readAttr(node, "onReset", "null", pad);
        const fbAttr = node.attributes.fallback;
        line(pad, `KilnErrored(error = ${errorProp}, onReset = ${onReset}, fallback = { __err, __reset ->`);
        if (fbAttr?.kind === "node" && fbAttr.node.kind === "callback") {
          const cb = fbAttr.node;
          cb.parameters.forEach((param, index) => line(pad + "    ", `val ${ktIdent(param.name)} = ${index === 0 ? "__err" : "__reset"}`, param.span));
          runSetup(cb.setup, pad + "    ");
          emitNode(cb.body, pad + "    ", parentCtx);
        } else {
          emitFallback(fbAttr, pad + "    ");
        }
        line(pad, "}, content = {");
        for (const ch of node.children) emitNode(ch, pad + "    ", parentCtx);
        line(pad, "})");
      } else {
        // For
        const each = readAttr(node, "each", "emptyList<Nothing>()", pad);
        const keyAttr = node.attributes.keyed;
        const mode = keyAttr?.kind === "value" ? keyAttr.expression : undefined;
        const positional = mode?.kind === "booleanLiteral" && mode.value === false;
        const selector = mode?.kind === "arrowFn" ? evalExpr(mode, pad) : undefined;
        const keyExpr = positional ? "__index" : selector ? `${selector}(__item)` : "kilnUiIdentity(__item)";
        line(pad, `KilnFor(items = ${each}, selector = { __item, __index -> ${keyExpr} }, fallback = {`);
        emitFallback(node.attributes.fallback, pad + "    ");
        line(pad, "}) { __item, __index ->");
        emitBody(node.children, [positional || selector ? "__item" : "__item()", positional ? "__index()" : "__index"], pad + "    ");
        line(pad, "}");
      }

      line(indent, "}");
    }

    function emitAbsoluteWrapper(
      node: Extract<UiNode, { kind: "tag" }>,
      s: ResolvedElementStyle,
      indent: string,
      parentCtx: ParentLayoutContext,
      renderInner: (stretchWExpr: string, stretchHExpr: string, ratioWExpr: string, ratioHExpr: string) => void,
    ) {
      const pW = parentCtx.basisWExpr;
      const pH = parentCtx.basisHExpr;
      const left = ktResolveLenDouble(s.inset[3], pW);
      const top = ktResolveLenDouble(s.inset[0], pH);
      const right = ktResolveLenDouble(s.inset[1], pW);
      const bottom = ktResolveLenDouble(s.inset[2], pH);
      const explicitW = ktResolveLenDouble(s.width, pW);
      const explicitH = ktResolveLenDouble(s.height, pH);
      const args: string[] = [];
      if (left !== null) args.push(`left = ${left}`);
      if (top !== null) args.push(`top = ${top}`);
      if (right !== null) args.push(`right = ${right}`);
      if (bottom !== null) args.push(`bottom = ${bottom}`);
      if (parentCtx.parentBorder[3] !== 0) args.push(`parentBorderLeft = ${ktDouble(parentCtx.parentBorder[3])}`);
      if (parentCtx.parentBorder[0] !== 0) args.push(`parentBorderTop = ${ktDouble(parentCtx.parentBorder[0])}`);
      if (parentCtx.parentBorder[1] !== 0) args.push(`parentBorderRight = ${ktDouble(parentCtx.parentBorder[1])}`);
      if (parentCtx.parentBorder[2] !== 0) args.push(`parentBorderBottom = ${ktDouble(parentCtx.parentBorder[2])}`);
      if (parentCtx.parentPad[3] !== 0) args.push(`parentPadLeft = ${ktDouble(parentCtx.parentPad[3])}`);
      if (parentCtx.parentPad[0] !== 0) args.push(`parentPadTop = ${ktDouble(parentCtx.parentPad[0])}`);
      if (parentCtx.parentPad[1] !== 0) args.push(`parentPadRight = ${ktDouble(parentCtx.parentPad[1])}`);
      if (parentCtx.parentPad[2] !== 0) args.push(`parentPadBottom = ${ktDouble(parentCtx.parentPad[2])}`);
      if (pW !== null) args.push(`padBoxW = ${pW}`);
      if (pH !== null) args.push(`padBoxH = ${pH}`);
      if (explicitW !== null) args.push(`explicitW = ${explicitW}`);
      if (explicitH !== null) args.push(`explicitH = ${explicitH}`);
      if (s.margin[3] === null) args.push("autoMarginLeft = true");
      if (s.margin[1] === null) args.push("autoMarginRight = true");
      if (s.margin[0] === null) args.push("autoMarginTop = true");
      if (s.margin[2] === null) args.push("autoMarginBottom = true");
      if (s.alignSelf !== "auto") args.push(`alignSelf = ${ktAlignEnum(s.alignSelf)}`);
      if (parentCtx.alignItems !== "stretch") args.push(`parentAlignItems = ${ktAlignEnum(parentCtx.alignItems)}`);
      if (parentCtx.justifyContent !== "start") args.push(`parentJustify = ${ktAlignEnum(parentCtx.justifyContent)}`);
      if (!parentCtx.isRow) args.push("parentIsRow = false");
      if (s.zIndex !== null) args.push(`zIndex = ${ktFloat(s.zIndex)}`);

      const swVar = next("__kiln_sw_");
      const shVar = next("__kiln_sh_");
      const ratioArg = s.aspectRatio !== null ? `, aspectRatio = ${ktDouble(s.aspectRatio)}` : "";
      line(indent, `KilnAbsoluteSlot(${args.join(", ")}${ratioArg}) { ${swVar}, ${shVar}, __kiln_rw, __kiln_rh ->`, node.span);
      renderInner(swVar, shVar, "__kiln_rw", "__kiln_rh");
      line(indent, "}");
    }

    function emitPrimitiveNode(
      node: Extract<UiNode, { kind: "tag" }>,
      indent: string,
      parentCtx: ParentLayoutContext,
      opts: {
        isComponentRoot?: boolean;
        rootModifierExpr?: string;
        absStretchW?: boolean | string;
        absStretchH?: boolean | string;
        absRatioWExpr?: string;
        absRatioHExpr?: string;
      } = {},
    ) {
      const cls = collectClassScoped(node.attributes.class, css);
      const analysis = analyzeElementStyles(css, ownSheets, keyframes, node.name, cls.allScoped, cls.baseScoped);
      const variants = allVariantCombinations(css, ownSheets, node.name, cls.baseScoped, cls.conditionals, analysis);
      const s = analysis.base;

      // Special case: FocusGroup with static `display: none` (e.g. Home.tsx zone declarations)
      if (node.name === "FocusGroup" && s.isHidden && cls.conditionals.length === 0 && analysis.mediaConditions.length === 0) {
        emitFocusGroupRegistration(node, indent);
        return;
      }

      // Special case: VirtualList -> stock LazyRow / LazyColumn via KilnVirtualList
      if (node.name === "VirtualList") {
        emitVirtualListNode(node, s, analysis, indent, parentCtx, opts);
        return;
      }

      // Handle position: absolute inside parent Box (unless component root where caller handled it)
      let absSimpleMod = "";
      let absStretchW: boolean | string = opts.absStretchW ?? false;
      let absStretchH: boolean | string = opts.absStretchH ?? false;
      if (s.position === "absolute" && parentCtx.kind === "box" && !opts.isComponentRoot) {
        const simple = trySimpleAbsoluteModifier(s, parentCtx);
        if (simple) {
          absSimpleMod = simple.mod;
          absStretchW = simple.stretchW;
          absStretchH = simple.stretchH;
        } else {
          emitAbsoluteWrapper(node, s, indent, parentCtx, (swExpr, shExpr, rwExpr, rhExpr) => {
            emitPrimitiveNode(node, indent + "    ", { ...defaultRootContext(), basisWExpr: parentCtx.basisWExpr, basisHExpr: parentCtx.basisHExpr, staticW: parentCtx.staticW, staticH: parentCtx.staticH }, {
              absStretchW: swExpr,
              absStretchH: shExpr,
              absRatioWExpr: s.aspectRatio !== null ? rwExpr : undefined,
              absRatioHExpr: s.aspectRatio !== null ? rhExpr : undefined,
            });
          });
          return;
        }
      }

      // Check whether this element has dynamic visual states / animations / media / conditional classes
      const hasDynamicVisual = cls.conditionals.length > 0 ||
        analysis.hasFocusVisible || analysis.hasFocus || analysis.hasHover || analysis.hasActive ||
        analysis.hasDisabled || analysis.hasLeaving || analysis.hasStarting ||
        analysis.mediaConditions.length > 0 ||
        analysis.transitions.length > 0 || analysis.animations.length > 0;

      // Wrap dynamic conditional-class / media elements in KilnScope if they read signals in class tests
      const wrapDynamicScope = cls.conditionals.length > 0 && !opts.isComponentRoot;
      if (wrapDynamicScope) {
        line(indent, "KilnScope {");
        indent += "    ";
      }

      // Emit state holders ONLY when actually needed by this element's CSS!
      let focusedVar: string | undefined;
      let focusVisVar: string | undefined;
      let interactionVar: string | undefined;
      let hoveredVar: string | undefined;
      let pressedVar: string | undefined;
      let leavingVar: string | undefined;
      let reducedVar: string | undefined;
      let cfgVar: string | undefined;
      const condVars: { scoped: string; varName: string }[] = [];

      for (const c of cls.conditionals) {
        const v = next("__kiln_c_");
        line(indent, `val ${v} = kilnUiTruthy(${writer.expression(c.test)})`, c.test.span);
        condVars.push({ scoped: c.scoped, varName: v });
      }
      if (analysis.hasMediaWidth || analysis.hasMediaHeight) {
        cfgVar = "__cfg";
        line(indent, "val __cfg = LocalConfiguration.current");
      }
      if (analysis.hasMediaReduced || analysis.transitions.length > 0 || analysis.animations.length > 0) {
        reducedVar = next("__kiln_red_");
        line(indent, `val ${reducedVar} = LocalKilnReducedMotion.current`);
      }
      const idAttrEarly = node.attributes.id;
      const idExprEarly = idAttrEarly?.kind === "value" ? writer.expression(idAttrEarly.expression) : "null";
      if (analysis.hasFocusVisible || analysis.hasFocus) {
        focusedVar = next("__kiln_foc_");
        line(indent, `var ${focusedVar} by remember { mutableStateOf(false) }`);
        if (analysis.hasFocusVisible) {
          focusVisVar = next("__kiln_fv_");
          line(indent, `val ${focusVisVar} = kilnIsFocusVisible(${focusedVar}, ${idExprEarly})`);
        }
      }
      if (analysis.hasHover || analysis.hasActive) {
        interactionVar = next("__kiln_int_");
        line(indent, `val ${interactionVar} = remember { MutableInteractionSource() }`);
        if (analysis.hasHover) {
          hoveredVar = next("__kiln_hov_");
          line(indent, `val ${hoveredVar} by ${interactionVar}.collectIsHoveredAsState()`);
        }
        if (analysis.hasActive) {
          pressedVar = next("__kiln_act_");
          line(indent, `val ${pressedVar} by ${interactionVar}.collectIsPressedAsState()`);
        }
      }
      if (analysis.hasLeaving) {
        leavingVar = next("__kiln_lv_");
        line(indent, `val ${leavingVar} = LocalKilnLeaving.current`);
      }

      // Precompute dynamic variant targets for transitions (width, height, scale, opacity, background-color)
      const activeTargetStyle = (extraStates: string[], extraCls: string[]): ResolvedElementStyle =>
        resolveVariant(css, ownSheets, node.name, [...cls.baseScoped, ...extraCls], { states: extraStates });

      const fvStyle = analysis.hasFocusVisible ? activeTargetStyle(["focus-visible"], []) : null;
      const focStyle = analysis.hasFocus ? activeTargetStyle(["focus"], []) : null;
      const condAltStyle = condVars.length === 1 ? activeTargetStyle([], [condVars[0].scoped]) : null;
      const leavingStyle = analysis.hasLeaving ? resolveVariant(css, ownSheets, node.name, cls.baseScoped, { leaving: true }) : null;

      // Animations: transitions & infinite @keyframes
      let animOpacityExpr: string | undefined;
      let animScaleExpr: string | undefined;
      let animTxExpr: string | undefined;
      let animTyExpr: string | undefined;
      let animRotExpr: string | undefined;
      let animBgColorExpr: string | undefined;
      let animWidthExpr: string | undefined;
      let animHeightExpr: string | undefined;

      for (const tr of analysis.transitions) {
        const dur = Math.round(tr.durationMs);
        const del = Math.round(tr.delayMs);
        const easing = ktEasing(tr.easing);
        if (dur <= 0) continue;

        if (tr.property === "opacity") {
          const baseOp = s.opacity;
          const startOp = analysis.starting ? analysis.starting.opacity : undefined;
          let targetExpr = ktFloat(baseOp);
          if (leavingVar && leavingStyle && leavingStyle.opacity !== baseOp) {
            targetExpr = `if (${leavingVar}) ${ktFloat(leavingStyle.opacity)} else ${targetExpr}`;
          }
          if (focusVisVar && fvStyle && fvStyle.opacity !== baseOp) {
            targetExpr = `if (${focusVisVar}) ${ktFloat(fvStyle.opacity)} else ${targetExpr}`;
          }
          if (targetExpr !== ktFloat(baseOp) || startOp !== undefined) {
            const v = next("__kiln_op_");
            const startArg = startOp !== undefined ? `, startingValue = ${ktFloat(startOp)}` : "";
            line(indent, `val ${v} = rememberKilnFloatTransition(targetValue = ${targetExpr}, durationMs = ${dur}, delayMs = ${del}, easing = ${easing}${startArg}, reducedMotion = ${reducedVar ?? "false"})`);
            animOpacityExpr = `${v}.value`;
          }
        } else if (tr.property === "transform") {
          const baseSc = s.transform.find(t => t.kind === "scale")?.sx ?? 1;
          const fvSc = fvStyle?.transform.find(t => t.kind === "scale")?.sx ?? baseSc;
          const focSc = focStyle?.transform.find(t => t.kind === "scale")?.sx ?? baseSc;
          let targetSc = ktFloat(baseSc);
          if (focusVisVar && fvSc !== baseSc) targetSc = `if (${focusVisVar}) ${ktFloat(fvSc)} else ${targetSc}`;
          else if (focusedVar && focSc !== baseSc) targetSc = `if (${focusedVar}) ${ktFloat(focSc)} else ${targetSc}`;
          if (targetSc !== ktFloat(baseSc)) {
            const v = next("__kiln_sc_");
            line(indent, `val ${v} = rememberKilnFloatTransition(targetValue = ${targetSc}, durationMs = ${dur}, delayMs = ${del}, easing = ${easing}, reducedMotion = ${reducedVar ?? "false"})`);
            animScaleExpr = `${v}.value`;
          }
        } else if (tr.property === "width" && s.width?.percent === null) {
          const baseW = s.width.dp;
          const altW = condAltStyle?.width?.percent === null ? condAltStyle.width.dp : fvStyle?.width?.percent === null ? fvStyle.width.dp : baseW;
          let targetW = ktDp(baseW);
          if (condVars.length === 1 && altW !== baseW) {
            targetW = `if (${condVars[0].varName}) ${ktDp(altW)} else ${ktDp(baseW)}`;
          } else if (focusVisVar && fvStyle?.width?.percent === null && fvStyle.width.dp !== baseW) {
            targetW = `if (${focusVisVar}) ${ktDp(fvStyle.width.dp)} else ${ktDp(baseW)}`;
          }
          if (targetW !== ktDp(baseW)) {
            const v = next("__kiln_w_");
            line(indent, `val ${v} = rememberKilnDpTransition(targetValue = ${targetW}, durationMs = ${dur}, delayMs = ${del}, easing = ${easing}, reducedMotion = ${reducedVar ?? "false"})`);
            animWidthExpr = `${v}.value`;
          }
        } else if (tr.property === "height" && s.height?.percent === null) {
          const baseH = s.height.dp;
          const altH = condAltStyle?.height?.percent === null ? condAltStyle.height.dp : baseH;
          if (condVars.length === 1 && altH !== baseH) {
            const v = next("__kiln_h_");
            line(indent, `val ${v} = rememberKilnDpTransition(targetValue = if (${condVars[0].varName}) ${ktDp(altH)} else ${ktDp(baseH)}, durationMs = ${dur}, delayMs = ${del}, easing = ${easing}, reducedMotion = ${reducedVar ?? "false"})`);
            animHeightExpr = `${v}.value`;
          }
        } else if (tr.property === "background-color" && s.backgroundColor) {
          const baseC = s.backgroundColor.kt;
          const fvC = fvStyle?.backgroundColor?.kt;
          if (focusVisVar && fvC && fvC !== baseC) {
            const v = next("__kiln_bg_");
            line(indent, `val ${v} = rememberKilnColorTransition(targetValue = if (${focusVisVar}) ${fvC} else ${baseC}, durationMs = ${dur}, delayMs = ${del}, easing = ${easing}, reducedMotion = ${reducedVar ?? "false"})`);
            animBgColorExpr = `${v}.value`;
          }
        }
      }

      // Infinite @keyframes (e.g. shimmer background-color or pulse opacity)
      for (const anim of analysis.animations) {
        if (anim.iterations !== "infinite" || anim.durationMs <= 0) continue;
        const kf = keyframes.find(k => k.scoped === anim.name || k.name === anim.name);
        if (!kf) continue;
        const bgStops = kf.frames
          .map(f => ({ off: f.offset > 1 ? f.offset / 100 : f.offset, c: parseColor(f.declarations["background-color"]?.css)?.kt }))
          .filter((x): x is { off: number; c: string } => Boolean(x.c));
        if (bgStops.length >= 2) {
          const v = next("__kiln_kfbg_");
          const stopArgs = bgStops.map(st => `${ktFloat(st.off)} to ${st.c}`).join(", ");
          const fallback = s.backgroundColor?.kt ?? bgStops[0].c;
          line(indent, `val ${v} = rememberKilnInfiniteColorKeyframes(durationMs = ${Math.round(anim.durationMs)}, easing = ${ktEasing(anim.easing)}, reduced = ${reducedVar ?? "false"}, fallback = ${fallback}, ${stopArgs})`);
          animBgColorExpr = `${v}.value`;
        }
        const opStops = kf.frames
          .map(f => ({ off: f.offset > 1 ? f.offset / 100 : f.offset, o: f.declarations.opacity ? Number.parseFloat(f.declarations.opacity.css) : NaN }))
          .filter(x => Number.isFinite(x.o));
        if (opStops.length >= 2) {
          const v = next("__kiln_kfop_");
          const stopArgs = opStops.map(st => `${ktFloat(st.off)} to ${ktFloat(st.o)}`).join(", ");
          line(indent, `val ${v} = rememberKilnInfiniteFloatKeyframes(durationMs = ${Math.round(anim.durationMs)}, easing = ${ktEasing(anim.easing)}, reduced = ${reducedVar ?? "false"}, fallback = ${ktFloat(s.opacity)}, ${stopArgs})`);
          animOpacityExpr = `${v}.value`;
        }
      }

      // Compute layout dimensions & parent-scope modifier
      const isRoot = parentCtx.kind === "root" && !opts.isComponentRoot;
      const dims = computeBoxDimensions(s, parentCtx, isRoot);

      // Check if wrapping FlexBox needs density for pixel-flooring %/calc basis
      const needsDensity = parentCtx.kind === "flexbox" && parentCtx.wraps &&
        ((s.basis?.percent != null) || (parentCtx.isRow ? s.width?.percent != null : s.height?.percent != null));
      let densityExpr: string | undefined;
      if (needsDensity) {
        densityExpr = next("__kiln_den_");
        line(indent, `val ${densityExpr} = LocalDensity.current.density`);
      }

      const startModExpr = opts.isComponentRoot && opts.rootModifierExpr
        ? opts.rootModifierExpr
        : absSimpleMod ? `Modifier${absSimpleMod}` : "Modifier";

      const scopeRes = (opts.isComponentRoot || s.position === "absolute")
        ? {
            outerMod: startModExpr,
            needsInnerClampBox: false,
            mainHandledByParent: false,
            crossStretchViaModifier: false,
            mainAutoBefore: false,
            mainAutoAfter: false,
          }
        : buildParentScopeMod(s, parentCtx, {
            isText: node.name === "Text",
            isEmptyLeaf: node.children.length === 0 && node.name !== "Text" && node.name !== "Image" && node.name !== "Input",
            baseModExpr: startModExpr,
            basisWExpr: parentCtx.basisWExpr,
            basisHExpr: parentCtx.basisHExpr,
            resolvedWExpr: dims.resolvedWExpr,
            resolvedHExpr: dims.resolvedHExpr,
            resolvedBasisExpr: dims.resolvedBasisExpr,
            effMaxWExpr: dims.effMaxWExpr,
            effMaxHExpr: dims.effMaxHExpr,
            mLeftExpr: dims.mLeftExpr,
            mTopExpr: dims.mTopExpr,
            mRightExpr: dims.mRightExpr,
            mBottomExpr: dims.mBottomExpr,
            densityExpr,
          });

      if (scopeRes.mainAutoBefore) emitMainAutoSpacer(indent, parentCtx);

      // FocusGroup registration (visible FocusGroup) & ModalOverlay effect
      if (node.name === "FocusGroup") emitFocusGroupRegistration(node, indent);
      if (node.name === "Overlay" && node.attributes.modal) {
        const idExpr = readAttr(node, "id", "null", indent);
        const modalExpr = readAttr(node, "modal", "false", indent);
        line(indent, `KilnModalOverlayEffect(id = ${idExpr}, modal = kilnUiTruthy(${modalExpr}))`);
      }

      // Build border-box size + paint + interaction modifier chain
      let boxMod = scopeRes.needsInnerClampBox ? "Modifier" : scopeRes.outerMod;

      // Focus zIndex bump (e.g. .card:focus-visible { z-index: 2 })
      if (focusVisVar && fvStyle && fvStyle.zIndex !== null && fvStyle.zIndex !== s.zIndex) {
        boxMod += `.then(if (${focusVisVar}) Modifier.zIndex(${ktFloat(fvStyle.zIndex)}) else Modifier)`;
      }

      if (scopeRes.needsInnerClampBox) {
        if (parentCtx.isRow && dims.effMaxWExpr) {
          boxMod += `.widthIn(min = ${dims.effMinWExpr ? `(${dims.effMinWExpr}).dp` : "Dp.Unspecified"}, max = (${dims.effMaxWExpr}).dp).fillMaxWidth()`;
        } else if (!parentCtx.isRow && dims.effMaxHExpr) {
          boxMod += `.heightIn(min = ${dims.effMinHExpr ? `(${dims.effMinHExpr}).dp` : "Dp.Unspecified"}, max = (${dims.effMaxHExpr}).dp).fillMaxHeight()`;
        }
        if (parentCtx.isRow && dims.effMaxHExpr && dims.resolvedHExpr === null) {
          boxMod += `.heightIn(min = ${dims.effMinHExpr ? `(${dims.effMinHExpr}).dp` : "Dp.Unspecified"}, max = (${dims.effMaxHExpr}).dp).fillMaxHeight()`;
        } else if (!parentCtx.isRow && dims.effMaxWExpr && dims.resolvedWExpr === null) {
          boxMod += `.widthIn(min = ${dims.effMinWExpr ? `(${dims.effMinWExpr}).dp` : "Dp.Unspecified"}, max = (${dims.effMaxWExpr}).dp).fillMaxWidth()`;
        }
      }

      // Width & height (respecting animated width/height, conditional class width/height, and parent-handled main)
      const parentIsRow = parentCtx.isRow;
      if (animWidthExpr) {
        boxMod += `.width(${animWidthExpr})`;
      } else if (!(scopeRes.mainHandledByParent && parentIsRow) && !(scopeRes.needsInnerClampBox && parentIsRow && dims.effMaxWExpr)) {
        const wForMain = (parentIsRow && s.basis !== null) ? dims.resolvedBasisExpr : dims.resolvedWExpr;
        if (condVars.length === 1 && condAltStyle?.width?.percent === null && s.width?.percent === null && condAltStyle.width.dp !== s.width.dp) {
          boxMod += `.width(if (${condVars[0].varName}) ${ktDp(condAltStyle.width.dp)} else ${ktDp(s.width.dp)})`;
        } else if (wForMain !== null) {
          const isNull = wForMain.includes(".kiln");
          const useFloor = densityExpr && parentIsRow && ((s.basis?.percent != null) || (s.width?.percent != null));
          if (isNull) {
            boxMod += useFloor
              ? `.let { __m -> (${wForMain})?.let { __m.width(kilnFloorPxDp(it, ${densityExpr})) } ?: __m }`
              : `.let { __m -> (${wForMain})?.let { __m.width(it.dp) } ?: __m }`;
          } else if (useFloor) {
            boxMod += `.width(kilnFloorPxDp(${wForMain}, ${densityExpr}))`;
          } else {
            boxMod += `.width((${wForMain}).dp)`;
          }
        } else if (opts.absRatioWExpr) {
          boxMod += `.let { __m -> ${opts.absRatioWExpr}?.let { __m.width(it.dp) } ?: if (${typeof absStretchW === "string" ? absStretchW : String(absStretchW)}) __m.fillMaxWidth() else __m }`;
        } else if (absStretchW === true) {
          if (!boxMod.includes(".matchParentSize()") && !boxMod.includes(".fillMaxWidth()")) boxMod += ".fillMaxWidth()";
        } else if (typeof absStretchW === "string") {
          boxMod += `.let { __m -> if (${absStretchW}) __m.fillMaxWidth() else __m }`;
        } else if (scopeRes.crossStretchViaModifier && !parentIsRow) {
          if (dims.effMinWExpr || dims.effMaxWExpr) {
            boxMod += `.widthIn(min = ${dims.effMinWExpr ? `(${dims.effMinWExpr}).dp` : "Dp.Unspecified"}, max = ${dims.effMaxWExpr ? `(${dims.effMaxWExpr}).dp` : "Dp.Unspecified"})`;
          }
          boxMod += ".fillMaxWidth()";
        } else if (isRoot && s.width === null && s.display !== "inline-flex" && s.display !== "inline-block" && node.name !== "Text") {
          boxMod += ".fillMaxWidth()";
        }
      }

      if (animHeightExpr) {
        boxMod += `.height(${animHeightExpr})`;
      } else if (!(scopeRes.mainHandledByParent && !parentIsRow) && !(scopeRes.needsInnerClampBox && !parentIsRow && dims.effMaxHExpr)) {
        const hForMain = (!parentIsRow && s.basis !== null) ? dims.resolvedBasisExpr : dims.resolvedHExpr;
        if (condVars.length === 1 && condAltStyle?.height?.percent === null && s.height?.percent === null && condAltStyle.height.dp !== s.height.dp) {
          boxMod += `.height(if (${condVars[0].varName}) ${ktDp(condAltStyle.height.dp)} else ${ktDp(s.height.dp)})`;
        } else if (hForMain !== null) {
          const isNull = hForMain.includes(".kiln");
          const useFloor = densityExpr && !parentIsRow && ((s.basis?.percent != null) || (s.height?.percent != null));
          if (isNull) {
            boxMod += useFloor
              ? `.let { __m -> (${hForMain})?.let { __m.height(kilnFloorPxDp(it, ${densityExpr})) } ?: __m }`
              : `.let { __m -> (${hForMain})?.let { __m.height(it.dp) } ?: __m }`;
          } else if (useFloor) {
            boxMod += `.height(kilnFloorPxDp(${hForMain}, ${densityExpr}))`;
          } else {
            boxMod += `.height((${hForMain}).dp)`;
          }
        } else if (opts.absRatioHExpr) {
          boxMod += `.let { __m -> ${opts.absRatioHExpr}?.let { __m.height(it.dp) } ?: if (${typeof absStretchH === "string" ? absStretchH : String(absStretchH)}) __m.fillMaxHeight() else __m }`;
        } else if (absStretchH === true) {
          if (!boxMod.includes(".matchParentSize()") && !boxMod.includes(".fillMaxHeight()")) boxMod += ".fillMaxHeight()";
        } else if (typeof absStretchH === "string") {
          boxMod += `.let { __m -> if (${absStretchH}) __m.fillMaxHeight() else __m }`;
        } else if (scopeRes.crossStretchViaModifier && parentIsRow) {
          if (dims.effMinHExpr || dims.effMaxHExpr) {
            boxMod += `.heightIn(min = ${dims.effMinHExpr ? `(${dims.effMinHExpr}).dp` : "Dp.Unspecified"}, max = ${dims.effMaxHExpr ? `(${dims.effMaxHExpr}).dp` : "Dp.Unspecified"})`;
          }
          boxMod += ".fillMaxHeight()";
        }
      }

      if (dims.effMinWExpr || dims.effMaxWExpr) {
        const mnDp = dims.effMinWExpr ? `(${dims.effMinWExpr})?.dp ?: Dp.Unspecified` : "Dp.Unspecified";
        const mxDp = dims.effMaxWExpr ? `(${dims.effMaxWExpr})?.dp ?: Dp.Unspecified` : "Dp.Unspecified";
        boxMod += `.widthIn(min = ${mnDp}, max = ${mxDp})`;
      }
      if (dims.effMinHExpr || dims.effMaxHExpr) {
        const mnDp = dims.effMinHExpr ? `(${dims.effMinHExpr})?.dp ?: Dp.Unspecified` : "Dp.Unspecified";
        const mxDp = dims.effMaxHExpr ? `(${dims.effMaxHExpr})?.dp ?: Dp.Unspecified` : "Dp.Unspecified";
        boxMod += `.heightIn(min = ${mnDp}, max = ${mxDp})`;
      }
      if (s.aspectRatio !== null && dims.resolvedWExpr === null && dims.resolvedHExpr === null && !opts.absRatioWExpr && !opts.absRatioHExpr) {
        boxMod += `.aspectRatio(${ktFloat(s.aspectRatio)})`;
      }

      // Paint chain (base + focus-visible in exact CSS paint order: dropShadow -> bg -> innerShadow -> clip -> border)
      boxMod += ktPaintModifiers(s, {
        animatedOpacityExpr: animOpacityExpr,
        animatedScaleExpr: animScaleExpr,
        animatedTxExpr: animTxExpr,
        animatedTyExpr: animTyExpr,
        animatedRotExpr: animRotExpr,
        animatedBgColorExpr: animBgColorExpr,
        isImage: node.name === "Image",
        focusVisibleVar: focusVisVar,
        focusStyle: fvStyle,
      });

      // Attributes: id (testTag), title (evaluated ONCE with exact source span!), heading, FocusGroup, Overlay, Button
      const idAttr = node.attributes.id;
      const idExpr = idAttr?.kind === "value" ? evalExpr(idAttr.expression, indent) : null;
      const titleAttr = node.attributes.title;
      const titleExprVal = titleAttr?.kind === "value" ? evalExpr(titleAttr.expression, indent) : null;
      if (node.name === "Button") {
        const disabledExpr = readAttr(node, "disabled", "false", indent);
        const refExpr = readAttr(node, "ref", "null", indent);
        const onFocusExpr = readAttr(node, "onFocus", "null", indent);
        const onBlurExpr = readAttr(node, "onBlur", "null", indent);
        let onClickExpr = "null";
        const clickAttr = node.attributes.onClick;
        if (clickAttr?.kind === "value") {
          const expr = clickAttr.expression;
          if (expr.type.kind === "function" && expr.type.async) {
            const cb = next("__kiln_async_");
            const fnExpr = writer.expression(expr);
            const handler = expr.kind === "arrowFn" ? fnExpr : `{ signal -> ${fnExpr}(${expr.type.params.length ? "signal" : ""}) }`;
            const body = expr.type.params.length ? handler : `{ _ -> val invoke: suspend () -> Unit = ${handler}; invoke() }`;
            line(indent, `val ${cb} = kilnUiAsyncHandler(${body})`, expr.span);
            onClickExpr = cb;
          } else {
            onClickExpr = writer.expression(expr);
          }
        }
        const btnArgs: string[] = [];
        if (idExpr) btnArgs.push(`id = ${idExpr}`);
        if (disabledExpr !== "false") btnArgs.push(`disabled = kilnUiTruthy(${disabledExpr})`);
        if (titleExprVal) btnArgs.push(`title = ${titleExprVal}`);
        if (refExpr !== "null") btnArgs.push(`ref = ${refExpr}`);
        if (interactionVar) btnArgs.push(`interactionSource = ${interactionVar}`);
        if (focusedVar) btnArgs.push(`onFocusChange = { ${focusedVar} = it }`);
        if (onFocusExpr !== "null") btnArgs.push(`onFocus = ${onFocusExpr}`);
        if (onBlurExpr !== "null") btnArgs.push(`onBlur = ${onBlurExpr}`);
        if (onClickExpr !== "null") btnArgs.push(`onClick = ${onClickExpr}`);
        boxMod += `.kilnButton(${btnArgs.join(", ")})`;
      } else {
        if (idExpr && node.name !== "Input") boxMod += `.testTag(${idExpr})`;
        if (titleExprVal) {
          boxMod += `.semantics { contentDescription = ${titleExprVal} }`;
        }
        if (node.name === "Text" && node.attributes.heading) {
          boxMod += ".semantics { heading() }";
        }
        if (node.name === "FocusGroup") {
          boxMod += ".kilnFocusGroup()";
        }
        if (node.name === "Overlay" && node.attributes.modal) {
          boxMod += ".kilnFocusGroup().clickable(remember { MutableInteractionSource() }, null) {}";
        }
      }

      // Hoist pure static modifiers!
      const isPureStaticMod = !hasDynamicVisual &&
        !opts.isComponentRoot &&
        !boxMod.includes("kilnButton") &&
        !boxMod.includes("testTag(") &&
        !boxMod.includes("semantics {") &&
        !boxMod.includes("remember") &&
        !boxMod.includes("__kiln_") &&
        !boxMod.includes("__bwc") &&
        !boxMod.includes("weight(") &&
        !boxMod.includes(".align(") &&
        !boxMod.includes(".alignByBaseline(") &&
        !boxMod.includes(".flex {") &&
        !boxMod.includes("matchParentSize(") &&
        boxMod !== "Modifier";
      if (isPureStaticMod) {
        boxMod = hoist("mod", boxMod);
      }

      // Compute padded modifier for children
      const padL = dims.pLeftExpr === "0.0" && s.borderWidths[3] === 0 ? "0.0" : `(${dims.pLeftExpr} + ${ktDouble(s.borderWidths[3])})`;
      const padT = dims.pTopExpr === "0.0" && s.borderWidths[0] === 0 ? "0.0" : `(${dims.pTopExpr} + ${ktDouble(s.borderWidths[0])})`;
      const padR = dims.pRightExpr === "0.0" && s.borderWidths[1] === 0 ? "0.0" : `(${dims.pRightExpr} + ${ktDouble(s.borderWidths[1])})`;
      const padB = dims.pBottomExpr === "0.0" && s.borderWidths[2] === 0 ? "0.0" : `(${dims.pBottomExpr} + ${ktDouble(s.borderWidths[2])})`;
      const hasInnerPad = padL !== "0.0" || padT !== "0.0" || padR !== "0.0" || padB !== "0.0";
      const padSuffix = hasInnerPad
        ? `.absolutePadding(left = (${padL}).dp, top = (${padT}).dp, right = (${padR}).dp, bottom = (${padB}).dp)`
        : "";
      const paddedMod = `${boxMod}${padSuffix}`;

      // Wrapper for needsInnerClampBox / RTL direction
      let bodyIndent = indent;
      if (scopeRes.needsInnerClampBox) {
        line(bodyIndent, `Box(modifier = ${scopeRes.outerMod}, contentAlignment = Alignment.TopStart) {`);
        bodyIndent += "    ";
      }
      if (s.layoutDirection !== null) {
        const dirVal = s.layoutDirection === "rtl" ? "ComposeLayoutDirection.Rtl" : "ComposeLayoutDirection.Ltr";
        line(bodyIndent, `CompositionLocalProvider(LocalLayoutDirection provides ${dirVal}) {`);
        bodyIndent += "    ";
      }

      // === Emit Leaf Primitives ===
      if (node.name === "Text") {
        const rawText = emitTextValueExpr(node.children, bodyIndent);
        const textVal = s.text.needsWhitespaceCollapse
          ? `kilnCollapseWhitespace(${rawText}, preLine = ${s.text.preLine}, uppercase = ${s.text.uppercase})`
          : rawText;
        const tsConst = hoist("text", ktTextStyle(s.text));
        const maxLines = s.text.nowrap ? 1 : (s.text.maxLines ?? null);
        const overflow = s.text.ellipsis ? "TextOverflow.Ellipsis" : s.text.clip ? "TextOverflow.Clip" : "TextOverflow.Visible";
        const args: string[] = [
          `text = ${textVal}`,
          `modifier = ${paddedMod}`,
          `style = kilnMergeTextStyle(${tsConst}, explicitColor = ${s.text.hasExplicitColor}, explicitSize = ${s.text.hasExplicitFontSize})`,
        ];
        if (s.text.nowrap) args.push("softWrap = false");
        if (maxLines !== null) args.push(`maxLines = ${maxLines}`);
        if (overflow !== "TextOverflow.Visible") args.push(`overflow = ${overflow}`);
        line(bodyIndent, `BasicText(${args.join(", ")})`, node.span);
      } else if (node.name === "Image") {
        const srcExpr = readAttr(node, "src", '""', bodyIndent);
        const altExpr = readAttr(node, "alt", "null", bodyIndent);
        const onLoadExpr = readAttr(node, "onLoad", "null", bodyIndent);
        const onErrorExpr = readAttr(node, "onError", "null", bodyIndent);
        const scale = s.objectFit === "cover" ? "ContentScale.Crop" : "ContentScale.Fit";
        const args = [
          `src = ${srcExpr}`,
          `alt = ${altExpr}`,
          `contentScale = ${scale}`,
          `modifier = ${paddedMod}`,
        ];
        if (onLoadExpr !== "null") args.push(`onLoad = ${onLoadExpr}`);
        if (onErrorExpr !== "null") args.push(`onError = ${onErrorExpr}`);
        line(bodyIndent, `KilnImageContent(${args.join(", ")})`, node.span);
      } else if (node.name === "Input") {
        const valExpr = readAttr(node, "value", "null", bodyIndent);
        const phExpr = readAttr(node, "placeholder", "null", bodyIndent);
        const disExpr = readAttr(node, "disabled", "false", bodyIndent);
        const onInputExpr = readAttr(node, "onInput", "null", bodyIndent);
        const onSubmitExpr = readAttr(node, "onSubmit", "null", bodyIndent);
        const args = [
          `value = ${valExpr}`,
          `onInput = ${onInputExpr}`,
          `onSubmit = ${onSubmitExpr}`,
          `placeholder = ${phExpr}`,
          `disabled = kilnUiTruthy(${disExpr})`,
          ...(idExpr ? [`id = ${idExpr}`] : []),
          `modifier = ${paddedMod}`,
        ];
        line(bodyIndent, `KilnInput(${args.join(", ")})`, node.span);
      } else if (node.name === "Button" && node.children.length === 0 && titleExprVal) {
        const tsConst = hoist("text", ktTextStyle(s.text));
        const hAl = (s.direction === "row" ? s.justifyContent : s.alignItems);
        const vAl = (s.direction === "row" ? s.alignItems : s.justifyContent);
        const boxAlign = hAl === "center" && vAl === "center" ? "Alignment.Center"
          : hAl === "center" ? "Alignment.TopCenter"
            : vAl === "center" ? "Alignment.CenterStart"
              : "Alignment.TopStart";
        const singleLineBtn = s.text.maxLines === null && !s.text.preLine;
        const btArgs = [
          `text = ${titleExprVal}`,
          `style = kilnMergeTextStyle(${tsConst}, explicitColor = ${s.text.hasExplicitColor}, explicitSize = ${s.text.hasExplicitFontSize})`,
          ...(s.text.nowrap || singleLineBtn ? ["softWrap = false", "maxLines = 1"] : []),
          ...(s.text.ellipsis ? ["overflow = TextOverflow.Ellipsis"] : s.overflowHidden ? ["overflow = TextOverflow.Clip"] : []),
        ];
        line(bodyIndent, `Box(modifier = ${paddedMod}, contentAlignment = ${boxAlign}) {`, node.span);
        line(bodyIndent + "    ", `BasicText(${btArgs.join(", ")})`);
        line(bodyIndent, "}");
      } else {
        // === Emit Container Primitive (Box / Row / Column / FlexBox / Scroll) ===
        const { flowSummaries, hasAbsolute, childUsesPercent } = summarizeFlowChildren(
          node.children, css, ownSheets, keyframes, compMeta,
        );
        const thisIsRow = s.direction === "row";
        // Rule C: BoxWithConstraints ONLY when direct children use %/calc whose basis isn't already known statically
        const needsBwc = childUsesPercent &&
          (dims.ownStaticW === null || dims.ownStaticH === null) &&
          parentCtx.kind !== "flexbox";
        // Root block/flex Column (width: auto, not inline-flex) fills viewport width -> definite cross width!
        const rootFillsCrossW = isRoot && !thisIsRow && s.width === null && s.display !== "inline-flex" && s.display !== "inline-block";
        const hasDefiniteCross = thisIsRow
          ? (dims.ownBasisHExpr !== null)
          : (dims.ownBasisWExpr !== null || rootFillsCrossW || needsBwc);
        const decision = pickStockContainer(variants, parentCtx, flowSummaries, isRoot, hasDefiniteCross);

        const isScroll = node.name === "Scroll";
        const scrollHoriz = isScroll && node.attributes.direction?.kind === "value" &&
          node.attributes.direction.expression.kind === "stringLiteral" &&
          node.attributes.direction.expression.value === "horizontal";
        const scrollSuffix = isScroll
          ? (scrollHoriz ? ".horizontalScroll(rememberScrollState())" : ".verticalScroll(rememberScrollState())")
          : "";

        const emitContainerBody = (
          innerIndent: string,
          cMod: string,
          childBasisWExpr: string | null,
          childBasisHExpr: string | null,
          childStaticW: number | null,
          childStaticH: number | null,
        ) => {
          const flatChildren = flattenChildren(node.children);
          const flowNodes = flatChildren.filter(c =>
            !isDefinitelyAbsoluteNode(c, css, ownSheets, keyframes, compMeta),
          );
          const absNodes = flatChildren.filter(c =>
            isDefinitelyAbsoluteNode(c, css, ownSheets, keyframes, compMeta),
          );

          const makeChildCtx = (kind: ContainerKind, singleFlexMax: boolean): ParentLayoutContext => ({
            kind,
            isRow: thisIsRow,
            wraps: kind === "flexbox" && s.wrap,
            alignItems: s.alignItems,
            justifyContent: s.justifyContent,
            basisWExpr: childBasisWExpr,
            basisHExpr: childBasisHExpr,
            staticW: childStaticW,
            staticH: childStaticH,
            unboundedW: isScroll && scrollHoriz,
            unboundedH: (isScroll && !scrollHoriz) || (kind === "column" && childBasisHExpr === null),
            definiteCross: kind === "row" ? childBasisHExpr !== null : kind === "column" ? childBasisWExpr !== null : false,
            parentBorder: s.borderWidths,
            parentPad: [
              resolveStaticLength(s.padding[0], parentCtx.staticW) ?? 0,
              resolveStaticLength(s.padding[1], parentCtx.staticW) ?? 0,
              resolveStaticLength(s.padding[2], parentCtx.staticW) ?? 0,
              resolveStaticLength(s.padding[3], parentCtx.staticW) ?? 0,
            ],
            singleFlexMax,
          });

          const emitFlowContainer = (fIndent: string, fMod: string) => {
            const hasMainAuto = flowSummaries.some(fs => fs.variants.some(v =>
              thisIsRow ? (v.margin[3] === null || v.margin[1] === null) : (v.margin[0] === null || v.margin[2] === null),
            ));
            if (decision.kind === "box") {
              if (flowNodes.length === 0) {
                line(fIndent, `Box(modifier = ${fMod})`, node.span);
              } else {
                line(fIndent, `Box(modifier = ${fMod}) {`, node.span);
                const ctx = makeChildCtx("box", false);
                for (const ch of flowNodes) emitNode(ch, fIndent + "    ", ctx);
                line(fIndent, "}");
              }
            } else if (decision.kind === "row") {
              const arr = ktRowArrangement(hasMainAuto ? "start" : s.justifyContent, s.columnGap);
              line(fIndent, `Row(modifier = ${fMod}, horizontalArrangement = ${arr}) {`, node.span);
              let flowIdx = 0;
              for (const ch of flowNodes) {
                const isHidden = isDefinitelyHiddenNode(ch, css, ownSheets, keyframes);
                const isSingleMax = !isHidden && decision.singleFlexMaxIndex === flowIdx;
                if (!isHidden) flowIdx++;
                emitNode(ch, fIndent + "    ", makeChildCtx("row", isSingleMax));
              }
              line(fIndent, "}");
            } else if (decision.kind === "column") {
              const arr = ktColumnArrangement(hasMainAuto ? "start" : s.justifyContent, s.rowGap);
              line(fIndent, `Column(modifier = ${fMod}, verticalArrangement = ${arr}) {`, node.span);
              let flowIdx = 0;
              for (const ch of flowNodes) {
                const isHidden = isDefinitelyHiddenNode(ch, css, ownSheets, keyframes);
                const isSingleMax = !isHidden && decision.singleFlexMaxIndex === flowIdx;
                if (!isHidden) flowIdx++;
                emitNode(ch, fIndent + "    ", makeChildCtx("column", isSingleMax));
              }
              line(fIndent, "}");
            } else {
              componentUsesFlexBox = true;
              const cfgConst = hoist("flexCfg", ktFlexBoxConfigExpr(s, hasMainAuto));
              line(fIndent, `FlexBox(modifier = ${fMod}, config = ${cfgConst}) {`, node.span);
              const ctx = makeChildCtx("flexbox", false);
              for (const ch of flowNodes) emitNode(ch, fIndent + "    ", ctx);
              line(fIndent, "}");
            }
          };

          if (absNodes.length === 0 && !hasAbsolute) {
            emitFlowContainer(innerIndent, `${cMod}${scrollSuffix}`);
          } else if (flowSummaries.length === 0) {
            // Pure Box with absolute children (e.g. TV Home root, heroBackdrop, PosterCard!)
            line(innerIndent, `Box(modifier = ${boxMod}${scrollSuffix}) {`, node.span);
            const absCtx = makeChildCtx("box", false);
            for (const ch of flatChildren) emitNode(ch, innerIndent + "    ", absCtx);
            line(innerIndent, "}");
          } else {
            // Mixed flow + absolute children: outer Box for border-box & absolutes, inner flow container
            line(innerIndent, `Box(modifier = ${boxMod}${scrollSuffix}) {`, node.span);
            const innerFlowMod = `Modifier.matchParentSize()${padSuffix}`;
            emitFlowContainer(innerIndent + "    ", innerFlowMod);
            const absCtx = makeChildCtx("box", false);
            for (const ch of absNodes) emitNode(ch, innerIndent + "    ", absCtx);
            line(innerIndent, "}");
          }
        };

        if (needsBwc) {
          const bwcW = next("__kiln_bwcW_");
          const bwcH = next("__kiln_bwcH_");
          line(bodyIndent, `BoxWithConstraints(modifier = ${paddedMod}) {`, node.span);
          const pad = bodyIndent + "    ";
          line(pad, `val ${bwcW} = if (constraints.hasBoundedWidth) maxWidth.value.toDouble() else null`);
          line(pad, `val ${bwcH} = if (constraints.hasFixedHeight) maxHeight.value.toDouble() else null`);
          const innerMod = `Modifier.fillMaxWidth()${dims.resolvedHExpr || absStretchH ? ".fillMaxHeight()" : ""}`;
          emitContainerBody(pad, innerMod, dims.ownBasisWExpr ?? bwcW, dims.ownBasisHExpr ?? bwcH, dims.ownStaticW, dims.ownStaticH);
          line(bodyIndent, "}");
        } else {
          emitContainerBody(bodyIndent, paddedMod, dims.ownBasisWExpr, dims.ownBasisHExpr, dims.ownStaticW, dims.ownStaticH);
        }
      }

      if (s.layoutDirection !== null) {
        bodyIndent = bodyIndent.slice(0, -4);
        line(bodyIndent, "}");
      }
      if (scopeRes.needsInnerClampBox) {
        bodyIndent = bodyIndent.slice(0, -4);
        line(bodyIndent, "}");
      }
      if (scopeRes.mainAutoAfter) emitMainAutoSpacer(indent, parentCtx);
      if (wrapDynamicScope) {
        indent = indent.slice(0, -4);
        line(indent, "}");
      }
    }

    function emitFocusGroupRegistration(node: Extract<UiNode, { kind: "tag" }>, indent: string) {
      const idExpr = readAttr(node, "id", "null", indent);
      const targetsExpr = readAttr(node, "targets", "null", indent);
      if (idExpr === "null" || targetsExpr === "null") return;
      const args: string[] = [`id = ${idExpr}`, `targets = ${targetsExpr}`];
      for (const k of ["kind", "left", "right", "up", "down", "entry", "initialFocus", "listId", "outerListId", "outerKey"]) {
        if (node.attributes[k]) args.push(`${k} = ${readAttr(node, k, "null", indent)}`);
      }
      line(indent, `KilnFocusGroupHost(${args.join(", ")})`, node.span);
    }

    function emitVirtualListNode(
      node: Extract<UiNode, { kind: "tag" }>,
      s: ResolvedElementStyle,
      _analysis: ElementStyleAnalysis,
      indent: string,
      parentCtx: ParentLayoutContext,
      opts: { isComponentRoot?: boolean; rootModifierExpr?: string },
    ) {
      const dims = computeBoxDimensions(s, parentCtx, false);
      let mod = opts.isComponentRoot && opts.rootModifierExpr ? opts.rootModifierExpr : "Modifier";
      if (s.position === "absolute" && parentCtx.kind === "box" && !opts.isComponentRoot) {
        const simple = trySimpleAbsoluteModifier(s, parentCtx);
        if (simple) mod += simple.mod;
      }
      if (dims.resolvedWExpr) mod += `.width((${dims.resolvedWExpr}).dp)`;
      if (dims.resolvedHExpr) mod += `.height((${dims.resolvedHExpr}).dp)`;
      mod += ktPaintModifiers(s, { includeClip: false });

      const dirAttr = node.attributes.direction;
      const isHoriz = dirAttr?.kind === "value" && dirAttr.expression.kind === "stringLiteral" && dirAttr.expression.value === "horizontal";
      const spacingDp = isHoriz ? s.columnGap : s.rowGap;
      const hasPad = !isAllZeroEdges(s.padding);
      const padExpr = hasPad
        ? hoist("pad", `PaddingValues(start = ${ktDp(s.padding[3].dp)}, top = ${ktDp(s.padding[0].dp)}, end = ${ktDp(s.padding[1].dp)}, bottom = ${ktDp(s.padding[2].dp)})`)
        : "PaddingValues(0.dp)";

      line(indent, "KilnScope {", node.span);
      const pad = indent + "    ";
      const itemsExpr = readAttr(node, "items", "emptyList<Nothing>()", pad);
      const keyedExpr = readAttr(node, "keyed", "{ __item: Any? -> kilnUiIdentity(__item) }", pad);
      const args: string[] = [
        `items = ${itemsExpr}`,
        `keyed = ${keyedExpr}`,
      ];
      for (const k of ["contentType", "direction", "itemSize", "estimatedItemSize", "overscan", "prefetch", "anchorKey", "onAnchorChange", "onReachEnd", "onVisibleKeys", "id"]) {
        if (node.attributes[k]) args.push(`${k} = ${readAttr(node, k, "null", pad)}`);
      }
      if (mod !== "Modifier") args.push(`modifier = ${mod}`);
      if (hasPad) args.push(`contentPadding = ${padExpr}`);
      if (spacingDp !== 0) args.push(`itemSpacing = ${ktDp(spacingDp)}`);

      const fbAttr = node.attributes.fallback;
      line(pad, "KilnVirtualList(", node.span);
      for (const a of args) line(pad + "    ", `${a},`);
      if (fbAttr) {
        line(pad + "    ", "fallback = {");
        if (fbAttr.kind === "node") emitNode(fbAttr.node, pad + "        ", defaultRootContext());
        else if (fbAttr.kind === "value") {
          const e = evalExpr(fbAttr.expression, pad + "        ");
          line(pad + "        ", `BasicText(text = kilnTextValue(${e}))`);
        }
        line(pad + "    ", "},");
      }
      line(pad, ") { __item, __index ->");
      const itemCtx: ParentLayoutContext = {
        ...defaultRootContext(),
        unboundedW: isHoriz,
        unboundedH: !isHoriz,
      };
      const cb = node.children.length === 1 && node.children[0].kind === "callback" ? node.children[0] : undefined;
      if (cb) {
        cb.parameters.forEach((param, idx) => line(pad + "    ", `val ${ktIdent(param.name)} = ${idx === 0 ? "__item" : "__index"}`, param.span));
        runSetup(cb.setup, pad + "    ");
        emitNode(cb.body, pad + "    ", itemCtx);
      } else {
        for (const ch of node.children) emitNode(ch, pad + "    ", itemCtx);
      }
      line(pad, "}");
      line(indent, "}");
    }

    function ktFocusDiffPaint(base: ResolvedElementStyle, focused: ResolvedElementStyle): string {
      let diff = "";
      // Extra outer shadows on focus
      if (JSON.stringify(focused.shadows) !== JSON.stringify(base.shadows)) {
        diff += ktStockDropShadowChain(focused.shadows, focused.radii);
      }
      // Changed background on focus
      if (focused.backgroundColor && focused.backgroundColor.alpha > 0 &&
          focused.backgroundColor.kt !== base.backgroundColor?.kt) {
        const shapeExpr = isAllZeroEdges(focused.radii) ? null : ktShapeExprOrCorners(focused);
        diff += shapeExpr ? `.background(${focused.backgroundColor.kt}, ${shapeExpr})` : `.background(${focused.backgroundColor.kt})`;
      }
      // Extra inset shadows on focus
      if (JSON.stringify(focused.shadows) !== JSON.stringify(base.shadows)) {
        diff += ktStockInnerShadowChain(focused.shadows, focused.radii);
      }
      // Extra/changed border on focus
      if (JSON.stringify(focused.borderWidths) !== JSON.stringify(base.borderWidths) ||
          JSON.stringify(focused.borderColors) !== JSON.stringify(base.borderColors)) {
        if (!isAllZeroDouble(focused.borderWidths)) {
          const bw = focused.borderWidths;
          const bc = focused.borderColors;
          const bs = focused.borderStyles;
          const shapeExpr = ktShapeExprOrCorners(focused);
          const uniformSolid = bw[0] === bw[1] && bw[1] === bw[2] && bw[2] === bw[3] &&
            bc[0] === bc[1] && bc[1] === bc[2] && bc[2] === bc[3] &&
            bs.every(st => st === "solid");
          if (uniformSolid) {
            diff += `.border(${ktDp(bw[0])}, ${bc[0]}, ${shapeExpr})`;
          }
        }
      }
      return diff;
    }

    function ktShapeExprOrCorners(s: ResolvedElementStyle): string {
      if (isAllZeroEdges(s.radii)) return "RectangleShape";
      const allEqual = s.radii.every(x => x.dp === s.radii[0].dp && x.percent === s.radii[0].percent);
      if (allEqual && s.radii[0].percent === 50 && s.radii[0].dp === 0) return "CircleShape";
      if (allEqual && s.radii[0].percent === null) return `RoundedCornerShape(${ktDp(s.radii[0].dp)})`;
      if (s.radii.every(x => x.percent === null)) return `RoundedCornerShape(${s.radii.map(x => ktDp(x.dp)).join(", ")})`;
      return `KilnCornersShape(KilnCorners(${s.radii.map(r => r.percent === null ? `LayoutLength(${ktDouble(r.dp)})` : `LayoutLength(${ktDouble(r.dp)}, ${ktDouble(r.percent)})`).join(", ")}))`;
    }

    // === Emit All Components in Module ===
    for (const component of module.components) {
      const name = identifier(component.name);
      const paramList = (includeModifier: boolean) => {
        const ps = component.props.map(prop => {
          if (prop.name === "children") return "children: @Composable () -> Unit = {}";
          const type = writer.type(prop.type);
          const nullable = prop.optional && !type.endsWith("?") ? (type.includes("->") ? `(${type})?` : type + "?") : type;
          return `${ktIdent(prop.name)}: ${nullable}${prop.optional ? " = null" : ""}`;
        });
        if (includeModifier) ps.push("modifier: Modifier = Modifier");
        return ps.join(", ");
      };

      if (component.exported) {
        line("", "@Composable");
        line("", `fun Screen_${name}(${paramList(false)}) {`);
        const passArgs = component.props.map(prop => `${ktIdent(prop.name)} = ${ktIdent(prop.name)}`);
        line("    ", `KilnScreenHost { Ui_${name}(${passArgs.join(", ")}) }`);
        line("", "}");
      }

      componentUsesFlexBox = false;
      line("", "@Composable");
      line("", `internal fun Ui_${name}(${paramList(true)}) {`, component.span);
      for (const prop of component.props) {
        if (prop.name === "children") continue;
        const pId = ktIdent(prop.name);
        const stId = `__kiln_state_${identifier(prop.name)}`;
        line("    ", `val ${stId} = rememberUpdatedState(${pId})`);
        line("    ", `val ${propGetter(prop.name)} = remember(${stId}) { { ${stId}.value } }`);
      }
      runSetup(component.setup, "    ");
      emitNode(component.body, "    ", defaultRootContext(), {
        isComponentRoot: true,
        rootModifierExpr: "modifier",
      });
      line("", "}");
      void componentUsesFlexBox;
    }

    // Emit hoisted file-level constants (valid anywhere at file scope in Kotlin; initialized in <clinit>)
    if (hoistedDecls.length > 0) {
      line("", "");
      for (const decl of hoistedDecls) line("", decl);
    }
  };

  const kt = emitKotlinModule(module.logic, { packageName, fileName, fragments: { imports, render } });
  const path = `compose/${packageName.slice("kiln.generated.".length).replaceAll(".", "/")}/${fileName}`;
  outputs.set(path, kt.code);
  outputs.set(`${path}.map.json`, serialize(kt.sourceMap));
}
