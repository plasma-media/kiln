import type { TargetInput } from "@plasma-media/kiln-core/target";
import type { Diagnostic } from "@plasma-media/kiln-core/parse";
import { cascade, cssDiagnostic } from "@plasma-media/kiln-core/style";
import { checkScrollSnap } from "./emit/snap-check.ts";
import { parseColor } from "./emit/styles/styles.ts";
import { withMaxLines } from "./emit/styles/variants.ts";

/**
 * Запреты, верные только для Compose.
 * Помощники (cascade, matching, directPrimitiveChildren) — из ядра, здесь только правила.
 */
export function checkCompose(input: TargetInput): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const checks = input.cssChecks;
  if (!checks) return diagnostics;

  // A theme colour which the target cannot read would silently paint nothing.
  const themes = input.css?.themes;
  const colors = [...(themes?.tokens ?? []).map(token => [token.name, token.color]),
    ...Object.values(themes?.themes ?? {}).flatMap(values => Object.entries(values)
      .flatMap(([name, value]) => "color" in value ? [[name, value.color]] : []))];
  for (const [name, color] of colors) {
    if (parseColor(color)) continue;
    const file = input.css!.modules[0]!.file;
    diagnostics.push(cssDiagnostic("KCSS0002", { property: name, value: color }, file, checks.sources[file]!, { start: 0, end: 0 }));
  }

  // KCSS0019: выравнивание элементов списка должно быть известно при сборке.
  diagnostics.push(...checkScrollSnap(input.views, withMaxLines(input.css)!, checks.sources));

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
