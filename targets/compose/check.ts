import type { TargetInput } from "@plasma-media/kiln-core/target";
import type { Diagnostic, UiNode } from "@plasma-media/kiln-core/parse";
import { cascade, cssDiagnostic } from "@plasma-media/kiln-core/style";
import { checkScrollSnap } from "./emit/snap-check.ts";
import { parseColor } from "./emit/styles/styles.ts";
import { withComposeThemes } from "./emit/styles/theme-colors.ts";
import { maxVariantAxes, StyleAxisLimitError, withMaxLines } from "./emit/styles/variants.ts";
import { emitComposeUi, mixedRootCalls, moduleStyles, placementCount, rulesOf, whereOf, type RootPlacements } from "./emit/ui.ts";
import { declareForward } from "@plasma-media/kiln-core/logic";

/**
 * Запреты, верные только для Compose.
 * Помощники (cascade, matching, directPrimitiveChildren) — из ядра, здесь только правила.
 */
export function checkCompose(input: TargetInput, refused = false): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const checks = input.cssChecks;
  if (!checks) return diagnostics;

  const cssWithLines = withMaxLines(input.css)!;
  for (const { module, node } of mixedRootCalls(input.views, cssWithLines)) {
    diagnostics.push(cssDiagnostic("KCSS0027", { reason: `<${node.name}> has roots both in flow and ` +
      "`position: absolute`, which Android lays out in different layers: put them in one element" },
    module.file, module.source, node.span));
  }

  // KCSS0033: >12 спорящих или связанных в одной проекции условий стиля на одном элементе.
  const k28Before = diagnostics.length;
  const viewsToDryRun: { view: (typeof input.views)[number]; spansByWhere: Map<string, UiNode["span"]> }[] = [];
  // The most conditions the root of any component of the project has: a caller adds its own to them.
  const rootAxes = Math.max(0, ...input.views.flatMap(view => {
    const styles = moduleStyles(view, cssWithLines);
    const roots = (node: UiNode): number[] => node.kind === "fragment" ? node.children.flatMap(roots)
      : node.kind === "conditional" ? [...roots(node.yes), ...roots(node.no)]
      : node.kind === "tag" && node.category === "primitive" ? [rulesOf(styles, node).axes.length] : [];
    return view.components.flatMap(comp => roots(comp.body));
  }));
  for (const view of input.views) {
    const styles = moduleStyles(view, cssWithLines);
    const spansByWhere = new Map<string, UiNode["span"]>();
    let hasDecomposed = false;
    let reportedInView = false;
    // Layers of a picture are one table over the media queries of all of them.
    const mediaAxes = new Set<string>();
    const visit = (node: UiNode, parentAxes: number) => {
      if (node.kind === "fragment") { node.children.forEach(c => visit(c, parentAxes)); return; }
      if (node.kind === "conditional") { visit(node.yes, parentAxes); visit(node.no, parentAxes); return; }
      if (node.kind === "callback") { visit(node.body, parentAxes); return; }
      if (node.kind !== "tag") return;
      let ownAxes = 0;
      if (node.category === "primitive") {
        const rules = rulesOf(styles, node);
        ownAxes = rules.axes.length;
        for (const axis of rules.axes) if (axis.kind === "media") mediaAxes.add(axis.id);
        spansByWhere.set(whereOf(styles, node), node.span);
        if (ownAxes > maxVariantAxes || ownAxes + parentAxes > maxVariantAxes) {
          hasDecomposed = true;
        }
        if (ownAxes > maxVariantAxes) {
          const { groups, propertiesOfGroup } = rules.axisGroups();
          for (let i = 0; i < groups.length; i++) {
            if (groups[i].length > maxVariantAxes) {
              const props = propertiesOfGroup[i].length ? propertiesOfGroup[i].join(", ") : "style";
              diagnostics.push(cssDiagnostic(
                "KCSS0033",
                { count: String(groups[i].length), limit: String(maxVariantAxes), properties: props },
                view.file,
                view.source,
                node.span,
              ));
              reportedInView = true;
              break;
            }
          }
        }
      } else if (node.category === "component" && rootAxes + parentAxes > maxVariantAxes) {
        hasDecomposed = true;
      }
      node.children.forEach(c => visit(c, ownAxes));
      for (const attr of Object.values(node.attributes)) if (attr.kind === "node") visit(attr.node, ownAxes);
    };
    for (const comp of view.components) visit(comp.body, 0);
    if ((hasDecomposed || mediaAxes.size > maxVariantAxes) && !reportedInView && !view.logic.reactive) {
      viewsToDryRun.push({ view, spansByWhere });
    }
  }
  // The trial emit only looks for tables over the limit. A project which something else refuses is not emitted.
  if (viewsToDryRun.length && !refused && !diagnostics.some(diagnostic => diagnostic.level === "error")) {
    const views = input.views.map(v => declareForward(v, v.logic));
    const viewByFile = new Map(views.map(v => [v.file, v]));
    const logicModules = input.logic?.modules ?? [];
    withComposeThemes(input, color => parseColor(color)?.alpha ?? 1, ({ themePackage }) => {
      for (const { view, spansByWhere } of viewsToDryRun) {
        try {
          emitComposeUi(viewByFile.get(view.file)!, views, input.css, logicModules, new Map(), input.contractsPackage, themePackage);
        } catch (err) {
          if (err instanceof StyleAxisLimitError) {
            const span = spansByWhere.get(err.where) ?? view.components[0]?.span ?? { file: view.file, start: 0, end: 0 };
            const props = err.properties.length ? err.properties.join(", ") : "style";
            diagnostics.push(cssDiagnostic(
              "KCSS0033",
              { count: String(err.count), limit: String(maxVariantAxes), properties: props },
              view.file,
              view.source,
              span,
            ));
          }
          // Anything else is for the build itself to meet: a trial emit reports and throws nothing of its own.
        }
      }
    });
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
