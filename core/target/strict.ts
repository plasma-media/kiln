/**
 * KILN-25: Kiln is a strict subset of the web. What builds behaves as in a browser; what a target
 * cannot repeat is an error here, the same for every target.
 */
import {
  elementStyles, forEachPrimitive, incompatibleTransitions,
  type Diagnostic, type ElementWorld, type UiModule, type UiNode, type UiTag,
} from "../parse/index.ts";
import { cssDiagnostic, isInherited, motion, type CssIr, type CssValue } from "../style/index.ts";
import type { TargetInput } from "./index.ts";

export function strictChecks(input: TargetInput): Diagnostic[] {
  const { css, views } = input;
  const sources = input.cssSources;
  if (!css || !sources) return [];
  const out: Diagnostic[] = [];
  const report = (code: Parameters<typeof cssDiagnostic>[0], args: Record<string, string>, file: string,
    value: { span: { start: number; end: number } }) =>
    out.push(cssDiagnostic(code, args, file, sources[file]!, value.span));
  for (const { module, first, second } of incompatibleTransitions(views, css)) {
    report("KCSS0018", { first, second: second.css }, module, second);
  }
  skippedMotion(views, css, report);
  stuckPositions(views, css, report);
  blockedPointers(views, css, report);
  placeholderOnlyOnInput(views, css, report);
  return out;
}

/** `::placeholder` is valid only on `<input>`. */
function placeholderOnlyOnInput(views: UiModule[], css: CssIr, report: Report) {
  const seen = new Set<string>();
  forEachPrimitive(views, css, (node, sheets) => {
    if (node.name === "Input") return;
    const attr = node.attributes.class;
    if (attr?.kind !== "classes") return;
    const scoped = new Set(attr.entries.flatMap(entry => {
      const sheet = sheets.find(s => s.file === entry.module);
      const id = sheet?.classes[entry.name];
      return id ? [id] : [];
    }));
    if (!scoped.size) return;
    for (const sheet of sheets) {
      for (const rule of sheet.rules) {
        const hit = rule.selectors.find(s => s.pseudoElement === "placeholder" && scoped.has(s.scoped));
        if (!hit) continue;
        const key = `${sheet.file}:${rule.span.start}:${hit.className}`;
        if (seen.has(key)) continue;
        seen.add(key);
        report("KCSS0004", { selector: `.${hit.className}::placeholder` }, sheet.file, rule);
      }
    }
  });
}

type Report = (code: Parameters<typeof cssDiagnostic>[0], args: Record<string, string>, file: string,
  value: { span: { start: number; end: number } }) => void;

/** Inherited properties which interpolate, and border colours, whose default is `currentColor`. */
const fromElsewhere = (property: string) =>
  isInherited(property) || /^border-\w+-color$/.test(property);
/** Properties whose initial value, `auto` or `none`, a browser does not interpolate. */
const automatic = /^(width|height|min-width|min-height|max-width|max-height|flex-basis|top|right|bottom|left|margin-\w+)$/;

/** A value which has a number or colour to interpolate from. */
function explicit(property: string, value: CssValue | undefined): string | undefined {
  const text = value?.css;
  if (text === undefined || text === "auto" || text === "none" || text === "inherit" || text === "unset") return;
  if (text === "normal" && property === "line-height") return;
  return text === "initial" ? undefined : text;
}

/**
 * KCSS0022: a `transition` or `@keyframes` of a property which a browser animates and a native
 * target cannot, because one of the styles leaves it `auto`, `none` or to the ancestors.
 */
function skippedMotion(views: UiModule[], css: CssIr, report: Report) {
  const seen = new Set<string>();
  forEachPrimitive(views, css, (node, sheets) => {
    const styles = elementStyles(node, css, sheets);
    if (!styles) return;
    const keyframes = sheets.flatMap(sheet => sheet.keyframes);
    const worlds = styles.worlds.filter(({ declarations }) => declarations.display?.css !== "none");
    const fail = (property: string, value: ElementWorld["declarations"][string] | undefined, cause: CssValue) => {
      const rule = styles.own.find(({ rule }) => Object.values(rule.declarations).includes(cause));
      const file = rule?.file ?? sheets.find(sheet => sheet.keyframes.some(entry =>
        entry.frames.some(frame => Object.values(frame.declarations).includes(cause))))?.file;
      const key = `${file}:${cause.span.start}:${property}`;
      if (!file || seen.has(key)) return;
      seen.add(key);
      report("KCSS0022", { property, value: value?.css ?? "unset" }, file, cause);
    };
    const motions = worlds.map(entry => motion(entry.declarations, keyframes));
    const transitioned = new Map<string, CssValue>();
    motions.forEach((found, i) => {
      for (const transition of found.transitions) {
        const cause = worlds[i].declarations["transition-duration"] ?? worlds[i].declarations["transition-property"];
        if (transition.durationMs > 0 && cause) transitioned.set(transition.property, cause);
      }
    });
    for (const [property, cause] of transitioned) {
      if (node.attributes.style?.kind === "style" &&
          (property === "width" && node.attributes.style.style.width ||
           property === "height" && node.attributes.style.style.height)) {
        const rule = styles.own.find(({ rule }) => Object.values(rule.declarations).includes(cause));
        const file = rule?.file;
        const key = `${file}:${cause.span.start}:${property}:inline-style`;
        if (file && !seen.has(key)) {
          seen.add(key);
          report("KCSS0008", { property, reason: "inline-style" }, file, cause);
        }
        continue;
      }
      if (!fromElsewhere(property) && !automatic.test(property)) continue;
      const values = worlds.map(entry => entry.declarations[property]);
      const known = new Set(values.map(value => explicit(property, value)).filter(value => value !== undefined));
      const without = values.findIndex(value => explicit(property, value) === undefined);
      if (without < 0) continue;
      // Between `auto` and one number a browser switches at once too.
      if (automatic.test(property) ? known.size < 2 : values[without]?.css === "normal") continue;
      fail(property, values[without], cause);
    }
    motions.forEach((found, i) => {
      const cause = worlds[i].declarations["animation-name"];
      for (const animation of found.animations) {
        const framed = new Map<string, CssValue[]>();
        for (const frame of animation.frames) for (const [property, value] of Object.entries(frame.declarations)) {
          framed.set(property, [...framed.get(property) ?? [], value]);
        }
        for (const [property, values] of framed) {
          if (!fromElsewhere(property) && !automatic.test(property)) continue;
          const known = new Set(values.map(value => explicit(property, value)).filter(value => value !== undefined));
          const underlying = worlds[i].declarations[property];
          const missing = values.find(value => explicit(property, value) === undefined) ??
            (explicit(property, underlying) === undefined ? underlying ?? null : undefined);
          if (missing === undefined || !known.size || automatic.test(property) && known.size < 2) continue;
          fail(property, missing ?? undefined, cause!);
        }
      }
    });
  });
}

/**
 * KCSS0023: an element which leaves the flow only under some condition can move to the absolute
 * layer as a direct child of an element, or alone in a `<Show>` there; a component or `<Show>` only
 * when the condition is `@media`. Elsewhere it would stay in the flow.
 */
function stuckPositions(views: UiModule[], css: CssIr, report: Report) {
  const components = new Map<string, { view: UiModule; component: UiModule["components"][number] }>(views.flatMap(view => view.components.map(component =>
    [`${view.file}::${component.name}`, { view, component }] as [string, { view: UiModule; component: UiModule["components"][number] }])));
  const sheetsOf = (view: UiModule) => {
    const imported = new Set(view.imports.flatMap(entry => entry.css ? [entry.css] : []));
    return css.modules.filter(sheet => imported.has(sheet.file));
  };
  /** Where `position` changes, and whether `@media` alone decides it. */
  function changes(node: UiTag, view: UiModule, visited = new Set<string>()):
    { media: boolean; file: string; value: CssValue } | undefined {
    if (node.category === "component") {
      const key = `${node.componentFile}::${node.name}`;
      const found = components.get(key);
      const body = found?.component.body;
      if (!found || body?.kind !== "tag" || body.category === "flow" || visited.has(key)) return;
      return changes(body, found.view, visited.add(key));
    }
    if (node.category !== "primitive") return;
    const styles = elementStyles(node, css, sheetsOf(view));
    if (!styles) return;
    const worlds = styles.worlds.filter(({ declarations }) => declarations.display?.css !== "none");
    const absolute = ({ declarations }: ElementWorld) =>
      declarations.position?.css === "absolute" || node.name === "Overlay" && !declarations.position;
    if (new Set(worlds.map(absolute)).size < 2) return;
    const media = styles.axes.filter(axis => axis.kind === "media");
    const byMedia = new Map<string, boolean>();
    let onlyMedia = true;
    for (const entry of worlds) {
      const key = media.map(axis => Number(entry.world.bits.has(axis.id))).join("");
      if (byMedia.has(key) && byMedia.get(key) !== absolute(entry)) onlyMedia = false;
      byMedia.set(key, absolute(entry));
    }
    const { file, rule } = styles.own.find(({ rule }) => rule.declarations.position?.css === "absolute") ??
      styles.own.find(({ rule }) => rule.declarations.position)!;
    return { media: onlyMedia, file, value: rule.declarations.position };
  }
  const seen = new Set<CssValue>();
  const fail = (found: { file: string; value: CssValue }) => {
    if (seen.has(found.value)) return;
    seen.add(found.value);
    report("KCSS0023", {}, found.file, found.value);
  };
  const flat = (nodes: UiNode[]): UiNode[] => nodes.flatMap(node => node.kind === "fragment" ? flat(node.children) : [node]);
  for (const view of views) {
    /** `direct`: a child of an element, which the emitter can move. */
    const walk = (node: UiNode, direct: boolean): void => {
      if (node.kind === "fragment") node.children.forEach(child => walk(child, direct));
      else if (node.kind === "conditional") [node.yes, node.no].forEach(child => walk(child, false));
      else if (node.kind === "callback") walk(node.body, false);
      else if (node.kind !== "tag") return;
      else if (node.category === "flow") {
        const inner = flat(node.children);
        const only = node.name === "Show" && direct && !node.attributes.fallback && inner.length === 1 &&
          inner[0].kind === "tag" && inner[0].category === "primitive" ? inner[0] : undefined;
        if (only) {
          const found = changes(only, view);
          if (found && !found.media) fail(found);
          only.children.forEach(child => walk(child, true));
        } else inner.forEach(child => walk(child, false));
        for (const value of Object.values(node.attributes)) if (value.kind === "node") walk(value.node, false);
      } else {
        const found = changes(node, view);
        if (found && !(direct && (node.category === "primitive" || found.media))) {
          // The root of a component answers to its callers, not to the component itself.
          if (!roots.has(node) || node.category === "component") fail(found);
        }
        const container = node.category === "primitive";
        node.children.forEach(child => walk(child, container));
        for (const value of Object.values(node.attributes)) if (value.kind === "node") walk(value.node, false);
      }
    };
    const roots = new Set<UiNode>(view.components.map(component => component.body));
    for (const component of view.components) walk(component.body, false);
  }
}

/**
 * KCSS0024: `pointer-events: none` over controls. A plain element takes no pointer input anyway,
 * so the declaration holds there; a `Button` or an `Input` inside it would still take clicks.
 */
function blockedPointers(views: UiModule[], css: CssIr, report: Report) {
  const components = new Map<string, UiNode>(views.flatMap(view => view.components.map(component =>
    [`${view.file}::${component.name}`, component.body] as [string, UiNode])));
  const controls = (node: UiNode, visited: Set<string>): boolean => {
    if (node.kind === "fragment") return node.children.some(child => controls(child, visited));
    if (node.kind === "conditional") return controls(node.yes, visited) || controls(node.no, visited);
    if (node.kind === "callback") return controls(node.body, visited);
    // What a caller passes as children is not known here.
    if (node.kind === "slot") return true;
    if (node.kind !== "tag") return false;
    if (node.name === "Button" || node.name === "Input") return true;
    const key = `${node.componentFile}::${node.name}`;
    const body = node.category === "component" && !visited.has(key) ? components.get(key) : undefined;
    return Boolean(body && controls(body, visited.add(key))) || node.children.some(child => controls(child, visited)) ||
      Object.values(node.attributes).some(value => value.kind === "node" && controls(value.node, visited));
  };
  const seen = new Set<CssValue>();
  forEachPrimitive(views, css, (node, sheets) => {
    const styles = elementStyles(node, css, sheets);
    // The cascade decides: a later `auto` takes the declaration back.
    if (!styles?.worlds.some(({ declarations }) => declarations["pointer-events"]?.css === "none")) return;
    const found = styles.own.find(({ rule }) => rule.declarations["pointer-events"]?.css === "none");
    if (!found) return;
    const value = found.rule.declarations["pointer-events"];
    if (seen.has(value) || !controls(node, new Set())) return;
    seen.add(value);
    report("KCSS0024", { property: "pointer-events", value: "none" }, found.file, value);
  });
}
