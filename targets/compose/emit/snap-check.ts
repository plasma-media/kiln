/**
 * KCSS0019. `scroll-snap-align` stands on the items, but the container places them, so Compose needs
 * one value per snapping container, known at compile time: on the root element of the `VirtualList`
 * template, or on the direct children of `Scroll`.
 */
import type { UiModule, UiNode } from "@plasma-media/kiln-core/parse";
import type { Diagnostic } from "@plasma-media/kiln-core/parse";
import { cssDiagnostic, type CssIr, type CssValue } from "@plasma-media/kiln-core/style";
import { decisionAxes, type Decision, type StyleVariants } from "./styles/variants.ts";
import { callbackBody, fallbackNodes, flattenChildren, moduleStyles, rulesOf, snapAlignOf, whereOf } from "./ui.ts";

type Tag = Extract<UiNode, { kind: "tag" }>;
type Styles = ReturnType<typeof moduleStyles>;

interface Found { value: string; node: Tag | null; module: Styles }

const scrolls = (node: Tag) => node.category === "primitive" && (node.name === "VirtualList" || node.name === "Scroll");

function signature(decision: Decision): string {
  return "value" in decision ? decision.value
    : `(${decision.axis.id}?${signature(decision.yes)}:${signature(decision.no)})`;
}

export function checkScrollSnap(views: UiModule[], css: CssIr, sources: Record<string, string>): Diagnostic[] {
  const declaring = (property: string, values: string[]) => css.modules.flatMap(module => module.rules.flatMap(rule => {
    const value: CssValue | undefined = rule.declarations[property];
    return value && values.includes(value.css) ? [{ file: module.file, rule, value }] : [];
  }));
  const snapping = declaring("scroll-snap-type", ["x mandatory", "y mandatory"]);
  if (!snapping.length) return [];
  const aligned = declaring("scroll-snap-align", ["start", "center", "end"]);
  if (!aligned.length) return [];

  const styles = new Map(views.map(view => [view.file, moduleStyles(view, css)]));
  const diagnostics: Diagnostic[] = [];
  const variantsOf = (node: Tag, module: Styles): StyleVariants => rulesOf(module, node).variants(whereOf(module, node));

  /** The first CSS declaration which can give this element an alignment. */
  const declarationOf = (node: Tag) => {
    const attribute = node.attributes.class;
    const names = attribute?.kind === "classes" ? attribute.entries : [];
    const scoped = names.map(entry => css.modules.find(sheet => sheet.file === entry.module)?.classes[entry.name]);
    return aligned.find(({ rule }) => rule.selectors.some(selector => scoped.includes(selector.scoped)));
  };

  const check = (container: Tag, module: Styles) => {
    const report = (reason: string, node: Tag | null) => {
      const attribute = container.attributes.class;
      const scoped = attribute?.kind === "classes"
        ? attribute.entries.map(entry => css.modules.find(sheet => sheet.file === entry.module)?.classes[entry.name]) : [];
      const at = (node && declarationOf(node)) ??
        snapping.find(({ rule }) => rule.selectors.some(selector => scoped.includes(selector.scoped))) ?? snapping[0];
      diagnostics.push(cssDiagnostic("KCSS0019", { reason }, at.file, sources[at.file]!, at.value.span));
    };
    const found: Found[] = [];
    const visited = new Set<string>();

    const component = (node: Tag) => {
      const owner = views.find(view => view.file === node.componentFile);
      const target = owner?.components.find(item => item.name === node.name);
      return target && { body: target.body, module: styles.get(owner!.file)!, key: `${owner!.file}::${node.name}` };
    };
    const childrenOf = (node: Tag) => [
      ...(node.name === "Switch"
        ? node.children.flatMap(child => child.kind === "tag" && child.name === "Match" ? callbackBody(child.children) : [])
        : callbackBody(node.children)),
      ...fallbackNodes(node),
    ];

    /** Elements below an item root: an alignment there would move another box than CSS does. */
    const nested = (node: UiNode, owner: Styles, seen: Set<string>) => {
      if (node.kind === "fragment") node.children.forEach(child => nested(child, owner, seen));
      else if (node.kind === "callback") nested(node.body, owner, seen);
      else if (node.kind === "conditional") [node.yes, node.no].forEach(child => nested(child, owner, seen));
      else if (node.kind !== "tag") return;
      else if (node.category === "flow") childrenOf(node).forEach(child => nested(child, owner, seen));
      else {
        if (node.category === "component") {
          const target = component(node);
          if (target && !seen.has(target.key)) nested(target.body, target.module, new Set([...seen, target.key]));
        } else if (variantsOf(node, owner).any(s => !s.isHidden && snapAlignOf(s) !== "none")) {
          report(`<${node.tag ?? node.name}> inside an item`, node);
        }
        if (!scrolls(node)) node.children.forEach(child => nested(child, owner, seen));
      }
    };

    /** The elements which are items of the container. */
    const roots = (node: UiNode, owner: Styles) => {
      if (node.kind === "fragment") node.children.forEach(child => roots(child, owner));
      else if (node.kind === "callback") roots(node.body, owner);
      else if (node.kind === "conditional") [node.yes, node.no].forEach(child => roots(child, owner));
      else if (node.kind === "value") found.push({ value: "none", node: null, module: owner });
      else if (node.kind !== "tag") found.push({ value: "{children}", node: null, module: owner });
      else if (node.category === "flow") childrenOf(node).forEach(child => roots(child, owner));
      else if (node.category === "component") {
        const target = component(node);
        if (!target) found.push({ value: `<${node.tag ?? node.name}>`, node: null, module: owner });
        else if (!visited.has(target.key)) {
          visited.add(target.key);
          roots(target.body, target.module);
        }
      } else {
        if (node.attributes.class && node.attributes.class.kind !== "classes") {
          found.push({ value: "class={…}", node, module: owner });
        } else {
          const variants = variantsOf(node, owner).restrict(s => !s.isHidden);
          if (variants.worlds.length && !variants.every(s => s.isHidden)) {
            const decision = variants.decide(s => snapAlignOf(s));
            const own = decisionAxes(decision).some(axis => axis.kind !== "media");
            found.push({ value: own ? "class/:state" : signature(decision), node, module: owner });
          }
        }
        if (!scrolls(node)) node.children.forEach(child => nested(child, owner, new Set()));
      }
    };

    const items = container.name === "VirtualList" ? callbackBody(container.children) : flattenChildren(container.children);
    items.forEach(item => roots(item, module));

    const unknown = found.find(item => item.value === "class/:state" || item.value.startsWith("<") ||
      item.value === "{children}" || item.value === "class={…}");
    if (unknown) return report(unknown.value, unknown.node);
    const values = [...new Set(found.map(item => item.value))];
    if (values.length > 1) {
      report(values.join(" ≠ "), found.find(item => item.value !== "none")?.node ?? null);
    }
  };

  const walk = (node: UiNode, module: Styles) => {
    if (node.kind === "fragment") node.children.forEach(child => walk(child, module));
    else if (node.kind === "callback") walk(node.body, module);
    else if (node.kind === "conditional") [node.yes, node.no].forEach(child => walk(child, module));
    else if (node.kind === "tag") {
      if (scrolls(node) && variantsOf(node, module).any(s => /^[xy] mandatory$/.test(s.raw["scroll-snap-type"] ?? ""))) {
        check(node, module);
      }
      for (const attribute of Object.values(node.attributes)) {
        if (attribute.kind === "node") walk(attribute.node, module);
      }
      node.children.forEach(child => walk(child, module));
    }
  };
  for (const view of views) {
    for (const component of view.components) walk(component.body, styles.get(view.file)!);
  }
  return diagnostics;
}
