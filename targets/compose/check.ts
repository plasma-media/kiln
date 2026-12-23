import type { TargetInput } from "@plasma-media/kiln-core/target";
import type { Diagnostic } from "@plasma-media/kiln-core/parse";
import type { JsxNode } from "@plasma-media/kiln-core/ir";
import { incompatibleTransitions } from "@plasma-media/kiln-core/parse";
import { cascade, cssDiagnostic } from "@plasma-media/kiln-core/style";
import { checkScrollSnap } from "./emit/snap-check.ts";
import { withMaxLines } from "./emit/styles/variants.ts";

/**
 * Запреты, верные только для Compose: то, что `KilnFlex` раскладывает иначе, чем стоковый `FlexBox`.
 * Помощники (cascade, matching, directPrimitiveChildren) — из ядра, здесь только правила.
 */
export function checkCompose(input: TargetInput): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const checks = input.cssChecks;
  if (!checks) return diagnostics;

  // KCSS0019: выравнивание элементов списка должно быть известно при сборке.
  diagnostics.push(...checkScrollSnap(input.views, withMaxLines(input.css)!, checks.sources));

  // KCSS0018: элементы с `transition: transform`, у которых два достижимых стиля.
  for (const { module, first, second } of incompatibleTransitions(input.views, checks.ir)) {
    diagnostics.push(cssDiagnostic("KCSS0018", { first, second: second.css }, module,
      checks.sources[module]!, second.span));
  }

  const isZeroBasisCss = (cssVal: string | undefined): boolean => {
    if (!cssVal) return false;
    const t = cssVal.trim();
    return t === "0" || t === "0px" || t === "0%";
  };
  const isPositiveLenCss = (cssVal: string | undefined): boolean => {
    if (!cssVal) return false;
    const t = cssVal.trim();
    if (t === "auto" || t === "none" || t === "0" || t === "0px" || t === "0%") return false;
    const n = Number.parseFloat(t);
    return Number.isFinite(n) && n > 0;
  };
  // KILN-12 comparison: `KilnFlex` lays out what these three forbid for the stock `FlexBox`.
  const kilnFlex = process.env.KILN_FLEX_CONTAINER?.startsWith("kiln");
  const emitCssDiag = (code: "KCSS0014" | "KCSS0015" | "KCSS0016" | "KCSS0017", args: Record<string, string>, classes: string[], prop: string, val: { css: string; span: { start: number; end: number } }) => {
    if (kilnFlex && code !== "KCSS0017") return;
    const decl = checks.matching(classes).find(({ rule }) => rule.declarations[prop] === val);
    if (!decl) return;
    diagnostics.push(cssDiagnostic(code, args, decl.file, checks.sources[decl.file]!, val.span));
  };

  for (const parent of checks.parents) {
    const parentClasses = checks.classesOf(parent) ?? [];
    const parentDecls = parentClasses.length ? cascade(checks.ir, { classes: parentClasses }) : {};
    const isCol = parentDecls["flex-direction"]?.css === "column";
    const mainMaxProp = isCol ? "max-height" : "max-width";
    const mainMinProp = isCol ? "min-height" : "min-width";
    const parentHasBg = Boolean(
      (parentDecls["background-color"] && parentDecls["background-color"].css !== "transparent") ||
      (parentDecls["background-image"] && parentDecls["background-image"].css !== "none"),
    );
    const parentHasStackingContext = Boolean(parentDecls["z-index"] && parentDecls["z-index"].css !== "auto");
    const parentBaseline = parentDecls["align-items"]?.css === "baseline";

    const children = checks.primitiveChildren(parent);
    const flowInfos: { child: JsxNode; classes: string[]; decls: Record<string, { css: string; span: { start: number; end: number } }> }[] = [];

    for (const child of children) {
      const childClasses = checks.classesOf(child) ?? [];
      const decls = childClasses.length ? cascade(checks.ir, { classes: childClasses }) : {};
      if (decls.display?.css === "none") continue;

      // KCSS0017: отрицательный z-index внутри родителя с фоном без промежуточного stacking-контекста.
      const zDecl = decls["z-index"];
      if (zDecl && parentHasBg && !parentHasStackingContext) {
        const zNum = Number.parseInt(zDecl.css, 10);
        if (Number.isFinite(zNum) && zNum < 0) {
          emitCssDiag("KCSS0017", { value: String(zNum) }, childClasses, "z-index", zDecl);
        }
      }

      if (decls.position?.css === "absolute") continue;
      flowInfos.push({ child, classes: childClasses, decls });
    }

    // KCSS0014: >=2 растущих flow-детей в одном контейнере, где хотя бы у одного есть max-main
    // (или min-main > 0 при ненулевом basis).
    const growing = flowInfos.filter(info => Number.parseFloat(info.decls["flex-grow"]?.css ?? "0") > 0);
    if (growing.length >= 2) {
      for (const info of growing) {
        const maxDecl = info.decls[mainMaxProp];
        if (maxDecl && maxDecl.css !== "none") {
          emitCssDiag("KCSS0014", { property: mainMaxProp }, info.classes, mainMaxProp, maxDecl);
        } else {
          const minDecl = info.decls[mainMinProp];
          const basis = info.decls["flex-basis"]?.css;
          if (minDecl && isPositiveLenCss(minDecl.css) && !isZeroBasisCss(basis)) {
            emitCssDiag("KCSS0014", { property: mainMinProp }, info.classes, mainMinProp, minDecl);
          }
        }
      }
    }

    // KCSS0016: align-items/align-self: baseline у вложенного контейнера с flow-детьми
    // (не Text, не пустой лист/Image).
    for (const info of flowInfos) {
      const alignSelf = info.decls["align-self"]?.css;
      const isBaseline = alignSelf === "baseline" || (parentBaseline && (!alignSelf || alignSelf === "auto"));
      if (!isBaseline) continue;
      if (info.child.name === "Text" || info.child.name === "Image" || info.child.name === "Input") continue;
      if (!checks.hasInFlowChild(info.child)) continue;
      if (alignSelf === "baseline" && info.decls["align-self"]) {
        emitCssDiag("KCSS0016", {}, info.classes, "align-self", info.decls["align-self"]);
      } else if (parentDecls["align-items"]) {
        emitCssDiag("KCSS0016", {}, parentClasses, "align-items", parentDecls["align-items"]);
      }
    }

    // KCSS0015 (предупреждение): overflow:hidden на сжимаемом ребёнке с ненулевым/auto
    // flex-basis внутри потенциально сжимающего контейнера.
    const parentMainProp = isCol ? "height" : "width";
    const parentUnboundedCol = isCol && !parentDecls.height && !parentDecls["max-height"];
    if (!parentUnboundedCol) {
      for (const info of flowInfos) {
        const ov = info.decls.overflow;
        if (ov?.css !== "hidden") continue;
        const shrink = Number.parseFloat(info.decls["flex-shrink"]?.css ?? "1");
        if (!(shrink > 0)) continue;
        const basis = info.decls["flex-basis"]?.css;
        if (isZeroBasisCss(basis)) continue;
        // Skip fixed-size empty leaves & containers that aren't shrinking content (e.g. fixed-size posters/cards without text/content overflow or where parent doesn't shrink)
        const hasExplicitFixedMain = Boolean(info.decls[parentMainProp] && !info.decls[parentMainProp].css.includes("%") && info.decls[parentMainProp].css !== "auto");
        const hasContent = info.child.name === "Text" || checks.hasInFlowChild(info.child);
        if (!hasContent && hasExplicitFixedMain) continue;
        // If all siblings + this child have fixed main size <= parent fixed main size, container picks Rule A (no FlexBox shrink!)
        const parentFixed = parentDecls[parentMainProp]?.css;
        if (parentFixed && parentFixed.endsWith("px") && flowInfos.every(fi => {
          const w = fi.decls["flex-basis"]?.css ?? fi.decls[parentMainProp]?.css;
          return w && w.endsWith("px");
        })) {
          const gap = Number.parseFloat(parentDecls[isCol ? "row-gap" : "column-gap"]?.css ?? "0") || 0;
          const sum = gap * Math.max(0, flowInfos.length - 1) + flowInfos.reduce((a, fi) =>
            a + Number.parseFloat(fi.decls["flex-basis"]?.css ?? fi.decls[parentMainProp]!.css), 0);
          if (sum <= Number.parseFloat(parentFixed) + 1e-6) continue;
        }
        emitCssDiag("KCSS0015", {}, info.classes, "overflow", ov);
      }
    }
  }
  return diagnostics;
}