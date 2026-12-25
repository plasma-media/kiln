import type { TargetInput } from "@plasma-media/kiln-core/target";
import type { Diagnostic, UiNode } from "@plasma-media/kiln-core/parse";
import { cascade, cssDiagnostic } from "@plasma-media/kiln-core/style";
import { checkScrollSnap } from "./emit/snap-check.ts";
import { maxVariantAxes, withMaxLines } from "./emit/styles/variants.ts";
import { moduleStyles, rulesOf } from "./emit/ui.ts";

/**
 * Запреты, верные только для Compose.
 * Помощники (cascade, matching, directPrimitiveChildren) — из ядра, здесь только правила.
 */
export function checkCompose(input: TargetInput): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const checks = input.cssChecks;
  if (!checks) return diagnostics;

  const cssWithLines = withMaxLines(input.css)!;

  // KCSS0028: >12 спорящих условий стиля на одном элементе (не раскладывается на независимые группы).
  const k28Before = diagnostics.length;
  for (const view of input.views) {
    const styles = moduleStyles(view, cssWithLines);
    const visit = (node: UiNode) => {
      if (node.kind === "fragment") { node.children.forEach(visit); return; }
      if (node.kind === "conditional") { visit(node.yes); visit(node.no); return; }
      if (node.kind === "callback") { visit(node.body); return; }
      if (node.kind !== "tag") return;
      if (node.category === "primitive") {
        const rules = rulesOf(styles, node);
        if (rules.axes.length > maxVariantAxes) {
          const { groups, propertiesOfGroup } = rules.axisGroups();
          for (let i = 0; i < groups.length; i++) {
            if (groups[i].length > maxVariantAxes) {
              const props = propertiesOfGroup[i].length ? propertiesOfGroup[i].join(", ") : "style";
              diagnostics.push(cssDiagnostic(
                "KCSS0028",
                { count: String(groups[i].length), limit: String(maxVariantAxes), properties: props },
                view.file,
                view.source,
                node.span,
              ));
              break;
            }
          }
        }
      }
      node.children.forEach(visit);
      for (const attr of Object.values(node.attributes)) if (attr.kind === "node") visit(attr.node);
    };
    for (const comp of view.components) visit(comp.body);
  }

  // KCSS0019: выравнивание элементов списка должно быть известно при сборке.
  if (diagnostics.length === k28Before) {
    diagnostics.push(...checkScrollSnap(input.views, cssWithLines, checks.sources));
  }

  for (const parent of checks.parents) {
    const parentClasses = checks.classesOf(parent) ?? [];
    const parentDecls = parentClasses.length ? cascade(checks.ir, { classes: parentClasses }) : {};
    const parentHasBg = Boolean(
      (parentDecls["background-color"] && parentDecls["background-color"].css !== "transparent") ||
      (parentDecls["background-image"] && parentDecls["background-image"].css !== "none"),
    );
    const parentHasStackingContext = Boolean(parentDecls["z-index"] && parentDecls["z-index"].css !== "auto");
    if (!parentHasBg || parentHasStackingContext) continue;

    // KCSS0017: отрицательный z-index внутри родителя с фоном без промежуточного stacking-контекста.
    for (const child of checks.primitiveChildren(parent)) {
      const childClasses = checks.classesOf(child) ?? [];
      const decls = childClasses.length ? cascade(checks.ir, { classes: childClasses }) : {};
      const zDecl = decls["z-index"];
      if (!zDecl || decls.display?.css === "none") continue;
      const zNum = Number.parseInt(zDecl.css, 10);
      if (!Number.isFinite(zNum) || zNum >= 0) continue;
      const decl = checks.matching(childClasses).find(({ rule }) => rule.declarations["z-index"] === zDecl);
      if (!decl) continue;
      diagnostics.push(cssDiagnostic("KCSS0017", { value: String(zNum) }, decl.file, checks.sources[decl.file]!, zDecl.span));
    }
  }
  return diagnostics;
}
