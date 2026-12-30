import { callerAxes, conditionFates, latePaint, readsLate, type Fates, type LateWriter } from "./late.ts";
import { composableReads, plainKt } from "./composable-reads.ts";
import { readsTheme, themeRef, THEME_SET } from "./styles/theme-colors.ts";
import { isKilnConstant } from "./constant.ts";
import { outputName } from "@plasma-media/kiln-core/ir";
import { usedFontFaces, type CssIr, type CssModule, type Keyframes, type MediaCondition } from "@plasma-media/kiln-core/style";
import { alwaysReadProps, memoChecks, type MemoChecks, type Probe } from "./memo-checks.ts";
import { emitKotlinModule, kotlinFileNameForModule, kotlinPackageForModule, ktIdent, ktNullableType, ktUserIdent, ktValueName, type KotlinFragments } from "./logic.ts";
import type { LogicExpr, LogicModule, LogicStmt, LogicType } from "@plasma-media/kiln-core/logic";
import { safeIdentifier, serialize } from "@plasma-media/kiln-core/ir";
import { findAncestors, forKeyMode, showExitDurationMs, svgPaintRef, type AncestorCondition, type UiComponent, type UiInlineSize, type UiInlineStyle, type UiModule,
  type UiNode, type UiValue,
  updateBoundaries, constantProps, unchanging } from "@plasma-media/kiln-core/parse";
import {
  analyzeElementStyles,
  isAllZeroEdges,
  ktShadowShape,
  ktDouble,
  ktDp,
    ktFloat,
  ktLenDp,
  ktLineBreak,
  ktTextStyle,
  parseColor,
  parseLength,
  textBits,
  resolveDeclarations,
  type ParsedLength,
  type ResolvedElementStyle,
} from "./styles/styles.ts";
import {
  ktAlignEnum,
  ktColumnArrangement,
  ktKilnFlexStyleExpr,
  ktPaintGroup,
  ktPaintGroups,
  ktResolveLenDouble,
  ktRowArrangement,
  pickStockContainer,
  resolveStaticLength,
  resolveStaticOuterSize,
  staticContentMain,
  isLengthZero,
  styleUsesPercent,
  trySimpleAbsoluteModifier,
  insetsWithMargins,
  type ContainerKind,
  type FlowChildSummary,
  type ParentLayoutContext,
} from "./styles/layout.ts";
import {
  ElementRules, LAYOUT_CSS_PROPS, maxVariantAxes, paintsAbove,
  StyleAxisLimitError,
  StyleVariants,
  booleanExpression,
  decisionAxes,
  evaluateDecision,
  mediaAxisId,
  mediaKey,
  withMaxLines,
  type VariantAxis,
  type World,
} from "./styles/variants.ts";
import { applyMotion, CALLER_PROPERTIES, MOTION_PROPS, type Channel } from "./styles/motion.ts";
import { planPaintCover, type CoverGroup, type CoverPlan } from "./paint-cover.ts";

export const uiPackage = (file: string) =>
  "kiln.generated." + outputName(file).split("/").map(segment => "m_" + safeIdentifier(segment)).join(".");

const sideNames = ["top", "right", "bottom", "left"];
/** Border width of one side as a Kotlin `Double`, constant or animated. */
function borderKt(s: ResolvedElementStyle, index: number): string {
  const animated = s.dyn?.[`border-${sideNames[index]}-width`];
  return animated ? `(${animated}).toDouble()` : ktDouble(s.borderWidths[index]);
}
/** `weight` needs a positive value, also while `flex-grow` is animated towards zero. */
const weightKt = (s: ResolvedElementStyle) =>
  s.dyn?.["flex-grow"] ? `(${s.dyn["flex-grow"]}).coerceAtLeast(0.000001f)` : ktFloat(s.grow);

const ktStr = (value: string) => JSON.stringify(value).replaceAll("$", "\\$");
const propGetter = (name: string) => ktIdent(`__kiln_prop_${name}`);

/** KILN-17: a property passed on as a value when its type is a function (an event handler). */
function isFunctionProp(type: LogicType): boolean {
  let current = type;
  while (current.kind === "nullable") current = current.inner;
  return current.kind === "function";
}

/**
 * KILN-17: runtime functions which compose only inside a `@Composable` scope, and composition
 * locals: reading them inside a deferred property lambda would run outside composition.
 */
const COMPOSABLE_ONLY_CALLS = new Set([
  "rememberQueryClient", "rememberQuery", "rememberInfiniteQuery",
  "kilnUi_useQuery", "kilnUi_useInfiniteQuery", "kilnUi_useNavigate", "kilnUi_useGoBack",
  "kilnUi_useBackHandler", "kilnUi_useKeyHandler", "kilnUi_useRouteParams", "kilnUi_useSearch", "kilnUi_useRouteContext",
  "kilnUi_useTvMode", "kilnUi_useWindowClass",
  "kilnIsFocusVisible", "rememberKilnViewport", "rememberKilnTimers", "rememberKilnFontFamily",
  "rememberKilnFloatTransition", "kilnUiOwner", "kilnUi_createSignal", "kilnUi_createMemo",
  "kilnUi_createEffect", "kilnUiAsyncHandler", "kilnUi_useContext", "kilnUi_useQueryClient", "kilnUiHasContexts",
  "kilnUiMemosReady", "kilnUiMemosHadValue", "kilnUiProbe",
]);

/** Whether an expression contains a call allowed only in `@Composable`, or a composition local read. */
function needsComposableEvaluation(expr: LogicExpr): boolean {
  let found = false;
  const walk = (value: unknown): void => {
    if (found || !value || typeof value !== "object") return;
    if (Array.isArray(value)) { value.forEach(walk); return; }
    const node = value as Record<string, unknown>;
    if (node.kind === "call") {
      const callee = node.callee as Record<string, unknown> | undefined;
      if (callee?.kind === "ident" && typeof callee.name === "string" && COMPOSABLE_ONLY_CALLS.has(callee.name)) {
        found = true;
        return;
      }
    }
    if (node.kind === "ident" && typeof node.name === "string" && node.name.startsWith("Local")) found = true;
    Object.values(node).forEach(walk);
  };
  walk(expr);
  return found;
}

/** Whether evaluating an expression in composition reads one of the accessors; handlers do not. */
function readsDuringComposition(value: unknown, ids: ReadonlySet<number>): boolean {
  if (!value || typeof value !== "object") return false;
  const node = value as Record<string, unknown>;
  if (node.kind === "arrowFn") return false;
  if (node.kind === "ident") return ids.has(node.symbolId as number);
  return Object.values(node).some(item => readsDuringComposition(item, ids));
}

function windowAccessors(setup: UiComponent["setup"], hooks: ReadonlySet<string>): Set<number> {
  const ids = new Set<number>();
  for (const stmt of setup) {
    if (stmt.kind !== "varDecl" || stmt.init.kind !== "call" || stmt.init.callee.kind !== "ident") continue;
    const name = stmt.init.callee.name;
    // A memo is a `() -> value`: its body reads, so the reader of the memo depends on the window.
    const memoBody = name === "kilnUi_createMemo" && stmt.init.args[0]?.kind === "arrowFn" ? stmt.init.args[0].body : undefined;
    if (name === "kilnUi_useTvMode" || name === "kilnUi_useWindowClass" || hooks.has(name) ||
        memoBody && readsDuringComposition(memoBody, ids)) ids.add(stmt.symbolId);
  }
  return ids;
}

/** The expressions which a primitive or a text evaluates itself; child elements answer for their own. */
function elementReads(node: UiNode, ids: ReadonlySet<number>): boolean {
  if (node.kind === "value") return readsDuringComposition(node.expression, ids);
  if (node.kind !== "tag" || node.category !== "primitive") return false;
  return Object.values(node.attributes).some(value =>
    value.kind === "value" ? readsDuringComposition(value.expression, ids)
      : value.kind === "classes" && value.entries.some(entry => readsDuringComposition(entry.test, ids))) ||
    node.children.some(child => child.kind === "value" && readsDuringComposition(child.expression, ids));
}

interface ComponentRootMeta {
  component: UiComponent;
  moduleFile: string;
  /** The stylesheets of its file. */
  styles: ModuleStyles;
  /** Rules of the root element, when the component has a single primitive root. */
  rules: (() => ElementRules) | null;
  variants: ResolvedElementStyle[];
  isText: boolean;
  isEmptyLeaf: boolean;
  isSinglePrimitiveRoot: boolean;
  /**
   * Parent-scope properties of the root depend on something only the component knows: a class, a state or
   * the size in its `style`.
   */
  needsParent: boolean;
  /** `style={{ width, height }}` of the root. */
  inline?: UiInlineStyle;
  /** Running values of the root which its caller applies: the component hands them over through `__kilnParent`. */
  motion: CallerChannel[];
  /** `z-index` depends on a class or state, so the component applies it itself. */
  ownsZIndex: boolean;
}

/** The style of a component root in motion as its caller sees it, with the target it moves to. */
type InMotion = ResolvedElementStyle & { atRest: ResolvedElementStyle };

interface CallerChannel {
  channel: Channel;
  peak: number;
  /** The component hands over the state of the transition, not its number: the caller reads it late. */
  state: boolean;
}

const RUNNING_STATE = "androidx.compose.runtime.State<Float>";

/** Sizes of an item which the runtime reads from a state while measuring (KILN-93). */
const LATE_SIZES: ReadonlySet<string> = new Set(["width", "height", "flex-basis"]);

/** The state behind a length which is exactly the running value of one transition. */
function runningState(length: ParsedLength | null): string | null {
  if (!length?.dyn?.dp || length.dyn.pct || length.percent != null) return null;
  return /^(__kiln_(?:an_|mv)\d*)\.value\.toDouble\(\)$/.exec(length.dyn.dp)?.[1] ?? null;
}

/**
 * What `transition` and `animation` of a component root change in the sizes and offsets its caller
 * applies. The same selection as the component makes, without keeping the code.
 */
function callerMotion(rules: ElementRules, where: string, tag: string, keyframes: Keyframes[]): CallerChannel[] {
  const found = new Map<Channel, Omit<CallerChannel, "channel">>();
  let variants = rules.variants(where);
  if (variants.every(s => s.isHidden)) return [];
  variants = variants.restrict(s => !s.isHidden);
  applyMotion({
    variants,
    motionAt: world => rules.motionAt(world, keyframes),
    startingAt: rules.hasStarting ? world => rules.at(world, true).style : undefined,
    keyframes,
    tag,
    name: prefix => prefix,
    line: () => {},
    patched: (channel, peak, running) => {
      // The last patch is what the style reads: an animation goes over a transition.
      if (CALLER_PROPERTIES.has(channel.property)) found.set(channel, {
        peak: Math.max(peak, found.get(channel)?.peak ?? 0),
        state: channel.half === "dp" && LATE_SIZES.has(channel.property) && /^__kiln_an_\.value$/.test(running),
      });
    },
  });
  return [...found].map(([channel, rest]) => ({ channel, ...rest }));
}

interface ModuleStyles {
  file: string;
  css: CssIr | undefined;
  ownSheets: CssModule[];
  keyframes: Keyframes[];
  lineStarts: number[];
}

type Tag = Extract<UiNode, { kind: "tag" }>;

/** The sizes of `style` as Kotlin expressions. */
interface InlineKt { width?: { unit: "px" | "%"; kt: string }; height?: { unit: "px" | "%"; kt: string } }

/** A button whose content is text only: one centred label instead of a container. */
function textButton(node: Tag): boolean {
  const text = (child: UiNode): boolean => child.kind === "value" || child.kind === "conditional" && text(child.yes) && text(child.no) ||
    child.kind === "fragment" && child.children.length > 0 && child.children.every(text);
  return node.name === "Button" && node.children.length > 0 && node.children.every(text);
}

/** Whether `{props.children}` puts its content among the children of the element which has these nodes. */
function holdsSlot(nodes: UiNode[]): boolean {
  return nodes.some(node => node.kind === "slot" || node.kind === "fragment" && holdsSlot(node.children) ||
    node.kind === "conditional" && holdsSlot([node.yes, node.no]) || node.kind === "callback" && holdsSlot([node.body]) ||
    node.kind === "tag" && node.category !== "primitive" && holdsSlot([...node.children,
      ...Object.values(node.attributes).flatMap(value => value.kind === "node" ? [value.node] : [])]));
}

/** Primitives which are a block in the DOM, so their `width: auto` takes the whole containing block. */
const blockPrimitives = new Set(["Box", "Text", "Scroll", "FocusGroup", "VirtualList", "Overlay"]);
const fillsContainingBlock = (s: ResolvedElementStyle) =>
  s.width === null && s.display !== "inline-flex" && s.display !== "inline-block" && s.position !== "absolute";

/** Whether the only root element of a component has, in some variant, the width of its container. */
/** The sizes of `style`, when it has any. */
function inlineSizes(node: UiNode): UiInlineStyle | undefined {
  const attr = node.kind === "tag" ? node.attributes.style : undefined;
  return attr?.kind === "style" && (attr.style.width || attr.style.height) ? attr.style : undefined;
}

/** For the layout of its siblings an element with a size in `style` is sized, whatever its value. */
function withInlineSizes(variants: ResolvedElementStyle[], inline: UiInlineStyle | undefined): ResolvedElementStyle[] {
  if (!inline) return variants;
  const sized = (size: UiInlineSize) => ({ dp: 0, percent: size.unit === "%" ? 0 : null, dyn: {} });
  return variants.map(v => ({
    ...v,
    ...(inline.width ? { width: sized(inline.width) } : {}),
    ...(inline.height ? { height: sized(inline.height) } : {}),
  }));
}

function screenRootFills(styles: ModuleStyles, component: UiComponent): boolean {
  const body = component.body;
  return body.kind === "tag" && body.category === "primitive" && blockPrimitives.has(body.name) &&
    !inlineSizes(body)?.width && rulesOf(styles, body).variants(whereOf(styles, body)).any(fillsContainingBlock);
}

function rootPadsByPercent(styles: ModuleStyles, component: UiComponent): boolean {
  const body = component.body;
  return body.kind === "tag" && body.category === "primitive" &&
    rulesOf(styles, body).variants(whereOf(styles, body)).any(s => s.padding.some(length => length?.percent != null));
}

/** What a component is made of at its root: through fragments, conditions and control flow. */
function rootTags(node: UiNode, found: Tag[] = []): Tag[] {
  if (node.kind === "fragment") node.children.forEach(child => rootTags(child, found));
  else if (node.kind === "conditional") [node.yes, node.no].forEach(child => rootTags(child, found));
  else if (node.kind === "callback") rootTags(node.body, found);
  else if (node.kind === "tag" && node.category === "flow") {
    node.children.forEach(child => rootTags(child, found));
    for (const value of Object.values(node.attributes)) if (value.kind === "node") rootTags(value.node, found);
  } else if (node.kind === "tag") found.push(node);
  return found;
}

const pageSets = new WeakMap<UiModule[], Set<string>>();

/**
 * Called components which are also a screen, or what a screen is wrapped in, and whose root takes something
 * from the window: they get a second function, `Page_X`, placed by the page and not by a caller.
 */
function pageVariants(modules: UiModule[], css: CssIr | undefined): Set<string> {
  let found = pageSets.get(modules);
  if (found) return found;
  const pages = found = new Set<string>();
  const called = calledComponents(modules);
  const visit = (module: UiModule, component: UiComponent, seen: Set<UiComponent>): boolean => {
    if (seen.has(component)) return false;
    seen.add(component);
    const styles = moduleStyles(module, css);
    let needs = false;
    for (const tag of rootTags(component.body)) {
      if (tag.category === "primitive") {
        needs ||= tag.name !== "Overlay" && rulesOf(styles, tag).variants(whereOf(styles, tag))
          .any(style => styleUsesPercent(style) || style.position === "absolute");
      } else if (tag.category === "component") {
        const inner = modules.find(m => m.file === tag.componentFile);
        const target = inner?.components.find(c => c.name === tag.name);
        if (inner && target) needs = visit(inner, target, seen) || needs;
      }
    }
    if (needs && called.has(`${module.file}::${component.name}`)) pages.add(`${module.file}::${component.name}`);
    return needs;
  };
  for (const module of modules) {
    for (const component of module.components) if (component.exported) visit(module, component, new Set());
  }
  return pages;
}

/** Whether `{props.children}` is the root of a component, with no element of its own around it. */
function slotAtRoot(node: UiNode): boolean {
  if (node.kind === "slot") return true;
  if (node.kind === "fragment") return node.children.some(slotAtRoot);
  if (node.kind === "conditional") return slotAtRoot(node.yes) || slotAtRoot(node.no);
  if (node.kind === "callback") return slotAtRoot(node.body);
  return node.kind === "tag" && node.category === "flow" && node.children.some(slotAtRoot);
}

/** Whether `{props.children}` is laid out by the parent of the call, through any number of components. */
function rootSlot(owner: UiModule, component: UiComponent, modules: UiModule[], seen: Set<UiComponent>): boolean {
  if (seen.has(component)) return false;
  seen.add(component);
  const visit = (node: UiNode): boolean => {
    if (node.kind === "slot") return true;
    if (node.kind === "fragment") return node.children.some(visit);
    if (node.kind === "conditional") return visit(node.yes) || visit(node.no);
    if (node.kind === "callback") return visit(node.body);
    if (node.kind !== "tag") return false;
    if (node.category === "flow") {
      return node.children.some(visit) || Object.values(node.attributes).some(v => v.kind === "node" && visit(v.node));
    }
    if (node.category !== "component" || !node.children.some(visit)) return false;
    const inner = modules.find(found => found.file === node.componentFile);
    const target = inner?.components.find(found => found.name === node.name);
    return Boolean(inner && target && rootSlot(inner, target, modules, seen));
  };
  return visit(component.body);
}

/**
 * Whether a call of a component leaves something in it to the block of the call: the padding in % of its
 * root, or content passed through it with no element around.
 */
function readsContaining(modules: UiModule[], css: CssIr | undefined, module: UiModule, component: UiComponent,
  seen = new Set<UiComponent>()): boolean {
  if (seen.has(component)) return false;
  seen.add(component);
  if (rootPadsByPercent(moduleStyles(module, css), component)) return true;
  if (slotAtRoot(component.body) && slotsWithBasis(modules, css).has(`${module.file}::${component.name}`)) return true;
  return rootTags(component.body).some(tag => {
    if (tag.category !== "component") return false;
    const inner = modules.find(found => found.file === tag.componentFile);
    const target = inner?.components.find(found => found.name === tag.name);
    return Boolean(inner && target && readsContaining(modules, css, inner, target, seen));
  });
}

/** Opens the page of a screen: what holds its root, measured so that percentages have a width to be of. */
const PAGE_OPEN = "BoxWithConstraints(modifier = Modifier.fillMaxWidth().kilnSubcomposed()) {";

/** A basis, which a measured element may not have, as the `Double` of `KilnContaining`. */
const knownDp = (basis: string | null) =>
  basis === null ? "Double.NaN" : /^[\d.]+$/.test(basis) ? basis : `((${basis}) as Double? ?: Double.NaN)`;

export function moduleStyles(mod: UiModule, css: CssIr | undefined): ModuleStyles {
  const imported = new Set(mod.imports.flatMap(i => i.css ? [i.css] : []));
  const ownSheets = (css?.modules ?? []).filter(sheet => imported.has(sheet.file));
  return {
    file: mod.file,
    css,
    ownSheets,
    keyframes: ownSheets.flatMap(sheet => sheet.keyframes),
    lineStarts: mod.logic.lineStarts,
  };
}

const calledSets = new WeakMap<UiModule[], Set<string>>();

/** Components some other component renders as a tag: their caller places them. The rest are screens. */
function calledComponents(modules: UiModule[]): Set<string> {
  let found = calledSets.get(modules);
  if (found) return found;
  const called = found = new Set<string>();
  const walk = (node: UiNode): void => {
    if (node.kind === "fragment") node.children.forEach(walk);
    else if (node.kind === "conditional") [node.yes, node.no].forEach(walk);
    else if (node.kind === "callback") walk(node.body);
    else if (node.kind === "tag") {
      if (node.category === "component") called.add(`${node.componentFile}::${node.name}`);
      node.children.forEach(walk);
      for (const value of Object.values(node.attributes)) if (value.kind === "node") walk(value.node);
    }
  };
  for (const module of modules) for (const component of module.components) walk(component.body);
  calledSets.set(modules, called);
  return called;
}

const basisSlotSets = new WeakMap<UiModule[], Set<string>>();

/**
 * Components whose `{props.children}` is given something which takes a size from what holds it: the element
 * around the slot measures itself and tells the content, which the caller emits without seeing that element.
 */
function slotsWithBasis(modules: UiModule[], css: CssIr | undefined): Set<string> {
  let found = basisSlotSets.get(modules);
  if (found) return found;
  const keys = found = new Set<string>();
  const componentAt = (node: Tag) => {
    const module = modules.find(m => m.file === node.componentFile);
    const component = module?.components.find(c => c.name === node.name);
    return module && component ? { module, component } : null;
  };
  const inside = (node: UiNode): UiNode[] => node.kind === "fragment" ? node.children
    : node.kind === "conditional" ? [node.yes, node.no] : node.kind === "callback" ? [node.body]
    : node.kind === "tag" ? [...node.children,
      ...Object.values(node.attributes).flatMap(value => value.kind === "node" ? [value.node] : [])] : [];
  const needs = (node: UiNode, module: UiModule, seen: Set<UiComponent>): boolean => {
    if (node.kind === "tag" && node.category === "component") {
      const target = componentAt(node);
      if (target && !seen.has(target.component) &&
          needs(target.component.body, target.module, new Set([...seen, target.component]))) return true;
    }
    if (node.kind === "tag" && node.category === "primitive") {
      const styles = moduleStyles(module, css);
      // Only the element itself: what is below it has it as its containing block.
      return rulesOf(styles, node).variants(whereOf(styles, node))
        .any(style => styleUsesPercent(style) || style.position === "absolute");
    }
    return inside(node).some(child => needs(child, module, seen));
  };
  const calls = (node: UiNode, visit: (call: Tag) => void): void => {
    if (node.kind === "tag" && node.category === "component") visit(node);
    for (const child of inside(node)) calls(child, visit);
  };
  for (const module of modules) for (const component of module.components) {
    calls(component.body, call => {
      if (call.children.some(child => needs(child, module, new Set()))) keys.add(`${call.componentFile}::${call.name}`);
    });
  }
  // A component which passes its own `children` on leaves the measuring to the one it passes them to.
  for (const key of keys) {
    const [file, name] = key.split("::");
    const component = modules.find(m => m.file === file)?.components.find(c => c.name === name);
    if (component) calls(component.body, call => {
      if (holdsSlot(call.children)) keys.add(`${call.componentFile}::${call.name}`);
    });
  }
  return keys;
}

/** `file:line` of a node, for internal compiler errors. */
export function whereOf(styles: ModuleStyles, node: UiNode): string {
  const start = node.span?.start ?? 0;
  return `${styles.file}:${Math.max(1, styles.lineStarts.filter(line => line <= start).length)}`;
}

const raisedTags = new WeakSet<Tag>();

/** `.a:state .b` (KILN-52): what each element asks of the elements above it, and what they are asked for. */
const conditionsAbove = new WeakMap<Tag, AncestorCondition[]>();
/**
 * KILN-94: for tests. How many frames have been tried; with `disabled` none is, which is what the
 * output of elements whose frames all fail has to be equal to.
 */
export const framing = { attempts: 0, disabled: false };

const askedOf = new WeakMap<Tag, Map<string, { scoped: string; state: string }>>();
/** The Kotlin of every condition which an element above has declared, by `ancestorKey`. */
const ancestorStates = new WeakMap<Tag, Map<string, string>>();

function markAncestors(modules: UiModule[], css: CssIr | undefined): void {
  if (!css) return;
  const { conditions, needs } = findAncestors(modules, css);
  for (const [node, list] of conditions) conditionsAbove.set(node, list);
  for (const [node, asked] of needs) askedOf.set(node, asked);
}

/**
 * Marks the elements which CSS draws above a later sibling and which the order of composition would
 * draw below it: positioned ones and stacking contexts followed by plain ones.
 */
function markRaised(modules: UiModule[], css: CssIr | undefined): void {
  const sheets = new Map(modules.map(module => [module.file, moduleStyles(module, css)]));
  const components = new Map<string, { styles: ModuleStyles; body: UiNode }>(modules.flatMap(module =>
    module.components.map(component => [`${module.file}::${component.name}`,
      { styles: sheets.get(module.file)!, body: component.body }] as [string, { styles: ModuleStyles; body: UiNode }])));
  interface Item { tags: Tag[]; above: boolean; plain: boolean }
  /** The elements a node puts into its parent, in the order of the document. */
  const items = (node: UiNode, styles: ModuleStyles, visited: Set<string>): Item[] => {
    if (node.kind === "fragment") return node.children.flatMap(child => items(child, styles, visited));
    if (node.kind === "conditional") return [node.yes, node.no].flatMap(child => items(child, styles, visited));
    if (node.kind === "callback") return items(node.body, styles, visited);
    if (node.kind !== "tag") return [];
    if (node.category === "flow") {
      const fallback = node.attributes.fallback;
      return [...node.children, ...(fallback?.kind === "node" ? [fallback.node] : [])]
        .flatMap(child => items(child, styles, visited));
    }
    if (node.category === "component") {
      const key = `${node.componentFile}::${node.name}`;
      const found = components.get(key);
      return found && !visited.has(key) ? items(found.body, found.styles, new Set([...visited, key])) : [];
    }
    const variants = rulesOf(styles, node).variants(whereOf(styles, node));
    const above = variants.any(s => !s.isHidden && paintsAbove(s) && !s.zIndex);
    const plain = variants.any(s => !s.isHidden && !paintsAbove(s) && !s.zIndex);
    return [{ tags: [node], above, plain }];
  };
  const walk = (node: UiNode, styles: ModuleStyles): void => {
    if (node.kind === "fragment") node.children.forEach(child => walk(child, styles));
    else if (node.kind === "conditional") [node.yes, node.no].forEach(child => walk(child, styles));
    else if (node.kind === "callback") walk(node.body, styles);
    else if (node.kind === "tag") {
      if (node.category !== "flow") {
        const list = node.children.flatMap(child => items(child, styles, new Set()));
        let plainLater = false;
        for (let i = list.length - 1; i >= 0; i--) {
          if (list[i].above && plainLater) for (const tag of list[i].tags) raisedTags.add(tag);
          plainLater ||= list[i].plain;
        }
      }
      node.children.forEach(child => walk(child, styles));
      for (const value of Object.values(node.attributes)) if (value.kind === "node") walk(value.node, styles);
    }
  };
  for (const module of modules) for (const component of module.components) walk(component.body, sheets.get(module.file)!);
}

export function rulesOf(styles: ModuleStyles, node: Tag): ElementRules {
  const cls = collectClassScoped(node.attributes.class, styles.css);
  // Only imported sheets can match, so the cascade need not look at the rest of the project.
  const rules = new ElementRules(styles.css && { ...styles.css, modules: styles.ownSheets }, styles.ownSheets, node.name,
    `${styles.file}:${node.span?.start}`,
    cls.baseScoped, cls.conditionals, node.attributes.disabled ? [] : ["disabled"],
    (conditionsAbove.get(node) ?? []).map(({ key, from }) => {
      // Empty until the element above is declared: the styles are analysed before.
      const given = from.map(above => ancestorStates.get(above)?.get(key)).filter(kt => kt !== undefined);
      return { key, kt: given.length > 1 ? `(${given.join(" || ")})` : given[0] ?? "" };
    }), styles.css);
  if (node.inBlock) rules.inBlock = node.name;
  rules.raised = raisedTags.has(node);
  return rules;
}

/** Properties of a component root which the caller turns into modifiers of its own layout scope. */
function parentSignature(s: ResolvedElementStyle): string {
  return JSON.stringify([
    s.grow, s.shrink, s.basis, s.alignSelf, s.margin, s.position, s.inset, s.width, s.height,
    s.minWidth, s.minHeight, s.maxWidth, s.maxHeight, s.aspectRatio, s.boxSizing,
    s.boxSizing === "content-box" ? [s.padding, s.borderWidths] : null,
  ]);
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

/** Built once per project: every module asks about the components of the others. */
const componentMetaMaps = new WeakMap<UiModule[], Map<string, ComponentRootMeta>>();

function buildComponentMetaMap(modules: UiModule[], css: CssIr | undefined): Map<string, ComponentRootMeta> {
  const cached = componentMetaMaps.get(modules);
  if (cached) return cached;
  markRaised(modules, css);
  markAncestors(modules, css);
  const map = new Map<string, ComponentRootMeta>();
  for (const mod of modules) {
    const styles = moduleStyles(mod, css);
    for (const comp of mod.components) {
      const key = `${mod.file}::${comp.name}`;
      const body = comp.body;
      if (body.kind === "tag" && body.category === "primitive") {
        const rules = rulesOf(styles, body);
        const variants = rules.variants(whereOf(styles, body));
        const dependsOnOwnState = (project: (s: ResolvedElementStyle) => string) =>
          decisionAxes(variants.decide(project)).some(axis => axis.kind !== "media");
        const motion = callerMotion(rules, whereOf(styles, body), body.name, styles.keyframes);
        map.set(key, {
          component: comp,
          moduleFile: mod.file,
          styles,
          motion,
          rules: () => rulesOf(styles, body),
          variants: withInlineSizes(variants.stylesFor(LAYOUT_CSS_PROPS), inlineSizes(body)),
          inline: inlineSizes(body),
          isText: body.name === "Text",
          isEmptyLeaf: body.children.length === 0 && body.name !== "Text" && body.name !== "Image" && body.name !== "Input",
          isSinglePrimitiveRoot: true,
          needsParent: Boolean(inlineSizes(body)) || motion.length > 0 || dependsOnOwnState(parentSignature),
          ownsZIndex: dependsOnOwnState(s => String(s.zIndex)),
        });
      } else {
        const empty = resolveDeclarations({}, "Box");
        map.set(key, {
          component: comp,
          moduleFile: mod.file,
          styles,
          motion: [],
          rules: null,
          // `<></>` renders nothing: a component of effects only is no item of any layout.
          variants: body.kind === "fragment" && !body.children.length ? [] : [empty],
          isText: false,
          isEmptyLeaf: false,
          isSinglePrimitiveRoot: false,
          needsParent: false,
          ownsZIndex: false,
        });
      }
    }
  }
  componentMetaMaps.set(modules, map);
  return map;
}

/**
 * KILN-25: components which some caller puts under `align-items: baseline`. Their root has to
 * report the CSS baseline, which only a `KilnFlex` does.
 */
function baselineComponents(modules: UiModule[], css: CssIr | undefined): Set<string> {
  let found = baselineSets.get(modules);
  if (found) return found;
  baselineSets.set(modules, found = new Set());
  const within = new Set<string>();
  const transparent = new Map<string, () => void>();
  const walks: (() => void)[] = [];
  for (const mod of modules) {
    const styles = moduleStyles(mod, css);
    const visit = (node: UiNode, aligned: boolean): void => {
      if (node.kind === "fragment") node.children.forEach(child => visit(child, aligned));
      else if (node.kind === "conditional") { visit(node.yes, aligned); visit(node.no, aligned); }
      else if (node.kind === "callback") visit(node.body, aligned);
      else if (node.kind !== "tag") return;
      else if (node.category === "component") {
        const key = `${node.componentFile}::${node.name}`;
        // The roots of a transparent component, and what is passed to it, are items of the same parent.
        const through = aligned && transparent.has(key);
        if (aligned && !within.has(key)) {
          within.add(key);
          const found = transparent.get(key);
          if (found) found();
        }
        node.children.forEach(child => visit(child, through));
      } else {
        const inner = node.category === "flow" ? aligned
          : rulesOf(styles, node).variants(whereOf(styles, node)).any(s => s.alignItems === "baseline");
        node.children.forEach(child => visit(child, inner));
        for (const value of Object.values(node.attributes)) if (value.kind === "node") visit(value.node, inner);
      }
    };
    for (const component of mod.components) {
      if (component.body.kind !== "tag" || component.body.category !== "primitive") {
        transparent.set(`${mod.file}::${component.name}`, () => visit(component.body, true));
      }
      walks.push(() => visit(component.body, false));
    }
  }
  walks.forEach(walk => walk());
  for (const key of within) found.add(key);
  return found;
}
const baselineSets = new WeakMap<UiModule[], Set<string>>();

type Axis = "v" | "h";

const ownSize = (s: ResolvedElementStyle, axis: Axis) => axis === "v" ? s.height : s.width;

/** Static margins in CSS order; `null` is `auto` or a value only Kotlin knows. */
type Margins = readonly (number | null)[];

/**
 * A negative margin of a flow item whose size is known: the item takes size plus margin in the flow
 * and its content keeps the size, moved out on the side of the margin. `null` when there is none or
 * the size is not ours to fix (content-sized, stretched, growing or shrinking item).
 */
function overlapping(s: ResolvedElementStyle, ctx: ParentLayoutContext, axis: Axis, margins: Margins,
  given: string | null, basis: string | null): { size: string; before: number; after: number; chain: string } | null {
  const [start, end] = axis === "h" ? [margins[3], margins[1]] : [margins[0], margins[2]];
  const before = Math.min(0, start ?? 0);
  const after = Math.min(0, end ?? 0);
  if (!before && !after) return null;
  const main = (axis === "h") === ctx.isRow;
  const stretched = !main && given === null ? stretchedSize(s, ctx, axis, (start ?? 0) + (end ?? 0), margins) : null;
  const size = stretched?.size ?? (main && s.basis !== null ? basis : given);
  if (size === null || (!stretched && size.includes(".kiln"))) return null;
  const definite = (ctx.isRow ? ctx.basisWExpr : ctx.basisHExpr) !== null;
  const flexes = s.grow > 0 || Boolean(s.dyn?.["flex-grow"]) ||
    (ctx.kind === "flex" && !ctx.wraps && definite && !ctx.mainFits &&
      (s.shrink > 0 || Boolean(s.dyn?.["flex-shrink"])));
  if (main && flexes) return null;
  const [dimension, near, far] = axis === "h"
    ? ["Width", "AbsoluteAlignment.Left", "AbsoluteAlignment.Right"] : ["Height", "Alignment.Top", "Alignment.Bottom"];
  const value = stretched?.nullable ? "__s" : size;
  const sized = (less: number) => `.${dimension.toLowerCase()}((${shrunk(value, less)}).dp)`;
  const moved = (align: string) => `.wrapContent${dimension}(${align}, unbounded = true)`;
  let chain = sized(before + after);
  if (before) chain += moved(far) + sized(after);
  if (after) chain += moved(near) + sized(0);
  if (stretched?.nullable) chain = `.let { __m -> (${size})?.let { __s -> __m${chain} } ?: __m.fillMax${dimension}() }`;
  return { size, before, after, chain };
}

/**
 * The size of an item stretched across a parent whose inner size is known: that size less the margins.
 * `nullable` when only run time knows it.
 */
function stretchedSize(s: ResolvedElementStyle, ctx: ParentLayoutContext, axis: Axis, margin: number,
  margins: Margins): { size: string; nullable: boolean } | null {
  const [start, end] = axis === "h" ? [3, 1] : [0, 2];
  const flex = ctx.kind === "row" || ctx.kind === "column" || (ctx.kind === "flex" && !ctx.wraps);
  const align = s.alignSelf === "auto" ? ctx.alignItems : s.alignSelf;
  const bounded = axis === "h" ? s.minWidth || s.maxWidth : s.minHeight || s.maxHeight;
  if (!flex || align !== "stretch" || s.margin[start] === null || s.margin[end] === null ||
    margins[start] === null || margins[end] === null || bounded || s.aspectRatio !== null) return null;
  const known = axis === "h" ? ctx.staticW : ctx.staticH;
  if (known !== null) return { size: ktDouble(Math.max(0, known - margin)), nullable: false };
  const basis = axis === "h" ? ctx.basisWExpr : ctx.basisHExpr;
  return basis === null ? null : { size: `(${basis}).kilnSub(${ktDouble(margin)})`, nullable: true };
}

/** The Kotlin number `size` plus a non-positive `change`, not below zero. */
function shrunk(size: string, change: number): string {
  if (!change) return size;
  const known = Number(size);
  return Number.isFinite(known) ? ktDouble(Math.max(0, known + change)) : `((${size}) - ${ktDouble(-change)}).coerceAtLeast(0.0)`;
}

/**
 * Margins of an absolute element only move it. An axis stretched between two insets is left alone:
 * there a margin also changes the size.
 */
function absoluteShift(s: ResolvedElementStyle, margins: Margins): string {
  if (s.position !== "absolute") return "";
  const along = (start: number, end: number, size: ParsedLength | null) => {
    if (s.inset[start] && s.inset[end] && size === null) return 0;
    return s.inset[start] || !s.inset[end] ? margins[start] ?? 0 : -(margins[end] ?? 0);
  };
  const x = along(3, 1, s.width);
  const y = along(0, 2, s.height);
  return x || y ? `.absoluteOffset(x = ${ktDp(x)}, y = ${ktDp(y)})` : "";
}

/** The margin of an element no parent places; `auto` sides share what is left of the width. */
function screenMargin(s: ResolvedElementStyle, dims: { mTopExpr: string; mRightExpr: string; mBottomExpr: string;
  mLeftExpr: string; margins: Margins }): string {
  const inward = [dims.mTopExpr, dims.mRightExpr, dims.mBottomExpr, dims.mLeftExpr];
  const [top, right, bottom, left] = inward;
  const [outTop, outRight, outBottom, outLeft] = dims.margins.map(value => Math.max(0, -(value ?? 0)));
  let mod = "";
  if (inward.some(expr => expr !== "0.0")) {
    mod += `.absolutePadding(left = (${left}).dp, top = (${top}).dp, right = (${right}).dp, bottom = (${bottom}).dp)`;
  }
  if (outTop || outRight || outBottom || outLeft) {
    mod += `.kilnOutset(${ktDp(outLeft)}, ${ktDp(outTop)}, ${ktDp(outRight)}, ${ktDp(outBottom)})`;
  }
  if ((s.width !== null || s.maxWidth !== null) && (s.margin[1] === null || s.margin[3] === null)) {
    const align = s.margin[1] === null && s.margin[3] === null ? "Alignment.CenterHorizontally" : "AbsoluteAlignment.Right";
    mod += `.fillMaxWidth().wrapContentWidth(${align})`;
  }
  return mod;
}

const maxSize = (s: ResolvedElementStyle, axis: Axis) => axis === "v" ? s.maxHeight : s.maxWidth;
const minSize = (s: ResolvedElementStyle, axis: Axis) => axis === "v" ? s.minHeight : s.minWidth;

/** A size Compose knows without its ancestors: it bounds the subtree along the axis. */
const boundsItself = (s: ResolvedElementStyle, axis: Axis) =>
  [ownSize(s, axis), maxSize(s, axis)].some(length => length !== null && !length.dyn && length.percent === null);

/** Components already found to scroll or not, per axis. */
const scrollCache = new WeakMap<UiModule[], Map<string, boolean>>();

/**
 * Whether a subtree scrolls along `axis` without a size of its own. Compose rejects such a child
 * (`Scroll`, `VirtualList`) inside unbounded constraints, so no ancestor may lift its bound.
 */
const TIMER_BUILTINS = new Set(["global.setTimeout", "global.setInterval", "global.clearTimeout", "global.clearInterval"]);

/** Whether the component's own IR (setup + body tree) contains a global timer call. */
function componentUsesTimers(component: UiComponent): boolean {
  let found = false;
  const walk = (value: unknown): void => {
    if (found || !value || typeof value !== "object") return;
    if (Array.isArray(value)) { value.forEach(walk); return; }
    const obj = value as Record<string, unknown>;
    if (obj.kind === "call" && typeof obj.builtin === "string" && TIMER_BUILTINS.has(obj.builtin)) { found = true; return; }
    Object.values(obj).forEach(walk);
  };
  walk(component.setup);
  walk(component.body);
  return found;
}

function needsBound(
  value: unknown,
  axis: Axis,
  owner: { module: UiModule; component: UiComponent },
  modules: UiModule[],
  css: CssIr | undefined,
  seen: Set<string>,
): boolean {
  if (Array.isArray(value)) return value.some(item => needsBound(item, axis, owner, modules, css, seen));
  if (!value || typeof value !== "object") return false;
  const node = value as UiNode;
  if (node.kind === "slot") return slotNeedsBound(owner, axis, modules, css, seen);
  if (node.kind === "tag" && node.category === "primitive") {
    const styles = moduleStyles(owner.module, css);
    const v = rulesOf(styles, node).variants(whereOf(styles, node));
    if (v.any(s => !s.isHidden) && v.every(s => s.isHidden || boundsItself(s, axis))) return false;
    if (node.name === "Scroll" || node.name === "VirtualList") {
      const direction = node.attributes.direction;
      const horizontal = direction?.kind === "value" && direction.expression.kind === "stringLiteral" &&
        direction.expression.value === "horizontal";
      if (horizontal === (axis === "h")) return true;
    }
  }
  if (node.kind === "tag" && node.category === "component") {
    const key = `${node.componentFile}::${node.name}`;
    const module = modules.find(m => m.file === node.componentFile);
    const component = module?.components.find(c => c.name === node.name);
    if (module && component && !seen.has(key) &&
      needsBound([component.body, component.setup], axis, { module, component }, modules, css, new Set([...seen, key]))) {
      return true;
    }
  }
  return Object.values(value).some(item => needsBound(item, axis, owner, modules, css, seen));
}

/** The content of a slot is whatever its callers pass; without a known caller assume the worst. */
function slotNeedsBound(
  owner: { module: UiModule; component: UiComponent },
  axis: Axis,
  modules: UiModule[],
  css: CssIr | undefined,
  seen: Set<string>,
): boolean {
  const key = `slot ${owner.module.file}::${owner.component.name}`;
  if (seen.has(key)) return false;
  const inner = new Set([...seen, key]);
  let called = false;
  let found = false;
  for (const module of modules) {
    for (const component of module.components) {
      const walk = (value: unknown) => {
        if (found) return;
        if (Array.isArray(value)) return value.forEach(walk);
        if (!value || typeof value !== "object") return;
        const node = value as UiNode;
        if (node.kind === "tag" && node.category === "component" &&
          node.componentFile === owner.module.file && node.name === owner.component.name) {
          called = true;
          found = needsBound(node.children, axis, { module, component }, modules, css, inner);
        }
        Object.values(value).forEach(walk);
      };
      walk([component.body, component.setup]);
    }
  }
  return found || !called;
}

function subtreeNeedsBound(
  node: Tag,
  axis: Axis,
  module: UiModule,
  component: UiComponent,
  modules: UiModule[],
  css: CssIr | undefined,
): boolean {
  let cache = scrollCache.get(modules);
  if (!cache) scrollCache.set(modules, cache = new Map());
  const key = `${module.file}::${node.span?.start}::${axis}`;
  let found = cache.get(key);
  if (found === undefined) {
    cache.set(key, found = needsBound(node.children, axis, { module, component }, modules, css, new Set()));
  }
  return found;
}

/**
 * How the parent places an element along an axis: the side its content keeps when it is larger
 * than the room Compose gives it.
 */
function givenAlign(s: ResolvedElementStyle, ctx: ParentLayoutContext, axis: Axis): "start" | "center" | "end" {
  const inset = axis === "v" ? [s.inset[0], s.inset[2]] : [s.inset[3], s.inset[1]];
  if (s.position === "absolute") return inset[0] === null && inset[1] !== null ? "end" : "start";
  if (!acrossParent(ctx, axis)) return "start";
  const before = s.margin[axis === "v" ? 0 : 3] === null;
  const after = s.margin[axis === "v" ? 2 : 1] === null;
  if (before || after) return before && after ? "center" : before ? "end" : "start";
  const align = s.alignSelf === "auto" ? ctx.alignItems : s.alignSelf;
  return align === "center" ? "center" : align === "end" || align === "flex-end" ? "end" : "start";
}

/** Whether `axis` is the cross axis of the parent's flex layout. */
function acrossParent(ctx: ParentLayoutContext, axis: Axis): boolean {
  const row = ctx.kind === "row" || (ctx.kind === "flex" && ctx.isRow);
  const column = ctx.kind === "column" || (ctx.kind === "flex" && !ctx.isRow);
  return axis === "v" ? row : column;
}

/** Whether the parent, not the content, decides the element's size along an axis. */
function forcedByParent(s: ResolvedElementStyle, ctx: ParentLayoutContext, axis: Axis): boolean {
  if (s.position === "absolute") {
    return axis === "v" ? s.inset[0] !== null && s.inset[2] !== null : s.inset[3] !== null && s.inset[1] !== null;
  }
  if (acrossParent(ctx, axis)) {
    const [before, after] = axis === "v" ? [s.margin[0], s.margin[2]] : [s.margin[3], s.margin[1]];
    const align = s.alignSelf === "auto" ? ctx.alignItems : s.alignSelf;
    return align === "stretch" && ownSize(s, axis) === null && before !== null && after !== null;
  }
  return acrossParent(ctx, axis === "v" ? "h" : "v") && (s.grow > 0 || s.basis !== null);
}

const alignments = {
  v: { start: "Alignment.Top", center: "Alignment.CenterVertically", end: "Alignment.Bottom" },
  h: { start: "Alignment.Start", center: "Alignment.CenterHorizontally", end: "Alignment.End" },
};

/** Measures the content without an upper bound and keeps `align` of it inside the reported size. */
const unboundedContent = (axis: Axis, align: "start" | "center" | "end") =>
  `.wrapContent${axis === "v" ? "Height" : "Width"}(${alignments[axis][align]}, unbounded = true)`;

const forcedParam = (axis: Axis) => `__kilnForced${axis === "v" ? "V" : "H"}`;

/** A CSS size which follows the content: an auto column height, or the width of `inline-flex`. */
function contentSized(s: ResolvedElementStyle, axis: Axis): boolean {
  if (s.direction !== (axis === "v" ? "column" : "row")) return false;
  if (axis === "h" && s.display !== "inline-flex") return false;
  return ownSize(s, axis) === null && maxSize(s, axis) === null && s.aspectRatio === null;
}

/**
 * Axes along which the content of a component root may be larger than the room of its caller: the
 * component cannot see that room, so it always lifts the bound and only asks whether the caller
 * forces the size.
 */
function rootWraps(
  meta: ComponentRootMeta,
  modules: UiModule[],
  css: CssIr | undefined,
  compMeta: Map<string, ComponentRootMeta>,
): Axis[] {
  const body = meta.component.body;
  const module = modules.find(m => m.file === meta.moduleFile)!;
  if (!meta.rules || body.kind !== "tag" || ["Text", "Image", "Input", "VirtualList", "Scroll"].includes(body.name)) return [];
  if (textButton(body)) return [];
  if (!summarizeFlowChildren(body.children, moduleStyles(module, css), compMeta).flowSummaries.length) return [];
  return (["v", "h"] as const).filter(axis => meta.variants.some(s => !s.isHidden && contentSized(s, axis)) &&
    !subtreeNeedsBound(body, axis, module, meta.component, modules, css));
}

/** Media conditions whose Kotlin booleans the component needs: its own and those of called roots. */
function mediaConditionsOf(
  component: UiComponent,
  styles: ModuleStyles,
  compMeta: Map<string, ComponentRootMeta>,
): MediaCondition[] {
  const found = new Map<string, MediaCondition>();
  const walk = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== "object") return;
    const node = value as UiNode;
    if (node.kind === "tag") {
      const rules = node.category === "primitive" ? rulesOf(styles, node)
        : node.category === "component" ? compMeta.get(`${node.componentFile}::${node.name}`)?.rules?.() : undefined;
      for (const media of rules?.media ?? []) found.set(mediaKey(media), media);
    }
    Object.values(value).forEach(walk);
  };
  walk(component.body);
  walk(component.setup);
  return [...found.values()];
}

export function flattenChildren(nodes: UiNode[]): UiNode[] {
  const out: UiNode[] = [];
  for (const n of nodes) {
    if (n.kind === "fragment") out.push(...flattenChildren(n.children));
    else out.push(n);
  }
  return out;
}

/** `scroll-snap-align` of a resolved style; `none` when unset. */
export const snapAlignOf = (s: ResolvedElementStyle): "none" | "start" | "center" | "end" => {
  const value = s.raw["scroll-snap-align"];
  return value === "start" || value === "center" || value === "end" ? value : "none";
};

const capitalized = (value: string) => value[0].toUpperCase() + value.slice(1);

interface Positions { absolute: boolean; flow: boolean; hidden: boolean }

function positionsOfStyles(styles: ResolvedElementStyle[]): Positions {
  const visible = styles.filter(s => !s.isHidden);
  return {
    absolute: visible.some(s => s.position === "absolute"),
    flow: visible.some(s => s.position !== "absolute"),
    hidden: visible.length === 0,
  };
}

export function callbackBody(children: UiNode[]): UiNode[] {
  return children.length === 1 && children[0].kind === "callback"
    ? flattenChildren([children[0].body])
    : flattenChildren(children);
}

export function fallbackNodes(node: Tag): UiNode[] {
  const fallback = node.attributes.fallback;
  if (fallback?.kind !== "node") return [];
  return flattenChildren([fallback.node.kind === "callback" ? fallback.node.body : fallback.node]);
}

/** Whether a node can be out of flow, in flow, or never shown, over all its variants. */
function positionsOf(node: UiNode, styles: ModuleStyles, compMeta: Map<string, ComponentRootMeta>,
  seen: ReadonlySet<string> = new Set()): Positions {
  const inFlow = { absolute: false, flow: true, hidden: false };
  /** Absolute in every branch: it goes to the absolute layer, whichever branch shows. */
  const whole = () => {
    const visible = rootPositions(node, styles, compMeta, new Set()).filter(p => !p.hidden);
    return visible.length && visible.every(p => p.absolute && !p.flow) ? { absolute: true, flow: false, hidden: false } : inFlow;
  };
  if (node.kind === "conditional" || node.kind === "tag" && node.name === "Switch") return whole();
  if (node.kind !== "tag") return inFlow;
  if (node.category === "primitive") {
    const v = rulesOf(styles, node).variants(whereOf(styles, node));
    const hasVisible = v.any(s => !s.isHidden);
    return {
      absolute: v.any(s => !s.isHidden && s.position === "absolute"),
      flow: v.any(s => !s.isHidden && s.position !== "absolute"),
      hidden: !hasVisible,
    };
  }
  const merge = (nodes: Placed[]): Positions => {
    const all = nodes.map(child => positionsOf(child.node, child.styles, compMeta, child.seen));
    const visible = all.filter(p => !p.hidden);
    if (!all.length) return inFlow;
    return {
      absolute: visible.some(p => p.absolute),
      flow: visible.some(p => p.flow),
      hidden: visible.length === 0,
    };
  };
  // `seen`: a component which calls itself under a `Show` is entered once.
  const here = (nodes: UiNode[]) => nodes.flatMap(child => inlined(child, styles, compMeta, seen));
  if (node.category === "component") {
    const meta = compMeta.get(`${node.componentFile}::${node.name}`);
    if (!meta) return inFlow;
    if (meta.isSinglePrimitiveRoot || !meta.variants.length) return positionsOfStyles(meta.variants);
    // A mix of absolute and in-flow roots is a build error.
    return whole();
  }
  if (node.name === "Show" || node.name === "Loading" || node.name === "Errored") {
    const inner = merge(here([...callbackBody(node.children), ...fallbackNodes(node)]));
    // Only a single element can move between the flow container and the absolute layer.
    return inner.absolute && inner.flow && !canMoveShow(node, styles, compMeta)
      ? { ...inner, absolute: false } : inner;
  }
  if (node.name === "For") {
    const inner = merge(here(callbackBody(node.children)));
    return inner.absolute && inner.flow ? { ...inner, absolute: false } : inner;
  }
  return inFlow;
}

/** Positions of every element which a node may put into its parent, through all branches and components. */
function rootPositions(node: UiNode, styles: ModuleStyles, compMeta: Map<string, ComponentRootMeta>,
  seen: ReadonlySet<string>, slot: () => Positions[] = () => []): Positions[] {
  const all = (nodes: UiNode[]) => nodes.flatMap(child => rootPositions(child, styles, compMeta, seen, slot));
  if (node.kind === "fragment") return all(node.children);
  if (node.kind === "conditional") return all([node.yes, node.no]);
  if (node.kind === "callback") return all([node.body]);
  if (node.kind === "slot") return slot();
  if (node.kind !== "tag") return [];
  if (node.category === "flow") {
    return all([...node.children, ...Object.values(node.attributes).flatMap(v => v.kind === "node" ? [v.node] : [])]);
  }
  if (node.category === "primitive") return [positionsOf(node, styles, compMeta)];
  const key = `${node.componentFile}::${node.name}`;
  const meta = compMeta.get(key);
  if (!meta || seen.has(key)) return [];
  if (meta.isSinglePrimitiveRoot) return [positionsOfStyles(meta.variants)];
  return rootPositions(meta.component.body, meta.styles, compMeta, new Set([...seen, key]), () => all(node.children));
}

/** `<Show>` of one element whose position depends on media only can move as a whole. */
function canMoveShow(node: Tag, styles: ModuleStyles, compMeta: Map<string, ComponentRootMeta>): boolean {
  if (node.name !== "Show" || node.attributes.fallback) return false;
  const inner = callbackBody(node.children);
  if (inner.length !== 1 || inner[0].kind !== "tag" || inner[0].category !== "primitive") return false;
  const variants = rulesOf(styles, inner[0]).variants(whereOf(styles, inner[0]));
  return decisionAxes(variants.decide(s => s.position)).every(axis => axis.kind === "media");
}

/** A limit as a `Dp`; one computed from the containing block may be unknown. */
const boundDp = (expr: string | null) => expr === null ? "Dp.Unspecified"
  : /^-?[\d.]+(E-?\d+)?$/.test(expr) ? `(${expr}).dp` : `(${expr})?.dp ?: Dp.Unspecified`;

/**
 * Whether the parent gives the width of this element, so that its content cannot change it: only then
 * do the children's percentages of a flex item have a basis which is not their own size.
 */
function widthFromParent(s: ResolvedElementStyle, ctx: ParentLayoutContext): boolean {
  if (s.width !== null) return true;
  if (ctx.isRow) return s.grow > 0 || s.basis !== null;
  const align = s.alignSelf === "auto" ? ctx.alignItems : s.alignSelf;
  return (align === "stretch" || align === "normal") && s.margin[1] !== null && s.margin[3] !== null;
}

function summarizeFlowChildren(
  nodes: UiNode[],
  styles: ModuleStyles,
  compMeta: Map<string, ComponentRootMeta>,
): { flowSummaries: FlowChildSummary[]; hasAbsolute: boolean; childUsesPercent: boolean } {
  const flat = flattenChildren(nodes);
  const flowSummaries: FlowChildSummary[] = [];
  let hasAbsolute = false;
  let childUsesPercent = false;
  const emptyBox = () => resolveDeclarations({}, "Box");
  const flowOnly = (variants: ResolvedElementStyle[]) => variants.filter(v => !v.isHidden && v.position !== "absolute");

  /** Variants of an element child, noting absolute and percentage variants on the way. */
  const childVariants = (node: Tag, styles: ModuleStyles): { variants: ResolvedElementStyle[]; isText: boolean; isEmptyLeaf: boolean } | null => {
    let all: ResolvedElementStyle[];
    let isText = false;
    let isEmptyLeaf = false;
    if (node.category === "primitive") {
      all = rulesOf(styles, node).variants(whereOf(styles, node)).stylesFor(LAYOUT_CSS_PROPS);
      all = withInlineSizes(all, inlineSizes(node));
      isText = node.name === "Text";
      isEmptyLeaf = node.children.length === 0 && node.name !== "Text" && node.name !== "Image" &&
        node.name !== "Input" && node.name !== "VirtualList";
    } else if (node.category === "component") {
      const meta = compMeta.get(`${node.componentFile}::${node.name}`);
      all = meta?.variants ?? [emptyBox()];
      isText = meta?.isText ?? false;
      isEmptyLeaf = meta?.isEmptyLeaf ?? false;
    } else {
      return null;
    }
    const visible = all.filter(v => !v.isHidden);
    if (visible.some(styleUsesPercent)) childUsesPercent = true;
    if (visible.some(v => v.position === "absolute")) hasAbsolute = true;
    return { variants: flowOnly(all), isText, isEmptyLeaf };
  };

  const inspect = ({ node, styles, seen, slot }: Placed) => {
    const here = (nodes: UiNode[]) => nodes.flatMap(child => inlined(child, styles, compMeta, seen, slot));
    if (node.kind === "tag" && node.category !== "flow") {
      const child = childVariants(node, styles);
      if (child?.variants.length) {
        flowSummaries.push({ id: node.name, isDynamicCount: false, ...child });
      }
      return;
    }
    if (node.kind === "tag") {
      const positions = positionsOf(node, styles, compMeta, seen);
      if (positions.hidden) return;
      if (positions.absolute && !positions.flow) {
        hasAbsolute = true;
        return;
      }
      if (node.name === "For") {
        const variants: ResolvedElementStyle[] = [];
        const inner = here(callbackBody(node.children));
        let allText = inner.length > 0;
        for (const { node: c, styles } of inner) {
          const child = c.kind === "tag" && c.category !== "flow" ? childVariants(c, styles) : null;
          variants.push(...(child ? child.variants : [emptyBox()]));
          if (!child?.isText) allText = false;
        }
        flowSummaries.push({
          id: "For",
          isText: allText,
          isEmptyLeaf: false,
          isDynamicCount: true,
          variants: variants.length ? variants : [emptyBox()],
        });
        return;
      }
      if (node.name === "Show" || node.name === "Switch" || node.name === "Loading" || node.name === "Errored") {
        const branchNodes: UiNode[] = node.name === "Switch"
          ? node.children.flatMap(ch => ch.kind === "tag" && ch.name === "Match" ? callbackBody(ch.children) : [])
          : callbackBody(node.children);
        branchNodes.push(...fallbackNodes(node));
        const branches = here(branchNodes);
        const variants: ResolvedElementStyle[] = [];
        let allText = branches.length > 0;
        let isDyn = false;
        for (const { node: b, styles } of branches) {
          if (b.kind === "tag" && b.category === "flow") {
            const inner = positionsOf(b, styles, compMeta, seen);
            if (inner.hidden) continue;
            if (inner.absolute && !inner.flow) {
              hasAbsolute = true;
              continue;
            }
          }
          const child = b.kind === "tag" && b.category !== "flow" ? childVariants(b, styles) : null;
          if (child) {
            variants.push(...child.variants);
            if (child.variants.length && !child.isText) allText = false;
          } else {
            isDyn = true;
            allText = false;
            variants.push(emptyBox());
          }
        }
        if (variants.length > 0 || isDyn) {
          flowSummaries.push({
            id: node.name,
            isText: allText,
            isEmptyLeaf: false,
            isDynamicCount: isDyn,
            variants: variants.length ? variants : [emptyBox()],
          });
        }
        return;
      }
      return;
    }
    if (node.kind === "conditional" && positionsOf(node, styles, compMeta).absolute) {
      hasAbsolute = true;
      return;
    }
    if (node.kind === "slot" || node.kind === "conditional") {
      flowSummaries.push({ id: node.kind, isText: false, isEmptyLeaf: false, isDynamicCount: true, variants: [emptyBox()] });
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

  for (const ch of flat) for (const placed of inlined(ch, styles, compMeta)) inspect(placed);
  return { flowSummaries, hasAbsolute, childUsesPercent };
}

/**
 * KILN-76: whether the width which `s` declares, or takes by stretching, is the one it has when laid
 * out. Where this cannot be told it is not, and whoever needs the width measures it.
 */
function finalWidth(s: ResolvedElementStyle, ctx: ParentLayoutContext, inline: boolean): boolean {
  if (!ctx.exactW || inline || s.position === "absolute" || ctx.wraps) return false;
  // A width in motion is not the declared one.
  if (MOTION_PROPS.some(property => s.raw[property] !== undefined)) return false;
  if (s.maxWidth !== null || s.minWidth !== null && !isLengthZero(s.minWidth)) return false;
  // In a row `flex` has the last word.
  if (ctx.isRow && (s.width === null || s.grow !== 0 || s.shrink !== 0 || s.basis !== null ||
    Boolean(s.dyn?.["flex-grow"]) || Boolean(s.dyn?.["flex-shrink"]))) return false;
  const width = s.width;
  if (width === null) {
    if (s.aspectRatio !== null) return false;
    // The root of a screen or of a list item is a block; elsewhere only stretching gives a width.
    if (ctx.kind === "root") return s.display !== "inline-flex" && s.display !== "inline-block";
    const align = s.alignSelf === "auto" ? ctx.alignItems : s.alignSelf;
    return align === "stretch" && s.margin[1] !== null && s.margin[3] !== null;
  }
  // A box wider than its parent is cut to it, so only a width which surely fits is kept.
  if (width.dyn || [s.margin[1], s.margin[3]].some(margin => margin !== null && !isLengthZero(margin))) return false;
  if (width.percent !== null) return width.percent <= 100 && width.dp <= 0;
  return ctx.staticW !== null && width.dp <= ctx.staticW;
}

/** Parent layout seen by a child, which can differ between the variants of the parent. */
interface Ctx extends ParentLayoutContext {
  dyn?: { axes: VariantAxis[]; at(world: World): ParentLayoutContext };
  /** Kotlin modifier built by the parent for a child which moves between flow and absolute. */
  injected?: string;
  /** A direct child of a container which measures itself for its children. */
  measured?: boolean;
}

const ctxAt = (ctx: Ctx, world: World): ParentLayoutContext => ctx.dyn ? ctx.dyn.at(world) : ctx;

const borderVaries = (variants: StyleVariants, ctx: Ctx) =>
  new Set(variants.collect((_, world) => ctxAt(ctx, world).parentBorder.join())).size > 1;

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
    openW: false,
    openH: false,
    definiteCross: false,
    parentBorder: [0, 0, 0, 0],
    parentPad: [0, 0, 0, 0],
    singleFlexMax: false,
  };
}

/**
 * KILN-47: a component whose root is not one element has no box of its own: its roots are laid out by the
 * parent of the call. For every kind of parent such a component is called in, it gets one more function,
 * `UiN_X`, emitted as if its body stood there.
 */
export interface RootPlacement {
  id: number;
  /**
   * Variants of the parent; the class and state ones come to the function as bits of `__kilnCtx` and are named
   * by their place there: the name a condition had at the call would differ with each level of components.
   */
  axes: { id: string; kind: VariantAxis["kind"]; media?: VariantAxis["media"]; state?: VariantAxis["state"] }[];
  /** `ParentLayoutContext` by the bits of `axes`; a basis known only to Kotlin is `$n`, the n-th input. */
  rows: string[];
  inputs: number;
}

export type RootPlacements = Map<string, Map<string, RootPlacement>>;

const maxPlacements = 64;
const maxPlacementAxes = 8;

/** A call of a transparent component which no set of functions can serve: a diagnostic at the call. */
export class ComponentRootError extends Error {
  readonly code: "KCSS0027" | "KCSS0033";
  readonly args: Record<string, string>;
  readonly span: UiNode["span"];
  constructor(code: "KCSS0027" | "KCSS0033", args: Record<string, string>, span: UiNode["span"]) {
    super(`${code} at ${span.file}:${span.start}: ${Object.values(args).join(", ")}`);
    this.name = "ComponentRootError";
    this.code = code;
    this.args = args;
    this.span = span;
  }
}

/** Whether some component of the project needs more functions than the ones written. */
export const hasTransparentComponents = (modules: UiModule[], css: CssIr | undefined) =>
  [...buildComponentMetaMap(modules, css).values()].some(meta => !meta.isSinglePrimitiveRoot && meta.variants.length > 0);
const literal = /^-?[\d.]+(E-?\d+)?$/;

/** What the call of a transparent component tells it, or `null` when `ctx` is the context of a plain call. */
function describePlacement(ctx: Ctx, name: string, span: UiNode["span"]): { placement: Omit<RootPlacement, "id">; inputs: string[]; bits: string | null } | null {
  const axes = ctx.dyn?.axes ?? [];
  if (axes.length > maxPlacementAxes) {
    throw new ComponentRootError("KCSS0033",
      { count: String(axes.length), limit: String(maxPlacementAxes), properties: `the parent of <${name}>` }, span);
  }
  const inputs: string[] = [];
  const place = (expr: string | null) => {
    if (expr === null || literal.test(expr)) return expr;
    if (!inputs.includes(expr)) inputs.push(expr);
    return `$${inputs.indexOf(expr)}`;
  };
  const rows = Array.from({ length: 1 << axes.length }, (_, index) => {
    const world = { bits: new Set(axes.filter((_, i) => index & (1 << i)).map(axis => axis.id)) } as World;
    const { dyn: _dyn, injected: _injected, ...found } = ctxAt(ctx, world) as Ctx;
    return JSON.stringify({ ...found, basisWExpr: place(found.basisWExpr), basisHExpr: place(found.basisHExpr) });
  });
  if (!axes.length && rows[0] === JSON.stringify(defaultRootContext())) return null;
  const states = axes.filter(axis => axis.kind !== "media");
  const named = axes.map(({ id, kind, media, state }) =>
    ({ id: kind === "media" ? id : `parent:${states.findIndex(axis => axis.id === id)}`, kind, media, state }));
  return {
    placement: { axes: named, rows, inputs: inputs.length },
    inputs,
    bits: states.length ? states.map((axis, i) => `(if (${axis.kt}) ${1 << i} else 0)`).join(" or ") : null,
  };
}

/** The parent context inside `UiN_X`; `mediaKt` has the booleans of its media conditions. */
function placedContext(placement: RootPlacement, mediaKt: Map<string, string>): Ctx {
  let state = 0;
  const axes: VariantAxis[] = placement.axes.map(axis => axis.kind === "media"
    ? { ...axis, kt: mediaKt.get(axis.id)! }
    : { ...axis, kt: `((__kilnCtx and ${1 << state++}) != 0)` });
  const parsed = placement.rows.map(row => {
    const found = JSON.parse(row) as ParentLayoutContext;
    const named = (expr: string | null) => expr?.startsWith("$") ? `__kilnIn${expr.slice(1)}` : expr;
    return { ...found, basisWExpr: named(found.basisWExpr), basisHExpr: named(found.basisHExpr) };
  });
  if (!axes.length) return parsed[0];
  const at = (world: World) => parsed[axes.reduce((sum, axis, i) => world.bits.has(axis.id) ? sum | (1 << i) : sum, 0)];
  return { ...parsed[0], dyn: { axes, at } };
}

const scopeReceivers: Partial<Record<ParentLayoutContext["kind"], string>> =
  { row: "RowScope.", column: "ColumnScope.", box: "BoxScope." };

/** A node of the markup: the stylesheet of the file it is written in, and what `{props.children}` in it is. */
interface Placed { node: UiNode; styles: ModuleStyles; seen: ReadonlySet<string>; slot: () => Placed[] }

/** The nodes which a node puts into its parent: a transparent component is its body. */
function inlined(
  node: UiNode,
  styles: ModuleStyles,
  compMeta: Map<string, ComponentRootMeta>,
  seen: ReadonlySet<string> = new Set(),
  slot?: () => Placed[],
): Placed[] {
  const self = (): Placed[] => [{ node, styles, seen, slot: slot ?? self }];
  if (node.kind === "fragment") return node.children.flatMap(child => inlined(child, styles, compMeta, seen, slot));
  if (node.kind === "slot") return slot ? slot() : self();
  if (node.kind !== "tag" || node.category !== "component") return self();
  const key = `${node.componentFile}::${node.name}`;
  const meta = compMeta.get(key);
  if (!meta || meta.isSinglePrimitiveRoot || seen.has(key)) return self();
  return inlined(meta.component.body, meta.styles, compMeta, new Set([...seen, key]),
    () => node.children.flatMap(child => inlined(child, styles, compMeta, seen, slot)));
}

/**
 * KILN-47: calls of a transparent component whose roots are both in flow and out of it. The parent puts its
 * in-flow and absolute children into different layers, and one call cannot be in two.
 */
export function mixedRootCalls(modules: UiModule[], css: CssIr | undefined): { module: UiModule; node: Tag }[] {
  const compMeta = buildComponentMetaMap(modules, css);
  const transparent = (node: Tag) => {
    const meta = compMeta.get(`${node.componentFile}::${node.name}`);
    return meta && !meta.isSinglePrimitiveRoot ? meta : undefined;
  };
  const found: { module: UiModule; node: Tag }[] = [];
  for (const module of modules) {
    const styles = moduleStyles(module, css);
    const visit = (value: unknown): void => {
      if (Array.isArray(value)) return value.forEach(visit);
      if (!value || typeof value !== "object") return;
      const node = value as UiNode;
      if (node.kind === "tag" && node.category === "component" && transparent(node)) {
        const positions = rootPositions(node, styles, compMeta, new Set());
        if (positions.some(p => p.absolute) && positions.some(p => p.flow)) found.push({ module, node });
      }
      Object.values(value).forEach(visit);
    };
    for (const component of module.components) visit(component.body);
  }
  return found;
}

/** The radii of the inner edge of the border, which a scroll container clips to. */
function innerRadii(s: ResolvedElementStyle): ResolvedElementStyle["radii"] {
  // Corners go from the top left one clockwise; borders from the top one.
  return s.radii.map((radius, i) => radius.percent !== null || radius.dyn ? radius
    : { ...radius, dp: Math.max(0, radius.dp - Math.max(s.borderWidths[i], s.borderWidths[(i + 3) % 4])) }) as ResolvedElementStyle["radii"];
}

/** What the box of a list item along the list is to the root of the item. */
function listItemExtent(node: Extract<UiNode, { kind: "tag" }>, horizontal: boolean,
  itemSize: string | null): Partial<ParentLayoutContext> {
  const listItem = horizontal ? "h" as const : "v" as const;
  // Without `itemSize` an item is as long as its root, and nothing about it changes.
  const open = horizontal ? { openW: true } : { openH: true };
  if (itemSize === null) return open;
  const prop = node.attributes.itemSize;
  const literal = prop?.kind === "value" && prop.expression.kind === "numberLiteral" ? prop.expression.value : null;
  // Zero and less is no size, as on the web.
  if (literal !== null && !(literal > 0)) return open;
  const basis = literal === null ? `(${itemSize})?.takeIf { it > 0.0 }` : ktDouble(literal);
  return horizontal ? { listItem, staticW: literal, basisWExpr: basis } : { listItem, staticH: literal, basisHExpr: basis };
}

/** `file::name` of every component which the markup of a module calls. */
export function componentCalls(module: UiModule): Set<string> {
  const called = new Set<string>();
  const collect = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(collect);
    if (!value || typeof value !== "object") return;
    const node = value as UiNode;
    if (node.kind === "tag" && node.category === "component") called.add(`${node.componentFile}::${node.name}`);
    Object.values(value).forEach(collect);
  };
  module.components.forEach(component => collect(component.body));
  return called;
}

export function emitComposeUi(
  module: UiModule,
  modules: UiModule[],
  authoredCss: CssIr | undefined,
  logicModules: LogicModule[],
  outputs: Map<string, string>,
  contractsPackage = "kiln.generated.contracts",
  /** The package of `KilnAppThemes`; absent when no theme changes a colour. */
  themePackage?: string,
  /** Shared by all modules of one build; see `RootPlacement`. */
  placements: RootPlacements = new Map(),
) {
  const keyProject = modules.some(view => view.keyCalls?.length || view.keyButtons?.length);
  const themedProject = themePackage !== undefined;
  /** A colour of a state can reach the texts late, through the same producer as a colour of a theme. */
  const inkProject = themedProject || Boolean(authoredCss?.modules.some(sheet => sheet.rules.some(rule =>
    rule.declarations.color && rule.selectors.some(selector => selector.state !== "base" || selector.ancestor))));
  /** An element which leaves is in no state: in a project which has leaving elements it has to be asked. */
  const leavingProject = Boolean(authoredCss?.modules.some(sheet =>
    sheet.rules.some(rule => rule.selectors.some(selector => selector.state === "leaving"))));
  const logicFiles = new Set(logicModules.map(item => item.file));
  // KILN-32: свойства своих хуков, влияющие на установку вызывающего компонента.
  const hooks = [...logicModules, ...modules.map(item => item.logic)].flatMap(item => item.functions.filter(fn => fn.composable));
  const cleanupHooks = new Set(hooks.filter(fn => fn.cleanup).map(fn => fn.name));
  const windowHooks = new Set(hooks.filter(fn => fn.window).map(fn => fn.name));
  const css = withMaxLines(authoredCss);
  const hasCustomFonts = Boolean(css && usedFontFaces(css).length > 0);
  const first = module.components.find(component => component.exported) ?? module.components[0];
  // Без компонентов остаётся то, что нужно другим экранам: вывод этой платформы убрал свои.
  const fileName = first ? `Screen_${safeIdentifier(first.name)}.kt` : kotlinFileNameForModule(module.file);
  const packageName = uiPackage(module.file);

  const imports = [
    "app.kiln.runtime.*",
    "androidx.compose.runtime.*",
    "androidx.compose.foundation.*",
    "androidx.compose.foundation.interaction.*",
    "androidx.compose.foundation.layout.*",
    "androidx.compose.foundation.shape.*",
    "androidx.compose.foundation.text.BasicText",
    "androidx.compose.animation.core.*",
    "androidx.compose.ui.*",
    "androidx.compose.ui.draw.*",
    "androidx.compose.ui.graphics.*",
    "androidx.compose.ui.graphics.shadow.Shadow",
    "androidx.compose.ui.layout.ContentScale",
    "androidx.compose.ui.platform.LocalConfiguration",
    "androidx.compose.ui.platform.LocalDensity",
    "androidx.compose.ui.platform.LocalLayoutDirection",
    "androidx.compose.ui.platform.testTag",
    "androidx.compose.ui.AbsoluteAlignment",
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

  // `UiN_X` of a row or column is an extension, which cannot be called by a qualified name: it is imported.
  const calledHere = componentCalls(module);
  const placedNames = new Map<string, string>();
  [...calledHere].sort().forEach((key, index) => {
    const [file, name] = key.split("::");
    for (const { id } of placements.get(key)?.values() ?? []) {
      const alias = `Placed${index}_${id}_${safeIdentifier(name)}`;
      placedNames.set(`${key}#${id}`, alias);
      imports.push(`${uiPackage(file)}.Ui${id}_${safeIdentifier(name)} as ${alias}`);
    }
  });

  const uName = (name: string) => ktUserIdent(name, "u_");
  const importedUserNames = new Set<string>();
  const logicByFile = new Map(logicModules.map(item => [item.file, item]));
  if (themePackage) imports.push(`${themePackage}.${THEME_SET}`);
  if (inkProject) imports.push("androidx.compose.ui.graphics.ColorProducer");
  const usesTranslation = module.imports.some(entry => entry.specifier === "@plasma-media/kiln" &&
    entry.names.some(name => !name.typeOnly && name.imported === "useTranslation"));
  if (usesTranslation) imports.push(`${contractsPackage}.*`);
  // Функции и константы из .tsx с компонентами лежат в пакете того экрана: импорт с префиксом `u_`.
  // Типы здесь не импортируются: `emitKotlinModule` пишет чужой тип вместе с пакетом.
  for (const entry of module.imports) {
    if (!entry.file || logicFiles.has(entry.file)) continue;
    const logic = modules.find(other => other.file === entry.file)?.logic;
    const exported = new Set([...(logic?.functions ?? []), ...(logic?.vars ?? [])].filter(d => d.exported).map(d => d.name));
    for (const name of entry.names) {
      if (!name.typeOnly && exported.has(name.imported)) {
        importedUserNames.add(name.local);
        const alias = name.imported === name.local ? "" : ` as ${uName(name.local)}`;
        imports.push(`${uiPackage(entry.file)}.${uName(name.imported)}${alias}`);
      }
    }
  }
  for (const entry of module.imports) {
    if (!entry.file || !logicFiles.has(entry.file)) continue;
    // KILN-19a/1: .tsx-импорт (компонент-лесс файл) ссылается на пакет экрана (uiPackage),
    // где эмитятся его определения; .ts-импорт — на базовый пакет логики.
    const pkg = entry.file.endsWith(".tsx") ? uiPackage(entry.file) : kotlinPackageForModule(entry.file);
    const targetMod = logicByFile.get(entry.file);
    const valueNames = new Set([
      ...(targetMod?.functions ?? []).map(f => f.name),
      ...(targetMod?.vars ?? []).map(v => v.name),
      ...(targetMod?.exports ?? []).flatMap(ex => ex.names.filter(n => !n.isTypeOnly && n.targetKind !== "type" && !n.component).map(n => n.exported)),
    ]);
    for (const name of entry.names) {
      if (!name.typeOnly && valueNames.has(name.imported)) {
        importedUserNames.add(name.local);
        imports.push(`${pkg}.${ktValueName(name.imported)} as ${uName(name.local)}`);
      }
    }
  }

  // Имя хука у вызывающего может быть псевдонимом импорта.
  const aliases = module.imports.flatMap(entry => entry.names);
  const withAliases = (names: Set<string>) => new Set([...names, ...aliases.filter(item => names.has(item.imported)).map(item => item.local)]);
  const cleanupNames = withAliases(cleanupHooks);
  const windowNames = withAliases(windowHooks);
  const styles = moduleStyles(module, css);
  const { ownSheets, keyframes } = styles;
  /** Whether any stylesheet of the project names the property, so an element may inherit a value. */
  const declaredAnywhere = (property: string) =>
    Boolean(css?.modules.some(sheet => sheet.rules.some(rule => property in rule.declarations)));
  const inheritsWhiteSpace = declaredAnywhere("white-space");
  const inheritsTransform = declaredAnywhere("text-transform");
  const inheritsTextAlign = declaredAnywhere("text-align");
  const inheritsOverflowWrap = declaredAnywhere("overflow-wrap");
  const inheritsWordBreak = declaredAnywhere("word-break");
  /** A line box lower than the font needs its height corrected. */
  const hasLineHeight = declaredAnywhere("line-height");
  const compMeta = buildComponentMetaMap(modules, css);
  /** Kotlin booleans of `@media` conditions in the component being emitted, by axis id. */
  let mediaKt = new Map<string, string>();
  /** `prefers-reduced-motion` read once by those conditions, if any. */
  let mediaReduced: string | undefined;
  /** The component being emitted. */
  let emitting = module.components[0];
  let asScreen = false;
  /** KILN-21: accessors of `useTvMode`/`useWindowClass` in it, and the memos over them. */
  let windowReaders = new Set<number>();
  let checks: MemoChecks = { parts: new Map(), probes: new Map() };
  const componentOf = (tag: Extract<UiNode, { kind: "tag" }>) =>
    modules.find(m => m.file === tag.componentFile)?.components.find(c => c.name === tag.name);
  const readProps = alwaysReadProps(componentOf);
  const boundaries = updateBoundaries(modules);
  /** KILN-99: props no call can change need nothing which follows a change. */
  const constants = constantProps(modules);
  /** KILN-94: elements of the component being emitted whose frame did not come out: not tried again. */
  let unframed = new Set<Tag>();
  /** KILN-22: covered and baked elements of the component being emitted, and their Kotlin groups. */
  let cover: CoverPlan = { groups: [], roles: new Map(), rejected: [] };
  let coverNames = new Map<CoverGroup, string>();

  const render: KotlinFragments["render"] = writer => {
    let tempId = 0;
    const next = (prefix = "__kiln_v") => `${prefix}${++tempId}`;
    /** KILN-77: the measuring variables of which some item takes `0%`. */
    const zeroBases = new Set<string>();

    // Hoisted file-level constants collected across all components, emitted BEFORE functions
    const hoistedExprToName = new Map<string, string>();
    const hoistedDecls: string[] = [];
    const hoist = (prefix: string, expr: string): string => {
      // Every file constant passes here. What is not built of constants stays where it was written.
      if (!isKilnConstant(expr)) return expr;
      const key = `${prefix}::${expr}`;
      const existing = hoistedExprToName.get(key);
      if (existing) return existing;
      // KILN-51: a namespace of their own, which no name of a local or of the program can be in.
      const name = `__kilnK_${prefix}_${hoistedDecls.length + 1}`;
      hoistedExprToName.set(key, name);
      hoistedDecls.push(`private val ${name} = ${expr}`);
      return name;
    };

    function hasOnCleanup(stmts: UiComponent["setup"]): boolean {
      const text = JSON.stringify(stmts);
      // Имя с локальным псевдонимом импорта тоже считается: лишний владелец ничего не меняет.
      return text.includes('"kilnUi_onCleanup"') || [...cleanupNames].some(name => text.includes(`"name":${JSON.stringify(name)}`));
    }

    // Direct streaming emitter to `writer` (preserves 100% exact source maps for logic statements & spans!)
    const reads = composableReads(next);
    const line = (indent: string, code: string, span?: UiNode["span"]) => {
      const read = reads(indent.length, code);
      for (const declaration of read.declarations) writer.line(indent + declaration);
      writer.line(indent + read.code, span);
    };

    /**
     * KILN-76: a `BoxWithConstraints` whose sizes nothing reads is a composition paid for nothing: it
     * becomes the `Box` it wraps, with a scope of its own so that no more is recomposed than before.
     */
    /** Remembers everything printing changes; the function returned takes back all that was done since. */
    function markPrinted(): () => void {
      const text = writer.mark(), vals = reads.mark();
      const temps = tempId, onScreen = onScreenBlock;
      const sizes = [hoistedDecls.length, hoistedExprToName.size, zeroBases.size, coverNames.size];
      const trim = <K>(collection: { size: number; keys(): Iterable<K>; delete(key: K): boolean }, size: number) => {
        for (const key of [...collection.keys()].slice(size)) collection.delete(key);
      };
      return () => {
        text();
        vals();
        tempId = temps;
        onScreenBlock = onScreen;
        hoistedDecls.length = sizes[0];
        trim(hoistedExprToName, sizes[1]);
        trim(zeroBases, sizes[2]);
        trim(coverNames, sizes[3]);
      };
    }

    function openMeasured(indent: string, header: string, span?: UiNode["span"]) {
      line(indent, header, span);
      const at = writer.position() - 1;
      const values: { name: string; at: number }[] = [];
      return {
        indent,
        value(pad: string, name: string, expr: string) {
          line(pad, `val ${name} = ${expr}`);
          values.push({ name, at: writer.position() - 1 });
        },
        close() {
          const after = values.at(-1)!.at + 1;
          const read = values.some(value => writer.mentions(value.name, after));
          if (!read) {
            // KILN-77: a container with a `0%` basis goes on hiding its size from its parents, which
            // then give it the same constraints as when it was subcomposed.
            const hidden = values.some(value => zeroBases.has(value.name));
            for (const value of [...values].reverse()) writer.remove(value.at);
            writer.edit(at, text => {
              const box = text.replace("BoxWithConstraints(", "KilnScope { Box(");
              return hidden ? box : box.replace(".kilnSubcomposed()", "");
            });
          }
          line(indent, read ? "}" : "} }");
        },
      };
    }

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

    const evalExpr = (expr: LogicExpr, indent: string, expected?: LogicType): string => {
      const name = next("__kiln_e_");
      line(indent, `val ${name} = ${writer.expression(expr, expected)}`, expr.span);
      return name;
    };

    const listElement = (itemsAttr: UiValue | undefined): LogicType => {
      const raw = itemsAttr?.kind === "value" ? itemsAttr.expression.type : undefined;
      const arr = raw?.kind === "nullable" ? raw.inner : raw;
      return arr?.kind === "array" ? arr.element : { kind: "unknown" };
    };

    const listSelectorType = (itemsAttr: UiValue | undefined): LogicType => {
      const elem = listElement(itemsAttr);
      return {
        kind: "function",
        typeParams: [],
        params: [{ name: "item", type: elem, optional: false }],
        returnType: { kind: "unknown" },
        async: false,
      };
    };

    const isNullableAttrType = (t: LogicType): boolean =>
      t.kind === "nullable" || t.kind === "null" || t.kind === "void" || t.kind === "unknown";

    const readAttr = (node: Extract<UiNode, { kind: "tag" }>, name: string, fallback: string, indent: string): string => {
      const prop = node.attributes[name];
      return prop?.kind === "value" ? evalExpr(prop.expression, indent) : fallback;
    };

    // Параметры обработчиков UI (core/api/index.d.ts) — под них подгоняется функция с меньшим числом параметров.
    const HANDLERS: Record<string, LogicType[]> = {
      onClick: [], onContextMenu: [],
      onKeyDown: [{ kind: "record", id: "KilnKeyEvent", name: "KilnKeyEvent", typeArgs: [], fields: [] }],
      onKeyUp: [{ kind: "record", id: "KilnKeyEvent", name: "KilnKeyEvent", typeArgs: [], fields: [] }], onFocus: [], onBlur: [], onLoad: [], onError: [], onReset: [], onReachEnd: [],
      onInput: [{ kind: "string" }], onSubmit: [{ kind: "string" }],
      onAnchorChange: [{ kind: "string" }, { kind: "number" }],
      onVisibleKeys: [{ kind: "array", element: { kind: "string" } }],
    };
    const readHandler = (node: Extract<UiNode, { kind: "tag" }>, name: string, indent: string): string => {
      const prop = node.attributes[name];
      if (prop?.kind !== "value") return "null";
      const local = next("__kiln_e_");
      line(indent, `val ${local} = ${writer.handler(prop.expression, HANDLERS[name])}`, prop.expression.span);
      return local;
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
        effMinWExpr: string | null;
        effMinHExpr: string | null;
        mLeftExpr: string;
        mTopExpr: string;
        mRightExpr: string;
        mBottomExpr: string;
        margins: Margins;
        densityExpr?: string;
        /** For a `KilnFlex` parent: the item scrolls or clips; unclamped sizes and signed margins. */
        clips: boolean;
        rawBasisExpr: string | null;
        /** `ParentLayoutContext.selfMeasured`, where the basis is `0%` of it. */
        zeroBasis?: string;
        rawWExpr: string | null;
        rawHExpr: string | null;
        signedMargins: (string | null)[];
        inlineStyle?: InlineKt;
        edgeHExpr?: string;
        edgeVExpr?: string;
        /** Sizes of the item which the container reads from a transition while measuring. */
        running?: Record<"width" | "height" | "rawWidth" | "rawHeight" | "basis", string | null>;
      },
    ): {
      outerMod: string;
      mainHandledByParent: boolean;
      crossStretchViaModifier: boolean;
      /** Axes whose size `outerMod` already gives, because of a negative margin. */
      overlaps: { h: boolean; v: boolean };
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
      let mainHandledByParent = false;
      let crossStretchViaModifier = false;

      /** The item data of `KilnFlex` carries margins, limits and flex factors. */
      const kiln = parentCtx.kind === "flex";
      const overlapH = kiln ? null : overlapping(s, parentCtx, "h", opts.margins, opts.resolvedWExpr, opts.resolvedBasisExpr);
      const overlapV = kiln ? null : overlapping(s, parentCtx, "v", opts.margins, opts.resolvedHExpr, opts.resolvedBasisExpr);

      const effectiveMainExpr = s.basis !== null
        ? opts.resolvedBasisExpr
        : parentIsRow ? opts.resolvedWExpr : opts.resolvedHExpr;
      const effectiveCrossExpr = parentIsRow ? opts.resolvedHExpr : opts.resolvedWExpr;

      if (kiln) {
        const hasDynMain = Boolean(parentIsRow ? opts.inlineStyle?.width : opts.inlineStyle?.height);
        mainHandledByParent = (effectiveMainExpr !== null || s.basis !== null || hasDynMain) && (s.grow > 0 || s.shrink > 0);
        const item = kilnItemExpr(s, parentIsRow, parentCtx.wraps, opts);
        if (item) mod += `.kilnFlexItem(${item})`;
      } else if (parentCtx.kind === "row") {
        if (s.grow > 0) {
          mainHandledByParent = true;
          if (parentCtx.singleFlexMax && opts.effMaxWExpr !== null) {
            // fill = false only lets the maximum cap the share; the item still takes all of what is left to it.
            mod += `.weight(${weightKt(s)}, fill = false).widthIn(max = ${boundDp(opts.effMaxWExpr)}).fillMaxWidth()`;
          } else {
            mod += `.weight(${weightKt(s)}, fill = true)`;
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
            // fill = false only lets the maximum cap the share; the item still takes all of what is left to it.
            mod += `.weight(${weightKt(s)}, fill = false).heightIn(max = ${boundDp(opts.effMaxHExpr)}).fillMaxHeight()`;
          } else {
            mod += `.weight(${weightKt(s)}, fill = true)`;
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
        const moving = s.inset.some(edge => edge?.dyn);
        const dx = ktResolveLenDouble(s.inset[3], opts.basisWExpr) ??
          (s.inset[1] ? ktResolveLenDouble(s.inset[1], opts.basisWExpr)?.replace(/^/, "-(")?.concat(")") ?? null : null);
        const dy = ktResolveLenDouble(s.inset[0], opts.basisHExpr) ??
          (s.inset[2] ? ktResolveLenDouble(s.inset[2], opts.basisHExpr)?.replace(/^/, "-(")?.concat(")") ?? null : null);
        // A percentage is `Double?` in Kotlin, whatever it is a percentage of.
        const [x, y] = [dx, dy].map(d => d === null ? "0.0" : d.includes(".kiln") ? `(${d}) ?: 0.0` : d);
        if ((dx || dy) && moving) {
          // Animated insets are read in the placement phase.
          mod += `.offset { androidx.compose.ui.unit.IntOffset((${x}).dp.roundToPx(), (${y}).dp.roundToPx()) }`;
        } else if (dx || dy) {
          mod += `.offset(x = (${x}).dp, y = (${y}).dp)`;
        }
      }
      if (!kiln && (opts.mLeftExpr !== "0.0" || opts.mTopExpr !== "0.0" || opts.mRightExpr !== "0.0" || opts.mBottomExpr !== "0.0")) {
        const parts: string[] = [];
        if (opts.mLeftExpr !== "0.0") parts.push(`left = (${opts.mLeftExpr}).coerceAtLeast(0.0).dp`);
        if (opts.mTopExpr !== "0.0") parts.push(`top = (${opts.mTopExpr}).coerceAtLeast(0.0).dp`);
        if (opts.mRightExpr !== "0.0") parts.push(`right = (${opts.mRightExpr}).coerceAtLeast(0.0).dp`);
        if (opts.mBottomExpr !== "0.0") parts.push(`bottom = (${opts.mBottomExpr}).coerceAtLeast(0.0).dp`);
        mod += `.absolutePadding(${parts.join(", ")})`;
      }
      // A component root has no parent here which could carry a negative margin: it moves outwards itself.
      if (parentCtx.kind === "root" && s.position !== "absolute") {
        const out = (side: number, overlap: unknown) => !overlap && (opts.margins[side] ?? 0) < 0 ? -opts.margins[side]! : 0;
        const [top, right, bottom, left] = [out(0, overlapV), out(1, overlapH), out(2, overlapV), out(3, overlapH)];
        if (top || right || bottom || left) mod += `.kilnOutset(${ktDp(left)}, ${ktDp(top)}, ${ktDp(right)}, ${ktDp(bottom)})`;
      }
      mod += (overlapH?.chain ?? "") + (overlapV?.chain ?? "");
      // The root of a list item with a size of its own may be longer than the box the list gives it:
      // across the list always, along it with `itemSize`. It overflows, as in the browser.
      // The same across a `Scroll`: the other axis does not scroll, so a longer child is clipped there.
      const along = parentCtx.listItem ?? parentCtx.scrollsAlong;
      if (along && !kiln && s.position !== "absolute") {
        // A size which is known to fit needs nothing.
        const longer = (length: ParsedLength | null, room: number | null) =>
          length !== null && (length.percent == null || length.percent === 0 && Boolean(length.dyn?.pct)) &&
          (room === null || length.dp > room);
        const item = parentCtx.listItem !== undefined;
        if (longer(s.width, parentCtx.staticW) && (along === "v" || item)) {
          mod += ".wrapContentWidth(Alignment.Start, unbounded = true)";
        }
        if (longer(s.height, parentCtx.staticH) && (along === "h" || item)) {
          mod += ".wrapContentHeight(Alignment.Top, unbounded = true)";
        }
        // Across the list the DOM wrapper is stretched, so a percentage of it is definite. Only the
        // layout knows that size.
        const cross = along === "h" ? s.height : s.width;
        if (item && cross?.percent != null && (along === "h" ? parentCtx.basisHExpr : parentCtx.basisWExpr) === null) {
          const axis = along === "h" ? "Height" : "Width";
          mod += cross.dyn?.pct
            ? `.kilnCalc${axis}(${cross.dyn.pct}, ${ktResolveLenDouble({ ...cross, percent: null }, null)})`
            : `.fillMax${axis}(${ktFloat(cross.percent / 100)})`;
        }
      }

      return {
        outerMod: mod,
        mainHandledByParent,
        crossStretchViaModifier,
        overlaps: { h: overlapH !== null, v: overlapV !== null },
        mainAutoBefore: !kiln && mainAutoBefore,
        mainAutoAfter: !kiln && mainAutoAfter,
      };
    }

    /** `KilnFlexItem(...)` of one variant, or null when everything is the default. */
    function kilnItemExpr(
      s: ResolvedElementStyle,
      parentIsRow: boolean,
      wraps: boolean,
      opts: Parameters<typeof buildParentScopeMod>[2],
    ): string | null {
      const args: string[] = [];
      const number = (name: string, property: string, value: number, fallback: number) => {
        const dyn = s.dyn?.[property];
        if (dyn) args.push(`${name} = (${dyn}).toDouble()`);
        else if (value !== fallback) args.push(`${name} = ${ktDouble(value)}`);
      };
      const optional = (name: string, expr: string | null) => {
        if (expr !== null) args.push(`${name} = ${expr}`);
      };
      number("grow", "flex-grow", s.grow, 0);
      number("shrink", "flex-shrink", s.shrink, 1);
      // The side which `aspect-ratio` derives has no declaration of its own.
      const running = opts.running;
      const runningBasis = s.basis !== null ? running?.basis : parentIsRow ? running?.rawWidth : running?.rawHeight;
      let basis = runningBasis ? null : s.basis !== null ? opts.rawBasisExpr
        : parentIsRow ? opts.rawWExpr ?? opts.resolvedWExpr : opts.rawHExpr ?? opts.resolvedHExpr;
      const percent = s.basis?.percent != null || (parentIsRow ? s.width : s.height)?.percent != null;
      if (basis !== null && wraps && percent && opts.densityExpr && !(opts.zeroBasis && basis === "0.0")) {
        basis = basis.includes(".kiln")
          ? `(${basis})?.let { kilnFloorPxDp(it, ${opts.densityExpr}).value.toDouble() }`
          : `kilnFloorPxDp(${basis}, ${opts.densityExpr}).value.toDouble()`;
      }
      optional("basis", basis);
      if (opts.zeroBasis) {
        args.push("basisIfDefinite = true");
        zeroBases.add(opts.zeroBasis);
      }
      if (s.alignSelf !== "auto") args.push(`alignSelf = ${ktAlignEnum(s.alignSelf)}`);
      optional("runningBasis", runningBasis ?? null);
      optional(running?.width ? "runningWidth" : "width", running?.width ?? opts.resolvedWExpr);
      optional(running?.height ? "runningHeight" : "height", running?.height ?? opts.resolvedHExpr);
      optional("minWidth", s.minWidth && opts.effMinWExpr);
      optional("maxWidth", opts.effMaxWExpr);
      optional("minHeight", s.minHeight && opts.effMinHExpr);
      optional("maxHeight", opts.effMaxHExpr);
      ["marginTop", "marginRight", "marginBottom", "marginLeft"].forEach((name, i) => {
        const margin = opts.signedMargins[i];
        if (margin !== "0.0") args.push(`${name} = ${margin ?? "null"}`);
      });
      if (opts.clips) args.push("clips = true");
      if (opts.inlineStyle?.width) {
        args.push(`dynamicWidth = { (${opts.inlineStyle.width.kt}).toDouble() }`);
        if (opts.inlineStyle.width.unit === "%") {
          args.push("dynamicWidthPercent = true");
          if (opts.basisWExpr) args.push(`dynamicBasisW = ${opts.basisWExpr}`);
        }
        if (opts.edgeHExpr && opts.edgeHExpr !== "0.0") args.push(`dynamicEdgeW = ${opts.edgeHExpr}`);
      }
      if (opts.inlineStyle?.height) {
        args.push(`dynamicHeight = { (${opts.inlineStyle.height.kt}).toDouble() }`);
        if (opts.inlineStyle.height.unit === "%") {
          args.push("dynamicHeightPercent = true");
          if (opts.basisHExpr) args.push(`dynamicBasisH = ${opts.basisHExpr}`);
        }
        if (opts.edgeVExpr && opts.edgeVExpr !== "0.0") args.push(`dynamicEdgeH = ${opts.edgeVExpr}`);
      }
      if ((opts.inlineStyle?.width || opts.inlineStyle?.height) && s.boxSizing === "content-box") {
        args.push("dynamicContentBox = true");
      }
      if (!args.length) return null;
      const expr = `KilnFlexItem(${args.join(", ")})`;
      // Narrower than the rule of `hoist`: an item kept here lets the whole modifier be the constant.
      const constant = args.every(arg => /^\w+ = (-?[\d.]+(E-?\d+)?|null|true|LayoutAlignment\.\w+)$/.test(arg));
      return constant ? hoist("item", expr) : expr;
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

      const borderStaticH = !s.dyn?.["border-left-width"] && !s.dyn?.["border-right-width"];
      const borderStaticV = !s.dyn?.["border-top-width"] && !s.dyn?.["border-bottom-width"];
      const edgeHNum = (borderStaticH && pLeft.num !== null && pRight.num !== null)
        ? Math.max(0, pLeft.num) + Math.max(0, pRight.num) + s.borderWidths[3] + s.borderWidths[1]
        : null;
      const edgeVNum = (borderStaticV && pTop.num !== null && pBottom.num !== null)
        ? Math.max(0, pTop.num) + Math.max(0, pBottom.num) + s.borderWidths[0] + s.borderWidths[2]
        : null;
      const borderH = borderStaticH ? ktDouble(s.borderWidths[3] + s.borderWidths[1]) : `${borderKt(s, 3)} + ${borderKt(s, 1)}`;
      const borderV = borderStaticV ? ktDouble(s.borderWidths[0] + s.borderWidths[2]) : `${borderKt(s, 0)} + ${borderKt(s, 2)}`;
      const edgeHExpr = edgeHNum !== null
        ? ktDouble(edgeHNum)
        : `(${pLeftExpr} + ${pRightExpr} + ${borderH})`;
      const edgeVExpr = edgeVNum !== null
        ? ktDouble(edgeVNum)
        : `(${pTopExpr} + ${pBottomExpr} + ${borderV})`;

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

      const rawWExpr = wObj.expr;
      const rawHExpr = hObj.expr;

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

      /** A negative margin makes a stretched box bigger than its parent. */
      const signed = (margin: { num: number | null }, clamped: string) =>
        margin.num !== null && margin.num < 0 ? `(${ktDouble(margin.num)})` : clamped;

      // flex-basis
      // KILN-77: of `0%` of a size which the parent would measure, only whether it is definite is used,
      // and the `KilnFlex` knows that itself.
      const zeroBasis = parentCtx.kind === "flex" && parentCtx.selfMeasured !== undefined && s.position !== "absolute" &&
        s.basis !== null && !s.basis.dyn && s.basis.dp === 0 && s.basis.percent === 0;
      const basisRes = zeroBasis ? { expr: "0.0", num: 0 }
        : resolveD(s.basis, parentCtx.isRow ? pW : pH, parentCtx.isRow ? stW : stH);
      let resolvedBasisExpr: string | null = null;
      let rawBasisExpr: string | null = null;
      if (basisRes.expr !== null) {
        const extra = s.boxSizing === "content-box" ? (parentCtx.isRow ? edgeHExpr : edgeVExpr) : "0.0";
        const isNull = basisRes.expr.includes(".kiln");
        const b = isNull
          ? `(${basisRes.expr}).kilnOuter(${s.boxSizing === "content-box"}, ${extra})`
          : extra === "0.0" ? `(${basisRes.expr}).coerceAtLeast(0.0)` : `((${basisRes.expr}).coerceAtLeast(0.0) + ${extra})`;
        rawBasisExpr = b;
        const mn = parentCtx.isRow ? effMinWExpr : effMinHExpr;
        const mx = parentCtx.isRow ? effMaxWExpr : effMaxHExpr;
        resolvedBasisExpr = (mn || mx)
          ? (isNull ? `(${b}).kilnClamp(${mn ?? "null"}, ${mx ?? "null"}, 0.0)` : `(${b}).coerceIn(${mn ?? "0.0"}, ${mx ?? "Double.POSITIVE_INFINITY"})`)
          : b;
      }

      // Own definite content-box sizes for passing down to children
      const effectiveAlign = s.alignSelf === "auto" ? parentCtx.alignItems : s.alignSelf;
      const isParentFlex = parentCtx.kind === "row" || parentCtx.kind === "column" || parentCtx.kind === "flex";
      let ownStaticW: number | null = null;
      let ownBasisWExpr: string | null = null;
      if (wObj.num !== null && edgeHNum !== null) {
        ownStaticW = Math.max(0, wObj.num - edgeHNum);
        ownBasisWExpr = ktDouble(ownStaticW);
      } else if (wObj.expr !== null && !(pW === null && [s.width, s.minWidth, s.maxWidth].some(length => length?.dyn?.pct))) {
        ownBasisWExpr = `(${wObj.expr}).kilnSub(${edgeHExpr})`;
      } else if (isParentFlex && s.position !== "absolute" && !parentCtx.isRow && effectiveAlign === "stretch" && pW !== null) {
        if (stW !== null && mLeft.num !== null && mRight.num !== null && edgeHNum !== null) {
          ownStaticW = Math.max(0, stW - mLeft.num - mRight.num - edgeHNum);
          ownBasisWExpr = ktDouble(ownStaticW);
        } else {
          ownBasisWExpr = `(${pW}).kilnSub(${signed(mLeft, mLeftExpr)} + ${signed(mRight, mRightExpr)} + ${edgeHExpr})`;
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
      } else if (hObj.expr !== null && !(pH === null && [s.height, s.minHeight, s.maxHeight].some(length => length?.dyn?.pct))) {
        ownBasisHExpr = `(${hObj.expr}).kilnSub(${edgeVExpr})`;
      } else if (isParentFlex && s.position !== "absolute" && parentCtx.isRow && effectiveAlign === "stretch" && pH !== null) {
        if (stH !== null && mTop.num !== null && mBottom.num !== null && edgeVNum !== null) {
          ownStaticH = Math.max(0, stH - mTop.num - mBottom.num - edgeVNum);
          ownBasisHExpr = ktDouble(ownStaticH);
        } else {
          ownBasisHExpr = `(${pH}).kilnSub(${signed(mTop, mTopExpr)} + ${signed(mBottom, mBottomExpr)} + ${edgeVExpr})`;
        }
      }

      /** A length in one transition, with its constants; null where anything else of it is not one. */
      const late = (length: ParsedLength | null, edge: number | null, min: [string | null, number | null],
        max: [string | null, number | null]) => {
        const state = runningState(length);
        if (!state || edge === null || min[0] !== null && min[1] === null || max[0] !== null && max[1] === null) return null;
        const contentBox = s.boxSizing === "content-box";
        const build = (args: [string, number | null][]) => `KilnRunningLength(${[state,
          ...(contentBox ? ["contentBox = true"] : []),
          ...args.flatMap(([name, value]) => value === null ? [] : [`${name} = ${ktDouble(value)}`])].join(", ")})`;
        return {
          /** Before `min-` and `max-`, as a flex basis which comes from `width`. */
          raw: build([["edge", edge]]),
          clamped: build([["edge", edge], ["min", min[1] ?? edge], ["max", max[1]]]),
          basis: build([["edge", contentBox ? edge : 0], ["min", min[0] !== null || max[0] !== null ? min[1] ?? 0 : null],
            ["max", max[1]]]),
        };
      };
      const lateW = late(s.width, edgeHNum, [effMinWExpr, effMinWNum], [effMaxWExpr, effMaxWNum]);
      const lateH = late(s.height, edgeVNum, [effMinHExpr, effMinHNum], [effMaxHExpr, effMaxHNum]);
      const lateBasis = parentCtx.isRow
        ? late(s.basis, edgeHNum, [effMinWExpr, effMinWNum], [effMaxWExpr, effMaxWNum])
        : late(s.basis, edgeVNum, [effMinHExpr, effMinHNum], [effMaxHExpr, effMaxHNum]);
      const running = {
        width: lateW?.clamped ?? null, height: lateH?.clamped ?? null,
        rawWidth: lateW?.raw ?? null, rawHeight: lateH?.raw ?? null,
        basis: lateBasis?.basis ?? null,
      };

      return {
        running,
        pTopExpr, pRightExpr, pBottomExpr, pLeftExpr,
        edgeHExpr, edgeVExpr, edgeHNum, edgeVNum,
        effMinWExpr, effMaxWExpr, effMinHExpr, effMaxHExpr,
        resolvedWExpr: wObj.expr, resolvedWNum: wObj.num,
        resolvedHExpr: hObj.expr, resolvedHNum: hObj.num,
        resolvedBasisExpr,
        zeroBasis: zeroBasis ? parentCtx.selfMeasured : undefined,
        rawBasisExpr, rawWExpr, rawHExpr,
        signedMargins: [mTop, mRight, mBottom, mLeft].map((m, i) => s.margin[i] === null ? null
          : m.num !== null ? ktDouble(m.num) : m.expr ? `((${m.expr}) ?: 0.0)` : "0.0"),
        mTopExpr, mRightExpr, mBottomExpr, mLeftExpr,
        margins: [mTop.num, mRight.num, mBottom.num, mLeft.num],
        ownStaticW, ownBasisWExpr,
        ownStaticH, ownBasisHExpr,
      };
    }

    /** A text without an element of its own: everything about it is inherited. */
    function lineBox(modifier: string, args: string[], indent: string): [string, string[]] {
      if (!hasLineHeight) return [modifier, args];
      const style = next("__kiln_ts_");
      line(indent, `val ${style} = ${args[0].slice("style = ".length)}`);
      return [`${modifier}.kilnLineBox(${style})`, [`style = ${style}`, ...args.slice(1)]];
    }

    /** Kotlin Boolean: whether a word of this text may be broken, so it needs no `kilnWholeWords`. */
    function breaksWords(s: ResolvedElementStyle | null): string {
      // A clamped text without `text-overflow` keeps a long word whole, as any other.
      if (s && (s.raw["text-overflow"] === "ellipsis" || s.text.nowrap)) return "true";
      const of = (property: string, breaking: string, inherited: boolean, field: string) =>
        s?.raw[property] !== undefined ? String(s.raw[property] === breaking)
          : inherited ? `LocalKilnTextStyle.current.${field}` : "false";
      const parts = [of("overflow-wrap", "anywhere", inheritsOverflowWrap, "anywhere"),
        of("word-break", "break-all", inheritsWordBreak, "breakAll"),
        of("white-space", "nowrap", inheritsWhiteSpace, "nowrap")];
      return parts.includes("true") ? "true" : parts.filter(part => part !== "false").join(" || ") || "false";
    }
    const wholeWords = (breaks: string) => breaks === "true" ? "" : `.kilnWholeWords(${breaks === "false" ? "" : breaks})`;

    function looseText(value: string, fills = false): string {
      const args = [`text = ${textExpr(value, null)}`,
        "style = kilnMergeTextStyle(TextStyle(platformStyle = KilnDefaultPlatformTextStyle))",
        `modifier = Modifier${fills ? ".fillMaxWidth()" : ""}${wholeWords(breaksWords(null))}`];
      if (inheritsWhiteSpace) args.push("softWrap = !LocalKilnTextStyle.current.nowrap",
        "maxLines = if (LocalKilnTextStyle.current.nowrap) 1 else Int.MAX_VALUE");
      if (inkProject) args.push("color = LocalKilnTextStyle.current.themed");
      return `BasicText(${args.join(", ")})`;
    }

    /** CSS white space processing and `text-transform`, own or inherited. */
    function textExpr(raw: string, s: ResolvedElementStyle | null): string {
      const whiteSpace = s?.raw["white-space"] !== undefined;
      const transform = s?.raw["text-transform"] !== undefined;
      const preLine = whiteSpace ? String(s!.text.preLine) : inheritsWhiteSpace ? "null" : "false";
      const uppercase = transform ? String(s!.text.uppercase) : inheritsTransform ? "null" : "false";
      if (preLine === "null" || uppercase === "null") return `kilnText(${raw}, preLine = ${preLine}, uppercase = ${uppercase})`;
      // A literal which CSS leaves as it is needs no work when the screen runs.
      if (preLine === "false" && uppercase === "false" && /^"(?:[^"\\$\s]+(?: [^"\\$\s]+)*)?"$/.test(raw)) return raw;
      return `kilnCollapseWhitespace(${raw}, preLine = ${preLine}, uppercase = ${uppercase})`;
    }

    /** `name = value` of every inherited property the element declares for its descendants. */
    function inheritArgs(variants: StyleVariants, tag: string): string[] {
      const out: string[] = [];
      const add = (name: string, value: (s: ResolvedElementStyle) => string | null) => {
        if (variants.any(s => value(s) !== null)) out.push(`${name} = ${variants.expr(s => value(s) ?? "null")}`);
      };
      const on = (bit: number, value: (s: ResolvedElementStyle) => string | null) =>
        (s: ResolvedElementStyle) => s.text.declared & bit ? value(s) : null;
      const float = (value: number | null) => value === null ? null : ktFloat(value);
      const named = (property: string, value: (s: ResolvedElementStyle) => string) =>
        (s: ResolvedElementStyle) => s.raw[property] === undefined ? null : value(s);
      add("color", on(textBits.color, s => s.dyn?.color ?? (themeRef(s.text.colorKt) ? null : s.text.colorKt)));
      add("themed", on(textBits.color, s => s.dyn?.color ? null : themeRef(s.text.colorKt)));
      add("caretColor", s => s.text.caretKt);
      add("fontSizeSp", on(textBits.size, s => s.text.fontSizeEm === null ? s.dyn?.["font-size"] ?? ktFloat(s.text.fontSizeSp) : null));
      add("fontSizeEm", on(textBits.size, s => float(s.text.fontSizeEm)));
      add("fontWeight", on(textBits.weight, s => String(s.text.fontWeight)));
      add("italic", on(textBits.italic, s => String(s.text.italic)));
      add("lineHeightSp", on(textBits.lineHeight, s => s.text.lineHeightFactor === null
        ? s.dyn?.["line-height"] ?? float(s.text.lineHeightSp) : null));
      add("lineHeightFactor", on(textBits.lineHeight, s => float(s.text.lineHeightFactor)));
      add("lineHeightEm", on(textBits.lineHeight, s => s.text.lineHeightFactor === null ? float(s.text.lineHeightEm) : null));
      add("lineHeightNormal", on(textBits.lineHeight, s => s.raw["line-height"] === "normal" ? "true" : null));
      add("letterSpacingSp", on(textBits.letterSpacing, s => s.text.letterSpacingEm === null
        ? s.dyn?.["letter-spacing"] ?? ktFloat(s.text.letterSpacingSp) : null));
      add("letterSpacingEm", on(textBits.letterSpacing, s => float(s.text.letterSpacingEm)));
      add("textAlign", on(textBits.textAlign, s => s.text.textAlignKt));
      // The Kiln reset of the web starts a button at the left again.
      if (tag === "Button" && inheritsTextAlign && !out.some(arg => arg.startsWith("textAlign"))) out.push("textAlign = TextAlign.Start");
      add("tabular", on(textBits.tabular, s => String(s.text.tabular)));
      add("lineBreak", on(textBits.lineBreak, s => ktLineBreak(s.text) ?? "LineBreak.Simple"));
      add("underline", on(textBits.underline, () => "true"));
      add("preLine", named("white-space", s => String(s.text.preLine)));
      add("nowrap", named("white-space", s => String(s.text.nowrap)));
      add("uppercase", named("text-transform", s => String(s.text.uppercase)));
      add("hidden", named("visibility", s => String(s.visibilityHidden)));
      add("anywhere", named("overflow-wrap", s => String(s.raw["overflow-wrap"] === "anywhere")));
      add("breakAll", named("word-break", s => String(s.text.breakAll)));
      if (hasCustomFonts) add("fontFamilyName", s => s.text.fontFamilyName !== null ? JSON.stringify(s.text.fontFamilyName) : null);
      return out;
    }

    function emitTextValueExpr(children: UiNode[], indent: string): string {
      const flat = flattenChildren(children);
      if (flat.length === 0) return '""';
      const part = (ch: UiNode): string => {
        if (ch.kind === "value") {
          const e = ch.expression;
          if (e.kind === "stringLiteral") return ktStr(e.value);
          return `kilnTextValue(${writer.expression(e)})`;
        }
        // `{a ? b : c}` внутри текста — та же строка, что и без разбиения на ветви.
        if (ch.kind === "conditional") {
          const chosen = `(if (kilnUiTruthy(${writer.expression(ch.test)})) ${emitTextValueExpr([ch.yes], indent)} ` +
            `else ${emitTextValueExpr([ch.no], indent)})`;
          // KILN-49: a choice inside a choice is read outside composition, as `writer.expression` does.
          return flattenChildren([ch.yes]).some(inner => inner.kind === "conditional") && chosen.includes("{")
            ? plainKt(chosen) : chosen;
        }
        return '""';
      };
      const parts = flat.map(part);
      if (parts.length === 1) return parts[0];
      return `buildString { ${parts.map(p => `append(${p})`).join("; ")} }`;
    }

    /**
     * Emits a UiNode directly as stock Jetpack Compose code (`Unit`), preserving parent layout scope.
     */
    function declareCover(group: CoverGroup, indent: string) {
      const name = next("__kiln_pg_");
      coverNames.set(group, name);
      for (const axis of group.axes) axis.kt = mediaKt.get(axis.id)!;
      if (group.axes.length > maxVariantAxes) throw new StyleAxisLimitError("picture", group.axes.length, ["media"]);
      const over = new StyleVariants(group.axes, () => resolveDeclarations({}, "Box"), "picture");
      const expr = (project: (world: World) => string) => over.expr((_, world) => project(world));
      line(indent, `val ${name} = rememberKilnPaintGroup(layers = ${group.layers}, ` +
        `width = ${expr(w => group.size(w).width)}, height = ${expr(w => group.size(w).height)}, ` +
        `scrims = ${expr(w => group.scrims(w))})`, group.anchor.span);
    }

    /** Kotlin of the providers above a node, each around the next. */
    function provide(node: UiNode, indent: string, emit: (indent: string) => void) {
      const marks = node.provided ?? [];
      marks.forEach((mark, i) => line(indent + "    ".repeat(i),
        `KilnProvide(${writer.expression(mark.context)}, { ${writer.expression(mark.value)} }) {`, node.span));
      emit(indent + "    ".repeat(marks.length));
      for (let i = marks.length - 1; i >= 0; i--) line(indent + "    ".repeat(i), "}");
    }

    function emitNode(node: UiNode, indent: string, parentCtx: Ctx, opts: PrimitiveOpts = {}) {
      // Outside the check of the memos: the nodes after this one paint with the same group.
      for (const group of cover.groups) if (group.anchor === node) declareCover(group, indent);
      // KILN-94: a value or a choice which stands in a container by itself.
      const boundary = node.kind === "tag" ? undefined : boundaries.get(node);
      const scoped = Boolean(boundary?.own) && !parentCtx.measured;
      if (scoped) line(indent, "KilnScope {", node.span);
      const inner = scoped ? indent + "    " : indent;
      const memos = checks.parts.get(node);
      if (!memos) emitProbed(node, inner, parentCtx, opts);
      else {
        line(inner, `if (${memosReady(memos)}) {`, node.span);
        emitProbed(node, inner + "    ", parentCtx, opts);
        line(inner, "}");
      }
      if (scoped) line(indent, "}");
    }

    /** The memos a node reads on some condition: once they all had a value, nothing is evaluated ahead. */
    function emitProbed(node: UiNode, indent: string, parentCtx: Ctx, opts: PrimitiveOpts) {
      const probed = checks.probes.get(node);
      // A composable call cannot be evaluated ahead; markup has no memo of such a read.
      if (!probed || probed.probes.some(composable)) return emitShown(node, indent, parentCtx, opts);
      const pad = indent + "    ";
      const ready = next("__kiln_ready_");
      line(indent, "KilnScope {", node.span);
      line(pad, `val ${ready} = kilnPlain {`);
      line(pad + "    ", `kilnUiMemosHadValue(${probed.memos.map(uName).join(", ")}) || kilnUiProbe {`);
      emitProbes(probed.probes, pad + "        ");
      line(pad + "    ", "}");
      line(pad, "}");
      line(pad, `if (${ready}) {`);
      emitShown(node, pad + "    ", parentCtx, opts);
      line(pad, "}");
      line(indent, "}");
    }

    function still(expression: LogicExpr): boolean {
      return unchanging(expression, emitting, constants.get(emitting) ?? new Set());
    }

    /**
     * Whether the code of a branch reads nothing which can change, so that running it with the code around
     * costs no write anything. The core counts a branch as a region of its own, so without the scope of the
     * condition a read in it would reach whatever is around. Anything not understood reads.
     */
    function inert(node: UiNode): boolean {
      if (node.provided || checks.parts.has(node) || checks.probes.has(node)) return false;
      switch (node.kind) {
        case "value": return still(node.expression);
        case "conditional": return still(node.test) && inert(node.yes) && inert(node.no);
        case "fragment": return node.children.every(inert);
        case "callback": return !node.setup.length && inert(node.body);
        case "slot": return false;
      }
      // These have scopes of their own, or had them left out after this same check.
      if (node.category === "flow") return node.name === "Show" || node.name === "Switch" || node.name === "For";
      if (node.category !== "primitive" || node.name !== "Box" && node.name !== "Text") return false;
      const rules = rulesOf(styles, node);
      const moves = rules.variants(whereOf(styles, node)).any((_, world) => {
        const { transitions, animations } = rules.motionAt(world, keyframes);
        return transitions.length > 0 || animations.length > 0;
      });
      return !moves && node.children.every(inert) && Object.entries(node.attributes).every(([name, attribute]) => {
        switch (attribute.kind) {
          case "value": return name !== "data-theme" && still(attribute.expression);
          case "classes": return attribute.entries.every(entry => !entry.test || still(entry.test));
          case "style": return Object.values(attribute.style).every(size => still(size.expression));
          default: return false;
        }
      });
    }

    /**
     * `Show` and `Switch` which need no scope: every condition always gives the same, there is no exit to wait
     * for, and no branch reads anything which changes.
     */
    function stillBranches(node: Extract<UiNode, { kind: "tag" }>, exitDurationMs: number): boolean {
      const always = (tag: Extract<UiNode, { kind: "tag" }>) => tag.attributes.when?.kind === "value" &&
        still(tag.attributes.when.expression) && tag.children.every(inert);
      const fallback = node.attributes.fallback;
      if (fallback && !(fallback.kind === "node" ? inert(fallback.node)
        : fallback.kind === "value" && still(fallback.expression))) return false;
      if (node.name === "Show") return exitDurationMs === 0 && always(node);
      return node.name === "Switch" && node.children.length > 0 &&
        node.children.every(child => child.kind === "tag" && child.name === "Match" && always(child));
    }

    function composable(probe: Probe): boolean {
      return "expr" in probe ? needsComposableEvaluation(probe.expr) : needsComposableEvaluation(probe.when) || probe.then.some(composable);
    }

    function emitProbes(probes: Probe[], indent: string) {
      for (const probe of probes) {
        if ("expr" in probe) line(indent, `val ${next("__kiln_p_")} = ${writer.expression(probe.expr)}`, probe.expr.span);
        else {
          line(indent, `if (${probe.is ? "" : "!"}kilnUiTruthy(${writer.expression(probe.when)})) {`, probe.when.span);
          emitProbes(probe.then, indent + "    ");
          line(indent, "}");
        }
      }
    }

    function memosReady(names: string[]) {
      return `kilnUiMemosReady(${names.map(uName).join(", ")})`;
    }

    function emitShown(node: UiNode, indent: string, parentCtx: Ctx, opts: PrimitiveOpts) {
      if (node.provided) return provide(node, indent, inner => emitProvidedNode(node, inner, parentCtx, opts));
      emitProvidedNode(node, indent, parentCtx, opts);
    }

    function emitProvidedNode(node: UiNode, indent: string, parentCtx: Ctx, opts: PrimitiveOpts) {
      // The containers are inline: without a scope of its own, a new mode or window class read by
      // one element would recompose the whole component.
      if (windowReaders.size && elementReads(node, windowReaders)) {
        line(indent, "KilnScope {", node.span);
        emitUnscoped(node, indent + "    ", parentCtx, opts);
        line(indent, "}");
        return;
      }
      emitUnscoped(node, indent, parentCtx, opts);
    }

    function emitUnscoped(node: UiNode, indent: string, parentCtx: Ctx, opts: PrimitiveOpts) {
      if (node.kind === "fragment") {
        for (const ch of node.children) emitNode(ch, indent, parentCtx);
        return;
      }
      if (node.kind === "slot") {
        const basisW = parentCtx.basisWExpr;
        // With an element around, the slot says what that element is, known or not; without one the block
        // is that of the call, which has said it.
        if (!slotAtRoot(emitting.body) && slotsWithBasis(modules, css).has(`${module.file}::${emitting.name}`)) {
          line(indent, `CompositionLocalProvider(LocalKilnContaining provides KilnContaining(${knownDp(basisW)}, ${
            knownDp(parentCtx.basisHExpr)})) { ${uName(node.name)}() }`, node.span);
        } else {
          line(indent, `${uName(node.name)}()`, node.span);
        }
        return;
      }
      if (node.kind === "value") {
        const expr = evalExpr(node.expression, indent);
        const textVal = `kilnTextValue(${expr})`;
        // As the anonymous box of a browser, in a column which stretches its items: `text-align` needs the width.
        const fills = inheritsTextAlign && parentCtx.alignItems === "stretch" && !parentCtx.isRow &&
          (parentCtx.kind === "flex" || parentCtx.kind === "column" && parentCtx.definiteCross);
        line(indent, `if (${textVal}.isNotEmpty()) ${looseText(textVal, fills)}`, node.span);
        return;
      }
      if (node.kind === "callback") {
        emitNode(node.body, indent, parentCtx, opts);
        return;
      }
      if (node.kind === "conditional") {
        const scoped = !(still(node.test) && inert(node.yes) && inert(node.no));
        if (scoped) line(indent, "KilnScope {", node.span);
        const pad = scoped ? indent + "    " : indent;
        const test = evalExpr(node.test, pad);
        line(pad, `if (kilnUiTruthy(${test})) {`);
        emitNode(node.yes, pad + "    ", parentCtx, opts);
        line(pad, "} else {");
        emitNode(node.no, pad + "    ", parentCtx, opts);
        line(pad, "}");
        if (scoped) line(indent, "}");
        return;
      }

      // === Component Call ===
      if (node.category === "component") {
        emitComponentCall(node, indent, parentCtx);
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
      if (parentCtx.kind === "row" || parentCtx.kind === "column") {
        line(indent, "Spacer(Modifier.weight(1f))");
      }
    }

    function emitComponentCall(node: Tag, indent: string, parentCtx: Ctx) {
      const targetMod = modules.find(m => m.file === node.componentFile);
      const targetComp = targetMod?.components.find(c => c.name === node.name);
      const pkg = node.componentFile && uiPackage(node.componentFile);
      const slot = targetComp?.props.find(p => p.name === "children");
      const meta = node.componentFile ? compMeta.get(`${node.componentFile}::${node.name}`) : undefined;
      // `LocalKilnContaining` is seen by everything below, so a call which depends on it is always told its own
      // block, `NaN` when not known. The root of the calling component is in the caller's block: it passes on.
      const told = targetMod && targetComp && readsContaining(modules, css, targetMod, targetComp) &&
        !rootTags(emitting.body).includes(node);
      const invoke = (pad: string, args: string[], prefix = "Ui_", around?: Ctx) => {
        if (!told) return emitComponentInvoke(node, targetComp, pkg, slot, pad, args, prefix, around);
        line(pad, `CompositionLocalProvider(LocalKilnContaining provides KilnContaining(${knownDp(parentCtx.basisWExpr)}, ${
          knownDp(parentCtx.basisHExpr)})) {`);
        emitComponentInvoke(node, targetComp, pkg, slot, pad + "    ", args, prefix, around);
        line(pad, "}");
      };
      const wraps = meta ? rootWraps(meta, modules, css, compMeta) : [];
      /** Tells the component that the size along an axis is given; `value` is a Kotlin Boolean. */
      const forcedArg = (axis: Axis, value: string) =>
        `${forcedParam(axis)} = ${meta!.needsParent ? `{ __kiln_v: Int -> ${value} }` : value}`;
      const injected = parentCtx.injected;
      if (injected) return invoke(indent, [`modifier = ${injected}`]);
      // As the root of the calling component it is no flex item of anything this component can see.
      if (asScreen && rootTags(emitting.body).includes(node) &&
          pageVariants(modules, css).has(`${node.componentFile}::${node.name}`)) {
        // The page places it, not this component: its own screen function.
        const fills = targetComp && targetMod && screenRootFills(moduleStyles(targetMod, css), targetComp);
        return emitComponentInvoke(node, targetComp, pkg, slot, indent,
          fills ? ["modifier = Modifier.fillMaxWidth()"] : [], "Page_");
      }
      if (!meta?.rules) {
        const described = meta && !meta.isSinglePrimitiveRoot && meta.variants.length ? 
          describePlacement(parentCtx, node.name, node.span) : null;
        if (!described) return invoke(indent, [], "Ui_", parentCtx);
        const key = `${node.componentFile}::${node.name}`;
        let found = placements.get(key);
        if (!found) placements.set(key, found = new Map());
        const signature = JSON.stringify(described.placement);
        let placement = found.get(signature);
        if (!placement) {
          if (found.size >= maxPlacements) {
            throw new ComponentRootError("KCSS0027", { reason: `<${node.name}> is called under more than ${maxPlacements} ` +
              "kinds of parent: each level of a recursion gives it another one. Put its roots in one element" }, node.span);
          }
          found.set(signature, placement = { ...described.placement, id: found.size + 1 });
        }
        return invoke(indent, [
          ...described.inputs.map((expr, i) => `__kilnIn${i} = ${expr}`),
          ...(described.bits ? [`__kilnCtx = ${described.bits}`] : []),
        // A placement found now has no import yet: the build prints this module again.
        ], placedNames.get(`${key}#${placement.id}`) ?? "Ui_", parentCtx);
      }
      // As the root of the calling component it is no flex item of anything this component can see.
      if (parentCtx.kind === "root" && node === emitting.body) return invoke(indent, []);
      const scoped = callerVariants(meta, meta.rules(), whereOf(styles, node), parentCtx);
      let variants = scoped.variants;
      const inAbsolute = parentCtx.kind === "box" &&
        variants.every(s => s.position === "absolute" || s.isHidden) && !variants.every(s => s.isHidden);
      if (inAbsolute) {
        const visible = variants.restrict(s => !s.isHidden);
        // Where the root is at rest decides how it is placed: that is outside the lambda, which alone
        // knows the running values. They are added to the target inside it.
        const rest = meta.motion.length ? scoped.atRest.restrict(s => !s.isHidden) : visible;
        const motion = (slot: boolean) => meta.motion.length
          ? chainPart(visible, (s, world) => absoluteMotion(s, (s as InMotion).atRest, ctxAt(parentCtx, world), slot))
          : "";
        const simple = (s: ResolvedElementStyle, world: World) =>
          trySimpleAbsoluteModifier(s, ctxAt(parentCtx, world), borderVaries(rest, parentCtx));
        const shift = (s: ResolvedElementStyle, world: World) =>
          absoluteShift(s, computeBoxDimensions(s, ctxAt(parentCtx, world), false).margins);
        // Only the caller knows what a percentage size of the component's root is of.
        const percentSizes = (s: ResolvedElementStyle, world: World) => {
          const ctx = ctxAt(parentCtx, world);
          const size = (name: "width" | "height", length: ParsedLength | null, basis: string | null) => {
            const kt = length?.percent != null && !meta.inline?.[name] ? ktResolveLenDouble(length, basis) : null;
            return !kt ? "" : kt.includes(".kiln") ? `.let { __m -> (${kt})?.let { __m.${name}(it.dp) } ?: __m }` : `.${name}((${kt}).dp)`;
          };
          return size("width", s.width, ctx.basisWExpr) + size("height", s.height, ctx.basisHExpr);
        };
        // Neither the modifiers nor the slot know a percentage `min-` or `max-` size.
        const limited = rest.any(s => [s.minWidth, s.maxWidth, s.minHeight, s.maxHeight].some(length => length?.percent != null));
        if (!limited && rest.every((s, world) => Boolean(simple(s, world)))) {
          const mod = chainPart(rest, (s, world) => simple(s, world)!.mod + shift(s, world) + percentSizes(s, world)) + motion(false);
          const forced = wraps.flatMap(axis => {
            const value = booleanExpression(rest.decide((s, world) =>
              String(simple(s, world)![axis === "v" ? "stretchH" : "stretchW"])));
            return value === "false" ? [] : [forcedArg(axis, value)];
          });
          invoke(indent, [...scoped.args(`Modifier${mod}`, indent), ...forced]);
          return;
        }
        const slotArgs = absoluteSlotArgs(rest, parentCtx);
        if (meta.ownsZIndex || limited || slotArgs.some(arg => arg.includes("__kiln_v"))) {
          // A `min-` size which the ratio cannot keep beside a `max-` size of the other side breaks the ratio
          // in the browser; the root's own `aspectRatio` in Compose would not.
          const opposed = (min: ParsedLength | null, max: ParsedLength | null) =>
            min !== null && max !== null && (min.percent !== null || max.percent !== null);
          if (visible.any(s => s.aspectRatio !== null &&
              (opposed(s.minWidth, s.maxHeight) || opposed(s.minHeight, s.maxWidth)))) {
            throw new ComponentRootError("KCSS0027", { reason: `<${node.name}> has \`position: absolute\`, \`aspect-ratio\`, ` +
              "a `min-` size and a `max-` size of the other side, one of them in percent, on its root: keep one of the two" }, node.span);
          }
          const placed = absolutePlaced(meta, visible, parentCtx);
          const forced = wraps.flatMap(axis => {
            const value = placed.stretched(axis);
            return value === "false" ? [] : [forcedArg(axis, value)];
          });
          invoke(indent, [...scoped.args(`Modifier${placed.modifier}`, indent), ...forced]);
        } else {
          const moved = chainPart(rest, (s, world) => shift(s, world) + percentSizes(s, world)) + motion(true);
          // As an element in place, the root takes a size from the insets only if told; `style` overrides them.
          const filled = (flag: string, call: string, given?: UiInlineSize) =>
            given ? "" : `.let { __m -> if (${flag}) __m.${call}() else __m }`;
          emitAbsoluteWrapper(node, rest, indent, parentCtx, (sw, sh) => {
            const mod = filled(sw, "fillMaxWidth", meta.inline?.width) +
              filled(sh, "fillMaxHeight", meta.inline?.height) + moved;
            invoke(indent + "    ", [...(mod ? scoped.args(`Modifier${mod}`, indent + "    ") : []),
              ...wraps.map(axis => forcedArg(axis, axis === "v" ? sh : sw))]);
          }, slotArgs);
        }
        return;
      }
      if (variants.every(s => s.isHidden)) return invoke(indent, []);
      variants = variants.restrict(s => !s.isHidden);
      const { layoutOf, sizes } = componentLayout(meta, parentCtx, variants, indent);
      const scopeAt = (s: ResolvedElementStyle, world: World) => layoutOf(s, world).scope;
      // Alignment of content which does not fit goes with the parent modifiers (F5); a given size is a flag.
      const aligned = wraps.map(axis => chainPart(variants, (s, world) => {
        const ctx = ctxAt(parentCtx, world);
        if ((axis === "v" ? ctx.openH : ctx.openW) || forcedByParent(s, ctx, axis)) return "";
        const align = givenAlign(s, ctx, axis);
        return align === "start" ? "" : unboundedContent(axis, align);
      })).join("");
      // A percentage minimum is added by the caller too, so the component must not wrap below it.
      const forced = wraps.flatMap(axis => {
        const value = booleanExpression(variants.decide((s, world) => String(
          forcedByParent(s, ctxAt(parentCtx, world), axis) || minSize(s, axis)?.percent != null)));
        return value === "false" ? [] : [forcedArg(axis, value)];
      });
      const scopePart = chainPart(variants, (s, world) => scopeAt(s, world).outerMod);
      const part = scopePart + aligned + chainPart(variants, sizes);
      const spacer = (side: "mainAutoBefore" | "mainAutoAfter") =>
        emitMainAutoSpacerWhen(indent, parentCtx, variants, (s, world) => scopeAt(s, world)[side]);
      spacer("mainAutoBefore");
      invoke(indent, [...(part ? scoped.args(`Modifier${part}`, indent) : []), ...forced]);
      spacer("mainAutoAfter");
    }

    /**
     * Variants of a component root as its caller sees them: media booleans are the caller's own,
     * class and state conditions are numbered and supplied by the component through `__kilnParent`.
     */
    function callerVariants(meta: ComponentRootMeta, rules: ElementRules, where: string, parentCtx: Ctx) {
      // A value in motion is the component's and arrives through `__kilnParent`; `atRest` are the targets.
      const own = rules.axes.filter(axis => axis.kind !== "media");
      if (meta.needsParent && own.length > 31) {
        throw new StyleAxisLimitError(where, own.length, ["component-root-states"]);
      }
      for (const axis of rules.axes) if (axis.kind === "media") axis.kt = mediaKt.get(axis.id)!;
      own.forEach((axis, i) => { axis.kt = `((__kiln_v and ${1 << i}) != 0)`; });
      const base = meta.needsParent ? rules.variants(where) : rules.mediaVariants(where);
      const withZ = meta.ownsZIndex
        ? base.override(style => new Proxy(style, { get(t, p, r) { return p === "zIndex" ? null : Reflect.get(t, p, r); } }))
        : base;
      const running = meta.motion.length
        ? withZ.override((style): InMotion => ({ ...meta.motion.reduce(
          (s, { channel, peak, state }, i) => channel.set(s, `__kiln_mv${i}${state ? ".value" : ""}`, peak), style),
          atRest: style }))
        : withZ;
      const variants = running.extend(parentCtx.dyn?.axes ?? [], undefined, where);
      const atRest = withZ.extend(parentCtx.dyn?.axes ?? [], undefined, where);
      const args = (modifier: string, indent: string): string[] => {
        if (!meta.needsParent) return [`modifier = ${modifier}`];
        const name = next("__kiln_pm_");
        const params = ["__kiln_v: Int", ...(meta.inline?.width ? ["__kiln_w: () -> Double"] : []),
          ...(meta.inline?.height ? ["__kiln_h: () -> Double"] : []),
          ...meta.motion.map(({ state }, i) => `__kiln_mv${i}: ${state ? RUNNING_STATE : "Double"}`)];
        line(indent, `val ${name} = { ${params.join(", ")} -> ${modifier} }`);
        return [`__kilnParent = ${name}`];
      };
      return { variants, atRest, args };
    }

    /**
     * Everything a flex item which is a component gets from its parent, as for a plain element:
     * the parent-scope modifier and the sizes the component cannot derive from its own styles.
     */
    function componentLayout(
      meta: Pick<ComponentRootMeta, "isText" | "isEmptyLeaf" | "inline">,
      parentCtx: Ctx,
      variants: StyleVariants,
      indent: string,
    ) {
      const densityExpr = declareDensity(variants, parentCtx, indent);
      // The sizes of `style` of the root come from the component with its conditions.
      const given = (size: UiInlineSize | undefined, name: string) => size && { unit: size.unit, kt: `${name}()` };
      const inlineStyle: InlineKt | undefined = meta.inline &&
        { width: given(meta.inline.width, "__kiln_w"), height: given(meta.inline.height, "__kiln_h") };
      const cache = new Map<World, Layout>();
      const layoutOf = (s: ResolvedElementStyle, world: World): Layout => {
        let found = cache.get(world);
        if (!found) {
          const ctx = ctxAt(parentCtx, world);
          const dims = computeBoxDimensions(s, ctx, false);
          const scope = buildParentScopeMod(s, ctx, {
            isText: meta.isText,
            isEmptyLeaf: meta.isEmptyLeaf,
            baseModExpr: "",
            basisWExpr: ctx.basisWExpr,
            basisHExpr: ctx.basisHExpr,
            resolvedWExpr: dims.resolvedWExpr,
            resolvedHExpr: dims.resolvedHExpr,
            resolvedBasisExpr: dims.resolvedBasisExpr,
            effMaxWExpr: dims.effMaxWExpr,
            effMaxHExpr: dims.effMaxHExpr,
            effMinWExpr: dims.effMinWExpr,
            effMinHExpr: dims.effMinHExpr,
            mLeftExpr: dims.mLeftExpr,
            mTopExpr: dims.mTopExpr,
            mRightExpr: dims.mRightExpr,
            mBottomExpr: dims.mBottomExpr,
            margins: dims.margins,
            densityExpr,
            clips: s.overflowHidden,
            rawBasisExpr: dims.rawBasisExpr,
            zeroBasis: dims.zeroBasis,
            rawWExpr: dims.rawWExpr,
            rawHExpr: dims.rawHExpr,
            running: dims.running,
            signedMargins: dims.signedMargins,
            inlineStyle,
            edgeHExpr: dims.edgeHExpr,
            edgeVExpr: dims.edgeVExpr,
          });
          cache.set(world, found = { ctx, dims, scope, stretchW: false, stretchH: false });
        }
        return found;
      };
      const input: SizeInput = { root: false, densityExpr, opts: {}, role: "caller" };
      const tag = meta.isText ? "Text" : "Box";
      const percent = (length: ParsedLength | null) => length?.percent != null;
      const sizes = (s: ResolvedElementStyle, world: World) => {
        const layout = layoutOf(s, world);
        return (inlineStyle?.width ? "" : widthGroup(tag, s, layout, input)) +
          (inlineStyle?.height ? "" : heightGroup(s, layout, input)) +
          (inlineStyle ? dynamicSizeGroup(tag, inlineStyle, s, layout, input) : "") +
          ([s.minWidth, s.maxWidth, s.minHeight, s.maxHeight].some(percent) ? minMaxGroup(s, layout) : "");
      };
      return { layoutOf, sizes };
    }

    /**
     * Modifier calls which depend on the variant, as a chain suffix: appended directly when they
     * are the same everywhere, otherwise selected with `.then(...)`.
     */
    function chainPart(variants: StyleVariants, group: (s: ResolvedElementStyle, world: World) => string): string {
      if (!variants.varies(group)) return group(variants.styleAt(0), variants.worlds[0]);
      const chosen = variants.expr((s, world) => `Modifier${group(s, world)}`);
      return chosen.startsWith("(") ? `.then${chosen}` : `.then(${chosen})`;
    }

    function emitMainAutoSpacerWhen(
      indent: string,
      parentCtx: Ctx,
      variants: StyleVariants,
      present: (s: ResolvedElementStyle, world: World) => boolean,
    ) {
      const decision = variants.decide((s, world) => String(present(s, world)));
      const condition = booleanExpression(decision);
      if (condition === "false") return;
      if (condition === "true") return emitMainAutoSpacer(indent, parentCtx);
      line(indent, `if (${condition}) {`);
      emitMainAutoSpacer(indent + "    ", parentCtx);
      line(indent, "}");
    }

    /**
     * The parent which the content of a component's slot has: the element around `{props.children}`,
     * through the components between. `null`: the component puts no element of its own around it.
     */
    function slotContext(owner: UiModule, node: UiNode, seen: Set<UiComponent>): ParentLayoutContext | null {
      const first = (nodes: UiNode[]) => {
        for (const child of nodes) {
          const found: ParentLayoutContext | null = slotContext(owner, child, seen);
          if (found) return found;
        }
        return null;
      };
      if (node.kind === "fragment") return first(node.children);
      if (node.kind === "conditional") return first([node.yes, node.no]);
      if (node.kind === "callback") return slotContext(owner, node.body, seen);
      if (node.kind !== "tag") return null;
      if (node.category === "primitive" && holdsSlot(node.children)) {
        const own = moduleStyles(owner, css);
        const v = rulesOf(own, node).variants(whereOf(own, node));
        const found = v.collect(s => !s.isHidden ? {
          isRow: s.direction === "row", wraps: s.wrap, alignItems: s.alignItems, justifyContent: s.justifyContent,
        } : null).find(x => x !== null);
        return found ? { ...defaultRootContext(), kind: "flex", ...found } : null;
      }
      if (node.category === "component" && holdsSlot(node.children)) {
        const inner = modules.find(found => found.file === node.componentFile);
        const component = inner?.components.find(found => found.name === node.name);
        if (inner && component && !seen.has(component)) {
          return slotContext(inner, component.body, new Set([...seen, component]));
        }
      }
      return first([...node.children,
        ...Object.values(node.attributes).flatMap(value => value.kind === "node" ? [value.node] : [])]);
    }

    function emitComponentInvoke(
      node: Extract<UiNode, { kind: "tag" }>,
      targetComp: UiComponent | undefined,
      pkg: string | undefined,
      slot: UiComponent["props"][number] | undefined,
      indent: string,
      layoutArgs: string[],
      prefix = "Ui_",
      /** The parent of a transparent component: also that of content it puts at its root. */
      around?: Ctx,
    ) {
      const args: string[] = [];
      for (const [name, attr] of Object.entries(node.attributes)) {
        if (attr.kind !== "value") continue;
        // KILN-17: the expression moves into a read function, so the caller's scope does not
        // subscribe to it; only the component readers do. Handlers stay values, and a call
        // allowed only in `@Composable` is computed before the call.
        const propType = targetComp?.props.find(prop => prop.name === name)?.type ?? attr.expression.type;
        if (isFunctionProp(propType)) {
          const slotType = propType.kind === "nullable" ? propType.inner : propType;
          const unit = slotType.kind === "function" && slotType.returnType.kind === "void" && !slotType.async;
          args.push(`${uName(name)} = ${unit ? writer.handler(attr.expression, slotType.params.map(p => p.type), true) : writer.expression(attr.expression, propType)}`);
        } else if (needsComposableEvaluation(attr.expression)) {
          args.push(`${uName(name)} = { ${evalExpr(attr.expression, indent)} }`);
        } else {
          args.push(`${uName(name)} = { ${writer.expression(attr.expression)} }`);
        }
      }
      args.push(...layoutArgs);
      const qualified = prefix.startsWith("Placed") ? prefix
        : `${pkg ? `${pkg}.` : ""}${prefix}${safeIdentifier(node.name)}`;
      if (slot && node.children.length > 0) {
        line(indent, `${qualified}(`, node.span);
        for (const arg of args) line(indent + "    ", `${arg},`);
        line(indent + "    ", `${uName("children")} = {`);
        const owner = targetComp && modules.find(found => found.components.includes(targetComp));
        const inside = owner ? slotContext(owner, targetComp.body, new Set([targetComp])) : null;
        const passed = !inside && around && targetComp && owner &&
          rootSlot(owner, targetComp, modules, new Set());
        let content: Ctx = inside ? { ...inside, basisHExpr: null } : passed ? around : defaultRootContext();
        if (!passed && targetComp && slotsWithBasis(modules, css).has(`${node.componentFile}::${node.name}`)) {
          const containing = next("__kiln_cb_");
          // Which sides are definite is known by the element which measures itself: `null` is `auto`.
          for (const [side, part] of [["W", "width"], ["H", "height"]]) {
            line(indent + "        ", `val ${containing}${side} = LocalKilnContaining.current.${part}.takeUnless { it.isNaN() }`);
          }
          content = { ...content, basisWExpr: `${containing}W`, basisHExpr: `${containing}H` };
        }
        for (const ch of node.children) emitNode(ch, indent + "        ", content);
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
      parentCtx: Ctx,
    ) {
      const exitDurationMs = showExitDurationMs(node, css && { ...css, modules: ownSheets });

      const emitFallback = (attr: UiValue | undefined, pad: string) => {
        if (attr?.kind === "node") emitNode(attr.node, pad, parentCtx);
        else if (attr?.kind === "value") {
          const e = evalExpr(attr.expression, pad);
          line(pad, looseText(`kilnTextValue(${e})`));
        }
      };
      const emitBody = (children: UiNode[], values: string[], pad: string) => {
        const cb = children.length === 1 && children[0].kind === "callback" ? children[0] : undefined;
        if (!cb) {
          for (const ch of children) emitNode(ch, pad, parentCtx);
          return;
        }
        cb.parameters.forEach((param, index) => line(pad, `val ${uName(param.name)} = ${values[index] ?? "null"}`, param.span));
        runSetup(cb.setup, pad);
        emitNode(cb.body, pad, parentCtx);
      };

      // KILN-96: the content of a row is made above the scope of the list. Made inside it, it would be a new
      // function on every change of the items, and Compose would run again every row and its slots.
      let row = "";
      if (node.name === "For") {
        row = next("__kiln_row_");
        const item = writer.type(listElement(node.attributes.each));
        const kind = forKeyMode(node.attributes.keyed).kind;
        line(indent, `val ${row}: @Composable (() -> ${item}, () -> Double) -> Unit = { __item, __index ->`, node.span);
        emitBody(node.children, [kind === "identity" ? "__item()" : "__item", kind === "positional" ? "__index()" : "__index"], indent + "    ");
        line(indent, "}");
      }

      // KILN-99: a condition which cannot change has nothing to hear of, so no scope of its own.
      const scoped = !stillBranches(node, exitDurationMs);
      if (scoped) line(indent, "KilnScope {", node.span);
      const pad = scoped ? indent + "    " : indent;

      if (node.name === "Show" || node.name === "Match") {
        const when = readAttr(node, "when", "false", pad);
        const keyed = node.attributes.keyed?.kind === "value" &&
          node.attributes.keyed.expression.kind === "booleanLiteral" &&
          node.attributes.keyed.expression.value;
        if (exitDurationMs > 0) {
          // Read while it shows: an accessor first called during the exit would have nothing to give.
          line(pad, `val kilnShown = kilnShowValue(${when})`);
          line(pad, `if (kilnUiTruthy(${when})) kilnShown()`);
          line(pad, `KilnShowPresence(visible = kilnUiTruthy(${when}), exitDurationMs = ${Math.round(exitDurationMs)}L, fallback = {`);
          emitFallback(node.attributes.fallback, pad + "    ");
          line(pad, "}) {");
          emitBody(node.children, ["kilnShown"], pad + "    ");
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
        const onReset = readHandler(node, "onReset", pad);
        const fbAttr = node.attributes.fallback;
        line(pad, `KilnErrored(error = ${errorProp}, onReset = ${onReset}, fallback = { __err, __reset ->`);
        if (fbAttr?.kind === "node" && fbAttr.node.kind === "callback") {
          const cb = fbAttr.node;
          cb.parameters.forEach((param, index) => line(pad + "    ", `val ${uName(param.name)} = ${index === 0 ? "__err" : "__reset"}`, param.span));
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
        const mode = forKeyMode(node.attributes.keyed);
        const positional = mode.kind === "positional";
        const selector = mode.kind === "selector" ? evalExpr(mode.expression, pad, listSelectorType(node.attributes.each)) : undefined;
        const keyExpr = positional ? "__index" : selector ? `${selector}(__item)` : "kilnUiIdentity(__item)";
        line(pad, `KilnFor(items = ${each}, selector = { __item, __index -> ${keyExpr} }, fallback = {`);
        emitFallback(node.attributes.fallback, pad + "    ");
        line(pad, `}, content = ${row})`);
      }

      if (scoped) line(indent, "}");
    }

    /**
     * How an absolute component root in motion differs from the slot, which holds the target: an offset,
     * and the size where it moves.
     */
    function absoluteMotion(s: ResolvedElementStyle, target: ResolvedElementStyle, ctx: ParentLayoutContext, slot: boolean): string {
      const moved = (now: ParsedLength | null, then: ParsedLength | null, basis: string | null) => {
        const a = ktResolveLenDouble(now, basis), b = ktResolveLenDouble(then, basis);
        return !a || !b || a === b ? null : `(((${a}) ?: 0.0) - ((${b}) ?: 0.0))`;
      };
      const sum = (...parts: (string | null)[]) => parts.filter(Boolean).join(" + ") || null;
      const axis = (name: "width" | "height", from: 0 | 3, to: 2 | 1) => {
        const basis = name === "width" ? ctx.basisWExpr : ctx.basisHExpr;
        const side = (index: number) => sum(moved(s.inset[index], target.inset[index], index % 2 ? ctx.basisWExpr : ctx.basisHExpr),
          moved(s.margin[index], target.margin[index], ctx.basisWExpr));
        const atEnd = s.inset[from] === null && s.inset[to] !== null;
        const end = side(to);
        // Without a slot the root applies its own running length; a percentage of the parent is added here.
        const size = !(slot || s[name]?.dyn?.pct) || moved(s[name], target[name], basis) === null
          ? null : ktResolveLenDouble(s[name], basis);
        const stretched = s[name] === null && s.inset[from] !== null && s.inset[to] !== null;
        const both = stretched ? sum(side(from), end) : null;
        return {
          offset: atEnd ? end && `-(${end})` : side(from),
          size,
          grow: both && `-(${both})`,
          atEnd,
        };
      };
      const h = axis("width", 3, 1), v = axis("height", 0, 2);
      const args = [
        h.offset && `x = ${h.offset}`, v.offset && `y = ${v.offset}`, h.size && `width = ${h.size}`, v.size && `height = ${v.size}`,
        h.grow && `growWidth = ${h.grow}`, v.grow && `growHeight = ${v.grow}`,
      ].filter(Boolean);
      if (!args.length) return "";
      if (h.atEnd) args.push("atEndX = true");
      if (v.atEnd) args.push("atEndY = true");
      return `.kilnAbsoluteMotion(${args.join(", ")})`;
    }

    /** `variants` holds only worlds where the element is absolute in a `Box` parent. */
    function absoluteSlotArgs(variants: StyleVariants, parentCtx: Ctx): string[] {
      type Argument = (s: ResolvedElementStyle, ctx: ParentLayoutContext) => string | null;
      const args: string[] = [];
      /** Adds an argument when any variant needs it; `absent` is the slot's default. */
      const argument = (name: string, value: Argument, absent = "null") => {
        const at = (s: ResolvedElementStyle, world: World) => value(insetsWithMargins(s), ctxAt(parentCtx, world));
        const project = (s: ResolvedElementStyle, world: World) => at(s, world) ?? absent;
        if (variants.every((s, world) => at(s, world) === null)) return;
        args.push(`${name} = ${variants.expr(project)}`);
      };
      const flag = (value: boolean) => value ? "true" : null;
      const edge = (value: number) => value !== 0 ? ktDouble(value) : null;
      argument("left", (s, c) => ktResolveLenDouble(s.inset[3], c.basisWExpr));
      argument("top", (s, c) => ktResolveLenDouble(s.inset[0], c.basisHExpr));
      argument("right", (s, c) => ktResolveLenDouble(s.inset[1], c.basisWExpr));
      argument("bottom", (s, c) => ktResolveLenDouble(s.inset[2], c.basisHExpr));
      argument("parentBorderLeft", (_, c) => edge(c.parentBorder[3]), "0.0");
      argument("parentBorderTop", (_, c) => edge(c.parentBorder[0]), "0.0");
      argument("parentBorderRight", (_, c) => edge(c.parentBorder[1]), "0.0");
      argument("parentBorderBottom", (_, c) => edge(c.parentBorder[2]), "0.0");
      argument("parentPadLeft", (_, c) => edge(c.parentPad[3]), "0.0");
      argument("parentPadTop", (_, c) => edge(c.parentPad[0]), "0.0");
      argument("parentPadRight", (_, c) => edge(c.parentPad[1]), "0.0");
      argument("parentPadBottom", (_, c) => edge(c.parentPad[2]), "0.0");
      argument("padBoxW", (_, c) => c.basisWExpr);
      argument("padBoxH", (_, c) => c.basisHExpr);
      argument("explicitW", (s, c) => ktResolveLenDouble(s.width, c.basisWExpr));
      argument("explicitH", (s, c) => ktResolveLenDouble(s.height, c.basisHExpr));
      argument("autoMarginLeft", s => flag(s.margin[3] === null), "false");
      argument("autoMarginRight", s => flag(s.margin[1] === null), "false");
      argument("autoMarginTop", s => flag(s.margin[0] === null), "false");
      argument("autoMarginBottom", s => flag(s.margin[2] === null), "false");
      argument("alignSelf", s => s.alignSelf !== "auto" ? ktAlignEnum(s.alignSelf) : null, "LayoutAlignment.Auto");
      argument("parentAlignItems", (_, c) => c.alignItems !== "stretch" ? ktAlignEnum(c.alignItems) : null, "LayoutAlignment.Stretch");
      argument("parentJustify", (_, c) => c.justifyContent !== "start" ? ktAlignEnum(c.justifyContent) : null, "LayoutAlignment.Start");
      argument("parentIsRow", (_, c) => c.isRow ? null : "false", "true");
      argument("zIndex", s => s.zIndex !== null ? ktFloat(s.zIndex) : null);
      argument("aspectRatio", s => s.aspectRatio !== null ? ktDouble(s.aspectRatio) : null);

      return args;
    }

    function emitAbsoluteWrapper(
      node: Tag,
      variants: StyleVariants,
      indent: string,
      parentCtx: Ctx,
      renderInner: (stretchWExpr: string, stretchHExpr: string, ratioWExpr: string, ratioHExpr: string) => void,
      args = absoluteSlotArgs(variants, parentCtx),
    ) {
      const swVar = next("__kiln_sw_");
      const shVar = next("__kiln_sh_");
      line(indent, `KilnAbsoluteSlot(${args.join(", ")}) { ${swVar}, ${shVar}, __kiln_rw, __kiln_rh ->`, node.span);
      renderInner(swVar, shVar, "__kiln_rw", "__kiln_rh");
      line(indent, "}");
    }

    /**
     * An absolute component root which `KilnAbsoluteSlot` cannot take: the component's state selects the
     * slot's arguments, or its `z-index`, and only the component knows it. The same geometry is computed
     * inside the modifier of the root, from the running values. `variants` as in `emitAbsoluteWrapper`.
     */
    function absolutePlaced(meta: ComponentRootMeta, variants: StyleVariants, parentCtx: Ctx) {
      const BLOCK_W = "__kiln_bw", BLOCK_H = "__kiln_bh";
      const contextAt = (world: World): ParentLayoutContext =>
        ({ ...ctxAt(parentCtx, world), basisWExpr: BLOCK_W, basisHExpr: BLOCK_H, staticW: null, staticH: null });
      type Value = (s: ResolvedElementStyle, ctx: ParentLayoutContext) => string | null;
      const cache = new Map<World, ReturnType<typeof computeBoxDimensions>>();
      const dims = (s: ResolvedElementStyle, world: World) => {
        let found = cache.get(world);
        if (!found) cache.set(world, found = computeBoxDimensions(s, contextAt(world), false));
        return found;
      };
      const args: string[] = [];
      const argument = (name: string, value: (s: ResolvedElementStyle, world: World) => string, absent: string) => {
        if (variants.every((s, world) => value(s, world) === absent)) return;
        args.push(`${name} = ${variants.expr(value)}`);
      };
      const of = (value: Value, absent = "null") => (s: ResolvedElementStyle, world: World) => value(s, contextAt(world)) ?? absent;
      const inset = (side: 0 | 1 | 2 | 3) => of(s => ktResolveLenDouble(s.inset[side], side % 2 ? BLOCK_W : BLOCK_H));
      argument("left", inset(3), "null");
      argument("top", inset(0), "null");
      argument("right", inset(1), "null");
      argument("bottom", inset(2), "null");
      // A percentage margin is of the width, on every side; `null` is `auto`.
      for (const [name, side] of [["marginLeft", 3], ["marginTop", 0], ["marginRight", 1], ["marginBottom", 2]] as const) {
        argument(name, of(s => ktResolveLenDouble(s.margin[side], BLOCK_W)), "0.0");
      }
      argument("width", (s, w) => meta.inline?.width ? "null" : dims(s, w).resolvedWExpr ?? "null", "null");
      argument("height", (s, w) => meta.inline?.height ? "null" : dims(s, w).resolvedHExpr ?? "null", "null");
      argument("minWidth", (s, w) => dims(s, w).effMinWExpr ?? "null", "null");
      argument("maxWidth", (s, w) => dims(s, w).effMaxWExpr ?? "null", "null");
      argument("minHeight", (s, w) => dims(s, w).effMinHExpr ?? "null", "null");
      argument("maxHeight", (s, w) => dims(s, w).effMaxHExpr ?? "null", "null");
      if (meta.inline?.width) args.push("ownWidth = true");
      if (meta.inline?.height) args.push("ownHeight = true");
      argument("aspectRatio", of(s => s.aspectRatio !== null ? ktDouble(s.aspectRatio) : null), "null");
      argument("alignSelf", of(s => s.alignSelf !== "auto" ? ktAlignEnum(s.alignSelf) : null, "LayoutAlignment.Auto"), "LayoutAlignment.Auto");
      argument("parentAlignItems", of((_, c) => c.alignItems !== "stretch" ? ktAlignEnum(c.alignItems) : null, "LayoutAlignment.Stretch"),
        "LayoutAlignment.Stretch");
      argument("parentJustify", of((_, c) => c.justifyContent !== "start" ? ktAlignEnum(c.justifyContent) : null, "LayoutAlignment.Start"),
        "LayoutAlignment.Start");
      argument("parentIsRow", of((_, c) => String(c.isRow)), "true");
      for (const [name, side] of [["Left", 3], ["Top", 0], ["Right", 1], ["Bottom", 2]] as const) {
        argument(`parentPad${name}`, of((_, c) => ktDouble(c.parentPad[side])), "0.0");
      }
      const borders = ([["borderLeft", 3], ["borderTop", 0], ["borderRight", 1], ["borderBottom", 2]] as const)
        .flatMap(([name, side]) => {
          const value = of((_, c) => ktDouble(c.parentBorder[side]));
          return variants.every((s, world) => value(s, world) === "0.0") ? [] : [`${name} = ${variants.expr(value)}`];
        });
      const zIndex = chainPart(variants, s => meta.ownsZIndex || s.zIndex === null ? "" : `.zIndex(${ktFloat(s.zIndex)})`);
      /** Whether the root fills the room between two insets, so that its content knows its size is given. */
      const stretched = (axis: Axis) => booleanExpression(variants.decide(s => {
        const [from, to, size] = axis === "v" ? [0, 2, s.height] : [3, 1, s.width];
        return String(s.inset[from] !== null && s.inset[to] !== null && size === null);
      }));
      const modifier = `.matchParentSize()${zIndex}.kilnAbsolutePlace(${borders.map(b => `${b}, `).join("")}` +
        `geometry = { ${BLOCK_W}, ${BLOCK_H} -> KilnAbsoluteBox(${args.join(", ")}) })`;
      return { modifier, stretched };
    }

    interface Prepared {
      rules: ElementRules;
      moving: boolean;
      focused?: string;
      within?: string;
      /** Hover of an element which an element below asks for, apart from the element's own. */
      hoverAbove?: string;
      /** An element below asks whether this one is pressed. */
      pressAbove?: boolean;
      interaction?: string;
      disabled?: string;
      fates: Fates;
    }

    /** Declares the Kotlin variables of every condition of the element. */
    function declareAxes(node: Tag, rules: ElementRules, indent: string): Prepared {
      const cls = collectClassScoped(node.attributes.class, css);
      rules.classAxes.forEach((entry, i) => {
        const test = cls.conditionals[i].test;
        entry.axis.kt = next("__kiln_c_");
        line(indent, `val ${entry.axis.kt} = kilnUiTruthy(${writer.expression(test)})`, test.span);
      });
      for (const axis of rules.axes) if (axis.kind === "media") axis.kt = mediaKt.get(axis.id)!;

      const probe = rules.variants(whereOf(styles, node));
      const moving = probe.any((_, world) => {
        const motion = rules.motionAt(world, keyframes);
        return motion.transitions.length > 0 || motion.animations.length > 0;
      });
      let fates = conditionFates(rules, keyframes, textBits.color, node.name !== "Input" && node.name !== "Svg");
      // A list and the pictures of a covering group paint in their own ways.
      if (node.name === "VirtualList" || cover.roles.has(node)) fates = { late: new Set(), dead: fates.dead };
      const live = (axis: VariantAxis | undefined) => axis && !fates.dead.has(axis.id) ? axis : undefined;
      const prepared: Prepared = { rules, moving, fates };
      const idAttr = node.attributes.id;
      const idExpr = idAttr?.kind === "value" ? writer.expression(idAttr.expression) : "null";
      const focusAxis = live(rules.axis("focus"));
      const visibleAxis = live(rules.axis("focus-visible"));
      if (focusAxis || visibleAxis) {
        prepared.focused = next("__kiln_foc_");
        line(indent, `var ${prepared.focused} by remember { mutableStateOf(false) }`);
        if (focusAxis) focusAxis.kt = prepared.focused;
        if (visibleAxis) {
          // A text field shows its focus however it got it, as `:focus-visible` of the browser does.
          if (node.name === "Input") visibleAxis.kt = prepared.focused;
          else if (fates.late.has(visibleAxis.id)) {
            const host = next("__kiln_fh_");
            line(indent, `val ${host} = kilnFocusHost()`);
            visibleAxis.kt = `kilnFocusVisible(${prepared.focused}, ${host}, ${idExpr})`;
          } else {
            visibleAxis.kt = next("__kiln_fv_");
            line(indent, `val ${visibleAxis.kt} = kilnIsFocusVisible(${prepared.focused}, ${idExpr})`);
          }
        }
      }
      const hoverAxis = live(rules.axis("hover"));
      const activeAxis = live(rules.axis("active"));
      if (hoverAxis || activeAxis) {
        prepared.interaction = next("__kiln_int_");
        line(indent, `val ${prepared.interaction} = remember { MutableInteractionSource() }`);
        if (hoverAxis) {
          hoverAxis.kt = next("__kiln_hov_");
          line(indent, `val ${hoverAxis.kt} by ${prepared.interaction}.collectIsHoveredAsState()`);
        }
        if (activeAxis) {
          activeAxis.kt = next("__kiln_act_");
          line(indent, `val ${activeAxis.kt} by ${prepared.interaction}.collectIsPressedAsState()`);
        }
      }
      const disabledAxis = rules.axis("disabled");
      if (disabledAxis) {
        const attr = readAttr(node, "disabled", "false", indent);
        prepared.disabled = next("__kiln_dis_");
        line(indent, `val ${prepared.disabled} = kilnUiTruthy(${attr})`);
        disabledAxis.kt = prepared.disabled;
      }
      const leavingAxis = rules.axis("leaving");
      if (leavingAxis) {
        leavingAxis.kt = next("__kiln_lv_");
        line(indent, `val ${leavingAxis.kt} = LocalKilnLeaving.current`);
      }
      const withinAxis = live(rules.axis("focus-within"));
      if (withinAxis) withinAxis.kt = declareWithin(prepared, indent);
      declareAbove(node, rules, prepared, indent, idExpr);
      return prepared;
    }

    function declareFlag(prefix: string, indent: string): string {
      const name = next(prefix);
      line(indent, `var ${name} by remember { mutableStateOf(false) }`);
      return name;
    }

    const declareWithin = (prepared: Prepared, indent: string) => prepared.within ??= declareFlag("__kiln_in_", indent);

    /**
     * Declares what the elements below ask of this one. They read it in their own scopes: the element
     * composes nothing when its state changes, unless a rule of its own needs that state.
     */
    function declareAbove(node: Tag, rules: ElementRules, prepared: Prepared, indent: string, idExpr: string) {
      const asked = askedOf.get(node);
      if (!asked) return;
      const cls = collectClassScoped(node.attributes.class, css);
      const states = new Map<string, string>();
      const state = (name: string): string => {
        let found = states.get(name);
        if (found !== undefined) return found;
        const own = rules.axis(name)?.kt || undefined;
        const interaction = () => {
          if (!prepared.interaction) {
            prepared.interaction = next("__kiln_int_");
            line(indent, `val ${prepared.interaction} = remember { MutableInteractionSource() }`);
          }
          return prepared.interaction;
        };
        if (name === "focus-within") found = declareWithin(prepared, indent);
        else if (name === "focus") found = prepared.focused ??= declareFlag("__kiln_foc_", indent);
        else if (name === "focus-visible") {
          if (own !== undefined) found = own;
          else {
            const focused = state("focus");
            // A text field shows its focus however it got it, as `:focus-visible` of the browser does.
            if (node.name === "Input") found = focused;
            else {
              found = next("__kiln_fv_");
              line(indent, `val ${found} by kilnFocusVisibleState({ ${focused} }, ${idExpr})`);
            }
          }
        } else if (name === "hover") {
          prepared.hoverAbove = next("__kiln_int_");
          found = next("__kiln_hov_");
          line(indent, `val ${prepared.hoverAbove} = remember { MutableInteractionSource() }`);
          line(indent, `val ${found} by ${prepared.hoverAbove}.collectIsHoveredAsState()`);
        } else if (name === "active") {
          prepared.pressAbove = true;
          if (own !== undefined) found = own;
          else {
            const source = interaction();
            found = next("__kiln_act_");
            line(indent, `val ${found} by ${source}.collectIsPressedAsState()`);
          }
        } else {
          if (!prepared.disabled) {
            prepared.disabled = next("__kiln_dis_");
            line(indent, `val ${prepared.disabled} = kilnUiTruthy(${readAttr(node, "disabled", "false", indent)})`);
          }
          found = prepared.disabled;
        }
        states.set(name, found);
        return found;
      };
      let leaving = "";
      if (leavingProject) {
        leaving = next("__kiln_lv_");
        line(indent, `val ${leaving} = LocalKilnLeaving.current`);
      }
      const given = new Map<string, string>();
      for (const [key, { scoped, state: name }] of asked) {
        // `.a` under a condition counts only while the element has the class.
        const classes = cls.baseScoped.includes(scoped) ? []
          : rules.classAxes.filter(entry => entry.scoped === scoped).map(entry => entry.axis.kt);
        const parts = [state(name), ...(classes.length ? [classes.length > 1 ? `(${classes.join(" || ")})` : classes[0]] : []),
          ...(leaving ? [`!${leaving}`] : [])];
        given.set(key, parts.length > 1 ? `(${parts.join(" && ")})` : parts[0]);
      }
      ancestorStates.set(node, given);
    }

    interface PrimitiveOpts {
      isComponentRoot?: boolean;
      /** Component root only: the component applies `z-index` itself. */
      ownsZIndex?: boolean;
      /** Component root only: its caller supplies parent modifiers by variant. */
      needsParent?: boolean;
      callerMotion?: CallerChannel[];
      prepared?: Prepared;
      absStretchW?: string;
      absStretchH?: string;
      absRatioWExpr?: string;
      absRatioHExpr?: string;
      frame?: Frame;
    }

    /**
     * KILN-94: the children of a container are declared apart from what the container itself reads, so
     * that a change of that runs neither them nor anything beside the container.
     */
    interface Frame {
      /** The line of the call, which only the container can name. */
      at: number;
      /** The name of the content inside the frame. */
      content: string;
      /** Set by the container which took the content: writes it once the frame is closed. */
      children?: (indent: string) => void;
      /** Set when it is clear before the content is printed that there can be no frame. */
      refused?: boolean;
    }

    /** Elements which have no container of their own for children. */
    const childless = new Set(["Text", "Image", "Input", "Svg", "VirtualList"]);

    function emitPrimitiveNode(node: Tag, indent: string, parentCtx: Ctx, opts: PrimitiveOpts = {}) {
      const rules = opts.prepared?.rules ?? rulesOf(styles, node);
      const where = whereOf(styles, node);
      const all = rules.variants(where).extend(parentCtx.dyn?.axes ?? [], undefined, where);

      // An element which is never shown only keeps its logical registrations (e.g. FocusGroup zones).
      if (all.every(s => s.isHidden)) {
        if (node.name === "FocusGroup") emitFocusGroupRegistration(node, indent);
        return;
      }

      // `data-theme`: the element and everything below it read their colours from it. The name is read
      // by whoever reads a colour, so a change of the theme composes nothing.
      const theme = node.attributes["data-theme"];
      const themeScope = theme?.kind === "value" && themedProject;
      if (themeScope) {
        const value = needsComposableEvaluation(theme.expression)
          ? evalExpr(theme.expression, indent) : writer.expression(theme.expression);
        line(indent, `KilnThemed(${THEME_SET}, { ${value} }) {`, node.span);
        indent += "    ";
      }

      // Conditional classes read signals: keep their recomposition scope local.
      // A shadow and a field take a themed colour as a value: they compose again, so alone.
      const moves = () => rules.variants(where).any((s, world) => {
        for (const p of MOTION_PROPS) void s.raw[p];
        const { transitions, animations } = rules.motionAt(world, keyframes);
        return transitions.length > 0 || animations.length > 0;
      });
      const composes = themedProject && moves() || themedProject && all.any(s => s.shadows.some(shadow => readsTheme(shadow.color)) ||
        node.name === "Input" && [s.text.colorKt, s.text.caretKt, s.text.declared & textBits.color ? null : "inherited",
          s.placeholderColor && s.placeholderColor !== "currentColor" ? s.placeholderColor.kt : null]
          .some(kt => kt === "inherited" || Boolean(kt && readsTheme(kt))));
      // KILN-94: what the element reads stays with the element, when that spares anything. The core says
      // what is due, and an item of a list without a list of its own gets at most a frame at its root.
      const boundary = boundaries.get(node);
      // A measuring container composes its content apart, and whole whenever it measures anew: a scope
      // around an element there is composed on every such pass and spares little.
      const worth = opts.prepared ? undefined : boundary;
      const apart = Boolean(worth?.own) && !parentCtx.measured;
      const scoped = (rules.classAxes.length > 0 || composes || rules.axes.some(axis => axis.kind === "ancestor")) &&
        !opts.isComponentRoot && !opts.prepared || Boolean(apart &&
        // A list reads what it is given in a scope of its own already.
        (node.name !== "VirtualList" || node.attributes.title));
      const start = writer.position();
      const outer = indent;
      let framed = Boolean(worth?.within) && !unframed.has(node) && !framing.disabled &&
        !childless.has(node.name) && !textButton(node) && !isDialog(node);
      const restore = framed ? markPrinted() : undefined;
      const write = (): void => {
      let indent = outer;
      if (framed) framing.attempts++;
      const frame: Frame | undefined = framed ? { at: start, content: next("__kiln_content_") } : undefined;
      const wrapDynamicScope = !frame && scoped;
      if (frame) {
        line(indent, `__KILN_FRAME__({ ${frame.content} ->`, node.span);
        indent += "    ";
      } else if (wrapDynamicScope) {
        line(indent, "KilnScope {");
        indent += "    ";
      }
      const prepared = opts.prepared ?? declareAxes(node, rules, indent);

      // A dialog is `position: absolute; inset: 0`: with no positioned ancestor its block is the screen,
      // and nothing of the parent's layout places it.
      const onScreen = isDialog(node) && onScreenBlock;
      let own: PrimitiveOpts = frame ? { ...opts, frame } : opts;
      let around = parentCtx;
      if (onScreen) {
        const width = next("__kiln_scrW_");
        const height = next("__kiln_scrH_");
        line(indent, `KilnScreenLayer { ${width}, ${height} ->`, node.span);
        indent += "    ";
        const screen: ParentLayoutContext = { ...defaultRootContext(), kind: "box", basisWExpr: width, basisHExpr: height };
        around = { ...screen, dyn: parentCtx.dyn && { axes: parentCtx.dyn.axes, at: () => screen } };
        own = { ...own, isComponentRoot: false };
      }

      let slot: StyleVariants | null = null;
      let placed = around;
      if (placed.kind === "box" && !own.isComponentRoot && !placed.injected) {
        const absolute = all.restrict(s => s.position === "absolute" && !s.isHidden);
        if (absolute.any((s, world) =>
          s.position === "absolute" && !s.isHidden &&
          !trySimpleAbsoluteModifier(s, ctxAt(around, world), borderVaries(all, around)))) {
          slot = absolute;
        }
      }
      if (slot) {
        const slotCtx: Ctx = {
          ...defaultRootContext(),
          basisWExpr: around.basisWExpr,
          basisHExpr: around.basisHExpr,
          staticW: around.staticW,
          staticH: around.staticH,
          dyn: around.dyn && {
            axes: around.dyn.axes,
            at: world => {
              const ctx = ctxAt(around, world);
              return { ...defaultRootContext(), basisWExpr: ctx.basisWExpr, basisHExpr: ctx.basisHExpr,
                staticW: ctx.staticW, staticH: ctx.staticH };
            },
          },
        };
        const ratio = rules.variants(where).any(s => s.aspectRatio !== null);
        // What the wrapper gives the element is named inside it, where a content cannot be declared.
        if (frame) frame.refused = true;
        emitAbsoluteWrapper(node, slot, indent, around, (swExpr, shExpr, rwExpr, rhExpr) => {
          emitElement(node, prepared, indent + "    ", slotCtx, {
            ...own,
            absStretchW: swExpr,
            absStretchH: shExpr,
            absRatioWExpr: ratio ? rwExpr : undefined,
            absRatioHExpr: ratio ? rhExpr : undefined,
          });
        });
      } else {
        emitElement(node, prepared, indent, around, own);
      }

      if (onScreen) {
        indent = indent.slice(0, -4);
        line(indent, "}");
      }
      if (wrapDynamicScope) {
        indent = indent.slice(0, -4);
        line(indent, "}");
      }
      if (!restore || !framed) return;
      // Without a frame after all: everything is taken back, and the element is written anew.
      const head = writer.position();
      if (frame?.children && !frame.refused) {
        // The content is declared outside the frame, so it can name nothing the frame declares.
        const declared = writer.text(start).flatMap(text => [...text.matchAll(/\bva[lr] (\w+)/g)].map(found => found[1]));
        indent = indent.slice(0, -4);
        line(indent, "}) {");
        frame.children(indent + "    ");
        line(indent, "}");
        if (!declared.some(name => writer.mentions(name, head + 1))) return;
      }
      restore();
      unframed.add(node);
      framed = false;
      write();
      };
      write();
      if (themeScope) line(outer.slice(0, -4), "}");
    }

    interface Layout {
      ctx: ParentLayoutContext;
      dims: ReturnType<typeof computeBoxDimensions>;
      scope: ReturnType<typeof buildParentScopeMod>;
      stretchW: boolean | string;
      stretchH: boolean | string;
    }

    /** A wrapping flex container floors percentage sizes to whole pixels, as Chromium does. */
    function declareDensity(variants: StyleVariants, parentCtx: Ctx, indent: string): string | undefined {
      const needed = variants.any((s, world) => {
        const ctx = ctxAt(parentCtx, world);
        return ctx.kind === "flex" && ctx.wraps &&
          (s.basis?.percent != null || (ctx.isRow ? s.width?.percent != null : s.height?.percent != null));
      });
      if (!needed) return undefined;
      const name = next("__kiln_den_");
      line(indent, `val ${name} = LocalDensity.current.density`);
      return name;
    }

    /**
     * Whether the containing block of a `position: absolute` element here is the screen: no positioned
     * element above it in this component, other than dialogs which fill the screen themselves.
     */
    let onScreenBlock = true;

    function emitElement(node: Tag, prepared: Prepared, indent: string, parentCtx: Ctx, opts: PrimitiveOpts) {
      const elVariants = prepared.rules.variants(whereOf(styles, node));
      const before = onScreenBlock;
      if (elVariants.any(s => s.position === "relative" || s.position === "absolute")) {
        onScreenBlock = isDialog(node) && elVariants.every(s => s.inset.every(edge => edge !== null && !edge.dp && !edge.percent) &&
          s.width === null && s.height === null);
      }
      if (keyProject && isDialog(node)) {
        line(indent, "KilnKeyDialog {");
        emitBoxed(node, prepared, indent + "    ", parentCtx, opts);
        line(indent, "}");
      } else emitBoxed(node, prepared, indent, parentCtx, opts);
      onScreenBlock = before;
    }

    const isDialog = (node: Tag) => node.name === "Overlay" && Boolean(node.attributes.modal);

    function emitBoxed(node: Tag, prepared: Prepared, indent: string, parentCtx: Ctx, opts: PrimitiveOpts) {
      const { rules } = prepared;
      const where = whereOf(styles, node);
      const isComponentRoot = Boolean(opts.isComponentRoot);
      const injected = isComponentRoot ? undefined : parentCtx.injected;
      const isVirtualList = node.name === "VirtualList";
      let variants = rules.variants(where).extend(parentCtx.dyn?.axes ?? [], undefined, where);

      // A raised element changes its place in the paint order with its state: that is read at placement.
      const late = prepared.fates.late;
      let zIndex: string | null = null;
      const depth = (s: ResolvedElementStyle) => s.zIndex === null ? "0f" : ktFloat(s.zIndex);
      if (readsLate(variants, late, depth)) {
        zIndex = variants.expr(depth);
        variants = variants.override(style => new Proxy(style, {
          get: (target, key, receiver) => key === "zIndex" ? null : Reflect.get(target, key, receiver),
        }));
      }

      // `display: none` in some variants: the element takes no space, no gap and no focus there.
      const shown = booleanExpression(variants.decide(s => String(!s.isHidden)));
      if (shown !== "true") {
        line(indent, `if (${shown}) {`);
        indent += "    ";
        variants = variants.restrict(s => !s.isHidden);
      }


      // The targets, for what is placed by them: an absolute element in motion.
      const still = variants;
      if (prepared.moving) {
        variants = applyMotion({
          variants,
          motionAt: world => rules.motionAt(world, keyframes),
          startingAt: rules.hasStarting ? world => rules.at(world, true).style : undefined,
          keyframes,
          tag: node.name,
          name: next,
          line: code => line(indent, code),
        });
      }

      const root = parentCtx.kind === "root" && !isComponentRoot;
      const densityExpr = declareDensity(variants, parentCtx, indent);

      const inlineAttr = node.attributes.style;
      const inlineStyle = inlineAttr?.kind === "style" && (inlineAttr.style.width || inlineAttr.style.height)
        ? {
            ...(inlineAttr.style.width ? { width: { unit: inlineAttr.style.width.unit, kt: writer.expression(inlineAttr.style.width.expression) } } : {}),
            ...(inlineAttr.style.height ? { height: { unit: inlineAttr.style.height.unit, kt: writer.expression(inlineAttr.style.height.expression) } } : {}),
          }
        : undefined;

      const layouts = new Map<World, Layout>();
      const layoutOf = (s: ResolvedElementStyle, world: World): Layout => {
        let found = layouts.get(world);
        if (found) return found;
        const ctx = ctxAt(parentCtx, world);
        const dims = computeBoxDimensions(s, ctx, root);
        const simple = s.position === "absolute" && ctx.kind === "box" && !isComponentRoot && !injected
          ? trySimpleAbsoluteModifier(prepared.moving ? still.inWorld(world) : s, ctx, borderVaries(variants, parentCtx)) : null;
        const moving = prepared.moving && s.position === "absolute" && !isComponentRoot && !injected;
        const rest = moving ? still.inWorld(world) : s;
        const scope = isComponentRoot || injected || s.position === "absolute"
          ? {
              outerMod: (simple?.mod ?? "") +
                (isComponentRoot ? "" : absoluteShift(rest, moving ? computeBoxDimensions(rest, ctx, root).margins : dims.margins)) +
                (moving ? absoluteMotion(s, rest, ctx, !simple) : ""),
              mainHandledByParent: false,
              crossStretchViaModifier: false,
              overlaps: { h: false, v: false },
              mainAutoBefore: false,
              mainAutoAfter: false,
            }
          : buildParentScopeMod(s, ctx, {
              isText: node.name === "Text",
              isEmptyLeaf: node.children.length === 0 && node.name !== "Text" && node.name !== "Image" && node.name !== "Input",
              baseModExpr: "",
              basisWExpr: ctx.basisWExpr,
              basisHExpr: ctx.basisHExpr,
              resolvedWExpr: dims.resolvedWExpr,
              resolvedHExpr: dims.resolvedHExpr,
              resolvedBasisExpr: dims.resolvedBasisExpr,
              effMaxWExpr: dims.effMaxWExpr,
              effMaxHExpr: dims.effMaxHExpr,
              effMinWExpr: dims.effMinWExpr,
              effMinHExpr: dims.effMinHExpr,
              mLeftExpr: dims.mLeftExpr,
              mTopExpr: dims.mTopExpr,
              mRightExpr: dims.mRightExpr,
              mBottomExpr: dims.mBottomExpr,
              margins: dims.margins,
              densityExpr,
              clips: s.overflowHidden || node.name === "Scroll" || node.name === "VirtualList",
              rawBasisExpr: dims.rawBasisExpr,
              zeroBasis: dims.zeroBasis,
              rawWExpr: dims.rawWExpr,
              rawHExpr: dims.rawHExpr,
              running: dims.running,
              signedMargins: dims.signedMargins,
              inlineStyle,
              edgeHExpr: dims.edgeHExpr,
              edgeVExpr: dims.edgeVExpr,
            });
        found = {
          ctx,
          dims,
          scope,
          stretchW: opts.absStretchW ?? simple?.stretchW ?? false,
          stretchH: opts.absStretchH ?? simple?.stretchH ?? false,
        };
        layouts.set(world, found);
        return found;
      };
      type Group = (s: ResolvedElementStyle, layout: Layout) => string;
      const part = (group: Group) => chainPart(
        variants,
        group.length < 2
          ? (s, _world) => group(s, undefined as unknown as Layout)
          : (s, world) => group(s, layoutOf(s, world)),
      );

      const titled = textButton(node);
      const plan = isVirtualList || titled || ["Text", "Image", "Input"].includes(node.name)
        ? null : planContainer(node, variants, root, layoutOf,
          isComponentRoot && baselineComponents(modules, css).has(`${module.file}::${emitting.name}`));
      const closed = { outer: "", inner: "", open: { v: false, h: false } };
      const wrapsOf = (s: ResolvedElementStyle, world: World) =>
        plan ? contentWraps(node, s, layoutOf(s, world), plan, opts, forced) : closed;
      /** Set below, before any modifier of a root with `__kilnParent` is built. */
      let variantIndex = "";
      const forced = (axis: Axis) => `${forcedParam(axis)}${opts.needsParent ? `(${variantIndex})` : ""}`;

      // FocusGroup registration & ModalOverlay effect
      if (node.name === "FocusGroup") emitFocusGroupRegistration(node, indent);
      if (node.name === "Overlay" && node.attributes.modal) {
        const idExpr = readAttr(node, "id", "null", indent);
        const modalExpr = readAttr(node, "modal", "false", indent);
        line(indent, `KilnModalOverlayEffect(id = ${idExpr}, modal = kilnUiTruthy(${modalExpr}))`);
      }
      emitMainAutoSpacerWhen(indent, parentCtx, variants, (s, w) => layoutOf(s, w).scope.mainAutoBefore);

      let base = isComponentRoot ? "modifier" : injected ?? "Modifier";
      if (opts.needsParent) {
        // Only what a caller can tell apart: a bit of paint would compose the root for nobody.
        const read = callerAxes(rules, textBits.color);
        const bits = rules.axes.filter(axis => axis.kind !== "media")
          .flatMap((axis, i) => read(axis) ? [`(if (${axis.kt}) ${1 << i} else 0)`] : []);
        const index = next("__kiln_pv_");
        line(indent, `val ${index} = ${bits.join(" or ") || "0"}`);
        variantIndex = index;
        const sizes = [inlineStyle?.width, inlineStyle?.height].flatMap(size => size ? [`, { (${size.kt}).toDouble() }`] : []);
        for (const { channel, state } of opts.callerMotion ?? []) {
          sizes.push(`, ${variants.expr(s => {
            const kt = channel.get(s)!;
            if (!state) return `(${kt}).toDouble()`;
            const held = /^(__kiln_an_\d+)\.value\.toDouble\(\)$/.exec(kt)?.[1];
            if (!held) throw new Error(`Kiln internal error: ${channel.property} of a root is not one state: ${kt}`);
            return held;
          })}`);
        }
        base += `.then(__kilnParent?.invoke(${index}${sizes.join("")}) ?: Modifier)`;
      }
      const scopePart = part((_, l) => l.scope.outerMod);
      // Build border-box size + paint + interaction modifier chain
      let boxMod = base + scopePart;
      if (opts.ownsZIndex) boxMod += part(s => s.zIndex !== null ? `.zIndex(${ktFloat(s.zIndex)})` : "");
      if (zIndex !== null) boxMod += `.kilnZIndex @androidx.compose.runtime.DontMemoize { ${zIndex} }`;
      boxMod += chainPart(variants, (s, world) => wrapsOf(s, world).outer);
      // A focused element which grows has to be brought into view again.
      if ((node.name === "Button" || node.name === "Input") &&
          new Set(variants.collect(s => JSON.stringify([s.width, s.height, s.basis]))).size > 1) {
        boxMod += ".kilnRevealResized()";
      }
      // Nobody places a screen: its root carries its own margin, outside the size and the paint.
      if (isComponentRoot && parentCtx.kind === "root" && asScreen) {
        boxMod += part((s, l) => s.position === "absolute" ? "" : screenMargin(s, l.dims));
      }
      // Before the size, so that the area is the whole border box and not the margin.
      boxMod += part(s => snapAlignOf(s) === "none" ? "" : `.kilnSnapArea(KilnSnapAlign.${capitalized(snapAlignOf(s))})`);
      const role = isComponentRoot && parentCtx.kind === "root" ? "root" : "element";
      // The screen wrapper fills the width for a root without one; a variant with its own width opts out.
      // A called component is sized by its caller: wrapping there would undo a width the caller gives.
      if (isComponentRoot && parentCtx.kind === "root" && asScreen && blockPrimitives.has(node.name) &&
          variants.any(fillsContainingBlock)) {
        boxMod += part(s => fillsContainingBlock(s) && s.maxWidth === null || !fillsContainingBlock(s) && s.width === null
          ? "" : ".wrapContentWidth(AbsoluteAlignment.Left)");
      }
      if (inlineStyle) {
        if (!inlineStyle.width) boxMod += part((s, l) => widthGroup(node.name, s, l, { root, densityExpr, opts, role }));
        if (!inlineStyle.height) boxMod += part((s, l) => heightGroup(s, l, { root, densityExpr, opts, role }));
        boxMod += part((s, l) => dynamicSizeGroup(node.name, inlineStyle, s, l, { root, densityExpr, opts, role }));
      } else {
        boxMod += part((s, l) => widthGroup(node.name, s, l, { root, densityExpr, opts, role }));
        boxMod += part((s, l) => heightGroup(s, l, { root, densityExpr, opts, role }));
      }
      boxMod += part(minMaxGroup);
      // A block with a `max-width` still takes the whole width up to it.
      if (isComponentRoot && parentCtx.kind === "root" && blockPrimitives.has(node.name)) {
        boxMod += part(s => fillsContainingBlock(s) && s.maxWidth !== null ? ".fillMaxWidth()" : "");
      }
      boxMod += part((s, l) => s.aspectRatio !== null && l.dims.resolvedWExpr === null && l.dims.resolvedHExpr === null &&
        !opts.absRatioWExpr && !opts.absRatioHExpr ? `.aspectRatio(${ktFloat(s.aspectRatio)})` : "");

      // Paint chain in exact CSS paint order, one group at a time (each group reads only its own style fields).
      const paintOpts = { isImage: node.name === "Image", includeClip: !isVirtualList };
      const coverRole = cover.roles.get(node);
      if (coverRole?.kind === "scrim") boxMod += `.kilnBakedScrim(${coverNames.get(coverRole.group)})`;
      const refs = new Map<string, string>();
      const lateWriter: LateWriter = {
        variants,
        part,
        ref: themed => {
          let name = refs.get(themed);
          if (!name) {
            refs.set(themed, name = next("__kiln_ink_"));
            line(indent, `val ${name} = ${themed}`);
          }
          return name;
        },
      };
      for (let group = 0; group < 6; group++) {
        // A plain fill under a picture which covers it is not drawn.
        boxMod += group === 2 && coverRole?.kind === "wrapper"
          ? part(s => !s.backgrounds.length && !s.dyn?.["background-color"] && s.backgroundColor?.alpha
            ? `.kilnCoveredFill(${coverNames.get(coverRole.group)}, ${s.backgroundColor.kt})` : ktPaintGroup(s, group, paintOpts))
          : latePaint(lateWriter, late, group, paintOpts);
      }

      // Interaction and semantics keep state: they never depend on the variant.
      // Before the focus targets of the element itself, which it observes with those below.
      if (prepared.within) boxMod += `.kilnFocusWithin { ${prepared.within} = it }`;
      if (prepared.hoverAbove) boxMod += `.hoverable(${prepared.hoverAbove})`;
      if (node.name !== "Button" && node.name !== "Input" && prepared.interaction) {
        if (rules.axis("hover")) boxMod += `.hoverable(${prepared.interaction})`;
        if (rules.axis("active") || prepared.pressAbove) boxMod += `.kilnPressSource(${prepared.interaction})`;
      }

      if (coverRole?.kind === "solid") {
        line(indent, `KilnPaintSolid(${coverNames.get(coverRole.group)}, layer = ${coverRole.layer})`);
      }

      // Attributes: id (testTag), title (evaluated ONCE with exact source span!), heading, FocusGroup, Overlay, Button
      const idAttr = node.attributes.id;
      const idExpr = !isVirtualList && idAttr?.kind === "value" ? evalExpr(idAttr.expression, indent) : null;
      const titleAttr = node.attributes.title;
      const titleExprVal = titleAttr?.kind === "value" ? evalExpr(titleAttr.expression, indent) : null;
      if (node.name === "Button") {
        const disabledExpr = prepared.disabled ?? readAttr(node, "disabled", "false", indent);
        const refExpr = readAttr(node, "ref", "null", indent);
        const onFocusExpr = readHandler(node, "onFocus", indent);
        const onBlurExpr = readHandler(node, "onBlur", indent);
        const onContextMenuExpr = readHandler(node, "onContextMenu", indent);
        let onClickExpr = "null";
        const clickAttr = node.attributes.onClick;
        if (clickAttr?.kind === "value") {
          const expr = clickAttr.expression;
          if (expr.kind === "conditional" && expr.type.kind === "function" && expr.type.async) {
            const cb = next("__kiln_async_");
            line(indent, `val ${cb} = kilnUiAsyncHandler({ signal -> ${writer.asyncBranches(expr)} })`, expr.span);
            onClickExpr = cb;
          } else if (expr.type.kind === "function" && expr.type.async) {
            const cb = next("__kiln_async_");
            const fnExpr = writer.expression(expr);
            const takesSignal = expr.type.params.length > 0;
            const body = expr.kind !== "arrowFn" ? (takesSignal ? `{ signal -> ${fnExpr}(signal) }` : `{ _ -> ${fnExpr}() }`)
              : takesSignal ? fnExpr : `{ _ -> val invoke: suspend () -> Unit = ${fnExpr}; invoke() }`;
            line(indent, `val ${cb} = kilnUiAsyncHandler(${body})`, expr.span);
            onClickExpr = cb;
          } else {
            onClickExpr = writer.handler(expr, [], true);
          }
        }
        const btnArgs: string[] = [];
        if (idExpr) btnArgs.push(`id = ${idExpr}`);
        if (disabledExpr !== "false") {
          btnArgs.push(`disabled = ${prepared.disabled ?? `kilnUiTruthy(${disabledExpr})`}`);
        }
        if (titleExprVal) btnArgs.push(`title = ${titleExprVal}`);
        if (refExpr !== "null") btnArgs.push(`ref = ${refExpr}`);
        if (prepared.interaction) btnArgs.push(`interactionSource = ${prepared.interaction}`);
        if (prepared.focused) btnArgs.push(`onFocusChange = { ${prepared.focused} = it }`);
        if (onFocusExpr !== "null") btnArgs.push(`onFocus = ${onFocusExpr}`);
        if (onBlurExpr !== "null") btnArgs.push(`onBlur = ${onBlurExpr}`);
        if (onClickExpr !== "null") btnArgs.push(`onClick = ${onClickExpr}`);
        if (onContextMenuExpr !== "null") btnArgs.push(`onContextMenu = ${onContextMenuExpr}`);
        for (const name of ["onKeyDown", "onKeyUp"]) {
          const handler = readHandler(node, name, indent);
          if (handler !== "null") btnArgs.push(`${name} = ${handler}`);
        }
        boxMod += `.kilnButton(${btnArgs.join(", ")})`;
      } else if (!isVirtualList) {
        const refExpr = node.name === "Input" ? "null" : readAttr(node, "ref", "null", indent);
        if (refExpr !== "null") boxMod += `.kilnRef(${refExpr})`;
        if (idExpr && node.name !== "Input") {
          const nullableId = idAttr?.kind === "value" && isNullableAttrType(idAttr.expression.type);
          boxMod += nullableId ? `.let { if (${idExpr} != null) it.testTag(${idExpr}) else it }` : `.testTag(${idExpr})`;
        }
        if (titleExprVal) {
          const nullableTitle = titleAttr?.kind === "value" && isNullableAttrType(titleAttr.expression.type);
          boxMod += nullableTitle
            ? `.let { if (${titleExprVal} != null) it.semantics { this.contentDescription = ${titleExprVal} } else it }`
            : `.semantics { this.contentDescription = ${titleExprVal} }`;
        }
        if (node.name === "Text" && node.attributes.heading) {
          boxMod += ".semantics { this.heading() }";
        }
        if (node.name === "FocusGroup") {
          boxMod += ".kilnFocusGroup()";
        }
        if (node.name === "Overlay" && node.attributes.modal) {
          boxMod += ".kilnFocusGroup().clickable(remember { MutableInteractionSource() }, null) {}";
        }
      }

      if (isVirtualList) {
        const refExpr = readAttr(node, "ref", "null", indent);
        if (refExpr !== "null") boxMod += `.kilnRef(${refExpr})`;
        if (titleExprVal) {
          const nullableTitle = titleAttr?.kind === "value" && isNullableAttrType(titleAttr.expression.type);
          boxMod += nullableTitle
            ? `.let { if (${titleExprVal} != null) it.semantics { this.contentDescription = ${titleExprVal} } else it }`
            : `.semantics { this.contentDescription = ${titleExprVal} }`;
        }
      }

      // CSS scrolls the padding box: the border stays outside the viewport, which clips at its inner
      // edge on both axes, and the padding is a part of what is scrolled. Compose alone would let the
      // other axis show 30 dp past the box.
      const scrolls = node.name === "Scroll" || isVirtualList;
      let scrollport = "";
      if (scrolls) {
        scrollport = part(s => {
          const sides = [3, 0, 1, 2].map(i =>
            s.borderWidths[i] !== 0 || s.dyn?.[`border-${sideNames[i]}-width`] ? borderKt(s, i) : "0.0");
          return sides.every(side => side === "0.0") ? ""
            : `.absolutePadding(left = (${sides[0]}).dp, top = (${sides[1]}).dp, right = (${sides[2]}).dp, bottom = (${sides[3]}).dp)`;
        }) + part(s => isAllZeroEdges(s.radii) ? ".clipToBounds()" : `.clip(${ktShadowShape(innerRadii(s))})`);
        // A list puts them after its test tag.
        if (!isVirtualList) boxMod += scrollport;
      }

      // Hoist pure static modifiers!
      const hasDynamicVisual = rules.axes.length > 0 || prepared.moving;
      const isPureStaticMod = !hasDynamicVisual &&
        !isComponentRoot &&
        !injected &&
        !boxMod.includes("kilnButton") &&
        !boxMod.includes(".kilnRef(") &&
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
      // A given size of a dialog is not limited by its containing block: it overflows, as in the browser.
      if (node.name === "Overlay" && node.attributes.modal) {
        boxMod = boxMod.replace(".width(", ".wrapContentWidth(Alignment.Start, unbounded = true).width(")
          .replace(".height(", ".wrapContentHeight(Alignment.Top, unbounded = true).height(");
      }
      // An intrinsic query can reach a subcomposed element through a scrolling subtree. Preserve
      // its unknown answer through min/max so the parent measures it with those bounds.
      boxMod = boxMod.replace(/\.(width|height)In\(/g, (match, axis) => {
        if (isVirtualList || plan?.needsBwc || plan &&
          subtreeNeedsBound(node, axis === "width" ? "h" : "v", module, emitting, modules, css)) {
          return `.kilnList${axis === "width" ? "Width" : "Height"}In(`;
        }
        return match;
      });
      if (isPureStaticMod) {
        boxMod = hoist("mod", boxMod);
      }

      // Padding (with border) applies to content, so it goes after interaction and semantics.
      const padGroup: Group = (s, l) => {
        const { dims } = l;
        const side = (expr: string, index: number) =>
          scrolls || expr === "0.0" && s.borderWidths[index] === 0 && !s.dyn?.[`border-${sideNames[index]}-width`]
            ? expr : `(${expr} + ${borderKt(s, index)})`;
        const padL = side(dims.pLeftExpr, 3);
        const padT = side(dims.pTopExpr, 0);
        const padR = side(dims.pRightExpr, 1);
        const padB = side(dims.pBottomExpr, 2);
        return padL !== "0.0" || padT !== "0.0" || padR !== "0.0" || padB !== "0.0"
          ? `.absolutePadding(left = (${padL}).dp, top = (${padT}).dp, right = (${padR}).dp, bottom = (${padB}).dp)`
          : "";
      };
      const padSuffix = isVirtualList ? "" : part(padGroup);
      // A field measures itself inside its padding; a spatial group needs the border box.
      const focusBox = node.name === "Input" && idExpr && padSuffix ? `.kilnFocusBox(${idExpr})` : "";
      const paddedMod = `${boxMod}${focusBox}${padSuffix}`;

      // Inherited properties reach the texts inside through a composition local, also across
      // components, slots and lists; a new value recomposes only those which read it.
      let bodyIndent = indent;
      /** Whether a late axis changes the `color` of this element. */
      const lateInk = readsLate(variants, late, s => JSON.stringify([s.text.colorKt, s.text.declared & textBits.color]));
      /** The colour as a producer: what the element declares, else what it inherits. */
      let parentStyle: string | undefined;
      const inkProducer = (memo: string) => {
        const own = (s: ResolvedElementStyle) => s.text.declared & textBits.color && s.text.colorKt ? s.text.colorKt : null;
        let inherited = "";
        if (!variants.every(s => own(s) !== null)) {
          if (!parentStyle) {
            parentStyle = next("__kiln_ts_");
            line(indent, `val ${parentStyle} = LocalKilnTextStyle.current`);
          }
          inherited = `${parentStyle}.paint`;
        }
        const color = variants.expr(s => {
          const kt = own(s);
          if (kt === null) return inherited;
          const themed = themeRef(kt);
          return themed ? `${lateWriter.ref(themed)}()` : kt;
        });
        return `ColorProducer ${memo}{ ${color} }`;
      };
      let inheritedArgs = node.name === "Text" || node.name === "Input" ? [] : inheritArgs(variants, node.name);
      if (lateInk && inheritedArgs.some(arg => /^(color|themed) = /.test(arg))) {
        // Remembered: the texts below take the producer itself, which must not change with this composition.
        inheritedArgs = [...inheritedArgs.filter(arg => !/^(color|themed) = /.test(arg)), `themed = ${inkProducer("")}`];
      }
      // KILN-93: texts below ask a running colour where they draw it, when they take producers at all.
      if (inkProject) inheritedArgs = inheritedArgs.map(arg => {
        const state = /^color = (__kiln_an_\d+)\.value$/.exec(arg)?.[1];
        return state ? `themed = KilnRunningInk(${state})` : arg;
      });
      // An animated value is read in a scope of its own: a frame of a transition composes the
      // provider and the texts which take the value, not this component.
      const inheritedScope = inheritedArgs.some(arg => /\.value\b/.test(arg));
      if (inheritedScope) {
        line(bodyIndent, "KilnScope {");
        bodyIndent += "    ";
      }
      if (inheritedArgs.length) {
        line(bodyIndent, `CompositionLocalProvider(LocalKilnTextStyle provides kilnInherit(${inheritedArgs.join(", ")})) {`);
        bodyIndent += "    ";
      }

      // Wrapper for RTL direction
      const directional = variants.any(s => s.layoutDirection !== null);
      if (directional) {
        const direction = variants.expr(s => s.layoutDirection === null ? "LocalLayoutDirection.current"
          : s.layoutDirection === "rtl" ? "ComposeLayoutDirection.Rtl" : "ComposeLayoutDirection.Ltr");
        line(bodyIndent, `CompositionLocalProvider(LocalLayoutDirection provides ${direction}) {`);
        bodyIndent += "    ";
      }

      const arg = (project: (s: ResolvedElementStyle) => string) => variants.expr(project);
      /** Arguments of one text style: constants are hoisted, animated values are copied over them. */
      const textArgs = () => {
        const constant = arg(s => hoist("text", ktTextStyle(lateInk ? { ...s.text, colorKt: null } : s.text)));
        const relative = [["sizeEm", "fontSizeEm"], ["lineHeightEm", "lineHeightEm"], ["letterSpacingEm", "letterSpacingEm"]] as const;
        const ffArg = hasCustomFonts && variants.any(s => s.text.fontFamilyName !== null)
          ? [`fontFamilyName = ${arg(s => s.text.fontFamilyName === null ? "null" : JSON.stringify(s.text.fontFamilyName))}`]
          : [];
        let style = `kilnMergeTextStyle(${[constant,
          `declared = ${arg(s => String(lateInk ? s.text.declared & ~textBits.color : s.text.declared))}`,
          ...relative.flatMap(([name, field]) => variants.every(s => s.text[field] === null) ? []
            : [`${name} = ${arg(s => s.text[field] === null ? "null" : ktFloat(s.text[field]!))}`]),
          ...ffArg].join(", ")})`;
        const overrides = [["font-size", "fontSize"], ["line-height", "lineHeight"], ["letter-spacing", "letterSpacing"]]
          .flatMap(([property, field]) => variants.styleAt(0).dyn?.[property]
            ? [`${field} = (${variants.styleAt(0).dyn![property]}).sp`] : []);
        if (overrides.length) style += `.copy(${overrides.join(", ")})`;
        const color = variants.styleAt(0).dyn?.color;
        if (lateInk) return [`style = ${style}`, `color = ${inkProducer("@androidx.compose.runtime.DontMemoize ")}`];
        return [`style = ${style}`, ...(color ? [`color = { ${color} }`] : themeArg(variants))];
      };
      /** The producer of the colour a text has from a theme, its own or an ancestor's. */
      function themeArg(of: StyleVariants): string[] {
        if (!inkProject) return [];
        const value = of.expr(s => themeRef(s.text.colorKt) ??
          (s.text.declared & textBits.color ? "null" : "LocalKilnTextStyle.current.themed"));
        return value === "null" ? [] : [`color = ${value}`];
      }
      /** `name = value` when any variant differs from the parameter default (null). */
      const optional = (name: string, value: (s: ResolvedElementStyle) => string | null, fallback: string) =>
        variants.every(s => value(s) === null) ? [] : [`${name} = ${arg(s => value(s) ?? fallback)}`];
      const overflowArg = (value: (s: ResolvedElementStyle) => string | null) =>
        optional("overflow", value, "TextOverflow.Clip");

      // === Emit Leaf Primitives ===
      if (isVirtualList) {
        emitVirtualList(node, variants, bodyIndent, boxMod, `Modifier${scrollport}`, (s, w) => layoutOf(s, w).ctx,
          // The content width of the list, where that is surely the width it gets.
          (s, w) => {
            const { ctx, dims } = layoutOf(s, w);
            return finalWidth(s, ctx, false) ? dims.ownBasisWExpr : null;
          });
      } else if (node.name === "Text") {
        const rawText = emitTextValueExpr(node.children, bodyIndent);
        const textVal = arg(s => textExpr(rawText, s));
        const ownSpace = (s: ResolvedElementStyle) => !inheritsWhiteSpace || s.raw["white-space"] !== undefined;
        const [modifier, styled] = lineBox(paddedMod, textArgs(), bodyIndent);
        const breaks = variants.every(s => breaksWords(s) === "true") ? "true" : arg(breaksWords);
        const args: string[] = [
          `text = ${textVal}`,
          `modifier = ${modifier}${wholeWords(breaks)}`,
          ...styled,
          ...optional("softWrap", s => !ownSpace(s) ? "!LocalKilnTextStyle.current.nowrap" : s.text.nowrap ? "false" : null, "true"),
          ...optional("maxLines", s => ownSpace(s) && s.text.nowrap ? "1" : s.text.maxLines !== null ? String(s.text.maxLines)
            : ownSpace(s) ? null : "if (LocalKilnTextStyle.current.nowrap) 1 else Int.MAX_VALUE", "Int.MAX_VALUE"),
          ...optional("overflow", s => s.text.ellipsis ? "TextOverflow.Ellipsis" : s.text.clip ? "TextOverflow.Clip"
            : s.text.nowrap && !s.overflowHidden ? "TextOverflow.Visible" : null, "TextOverflow.Visible"),
        ];
        line(bodyIndent, `BasicText(${args.join(", ")})`, node.span);
      } else if (node.name === "Image") {
        const srcExpr = readAttr(node, "src", '""', bodyIndent);
        const altExpr = readAttr(node, "alt", "null", bodyIndent);
        const onLoadExpr = readHandler(node, "onLoad", bodyIndent);
        const onErrorExpr = readHandler(node, "onError", bodyIndent);
        const args = [
          `src = ${srcExpr}`,
          `alt = ${altExpr}`,
          `contentScale = ${arg(s => s.objectFit === "cover" ? "ContentScale.Crop" : "ContentScale.Fit")}`,
          `modifier = ${paddedMod}`,
        ];
        if (onLoadExpr !== "null") args.push(`onLoad = ${onLoadExpr}`);
        if (onErrorExpr !== "null") args.push(`onError = ${onErrorExpr}`);
        if (coverRole?.kind === "image") {
          args.splice(2, 1, `group = ${coverNames.get(coverRole.group)}`, `layer = ${coverRole.layer}`,
            `alpha = { ${arg(s => s.visibilityHidden ? "0f" : s.dyn?.opacity ?? ktFloat(s.opacity))} }`);
          line(bodyIndent, `KilnPictureImage(${args.join(", ")})`, node.span);
        } else line(bodyIndent, `KilnImageContent(${args.join(", ")})`, node.span);
      } else if (node.name === "Svg") {
        const svgAttr = node.attributes.__svg;
        if (svgAttr?.kind === "svg") {
          const spec = svgAttr.spec;
          // Themed colours of stops, in the order `KilnSvgThemed` counts them.
          const themedStops: string[] = [];
          let gradientUsed = false;
          const ktStopColor = (c: string): string => {
            if (c === "currentColor") return "KilnSvgColor.CurrentColor";
            const parsed = parseColor(c);
            const themed = themeRef(parsed?.kt);
            if (!themed) return `KilnSvgColor.Fixed(${parsed?.kt ?? "Color.Black"})`;
            if (!themedStops.includes(themed)) themedStops.push(themed);
            return `KilnSvgThemed(${themedStops.indexOf(themed)})`;
          };
          const ktGradient = (id: string): string => {
            const g = spec.gradients!.find(item => item.id === id)!;
            // A gradient without stops paints nothing.
            if (!g.stops.length) return "KilnSvgColor.None";
            gradientUsed = true;
            const stops = g.stops.map(stop => `KilnSvgStop(${ktFloat(stop.offset)}, ${ktStopColor(stop.color)}${
              stop.opacity !== 1 ? `, ${ktFloat(stop.opacity)}` : ""})`);
            return `KilnSvgGradientFill(KilnSvgGradient(${g.units === "userSpaceOnUse"}, ${
              [g.x1, g.y1, g.x2, g.y2].map(ktFloat).join(", ")}, listOf(${stops.join(", ")})))`;
          };
          const ktSvgColor = (c: string): string => {
            if (c === "none") return "KilnSvgColor.None";
            if (c === "currentColor") return "KilnSvgColor.CurrentColor";
            const parsed = parseColor(c);
            return parsed ? `KilnSvgColor.Fixed(${parsed.kt})` : "KilnSvgColor.None";
          };
          const ktCap = (c: string) => c === "round" ? "StrokeCap.Round" : c === "square" ? "StrokeCap.Square" : "StrokeCap.Butt";
          const ktJoin = (j: string) => j === "round" ? "StrokeJoin.Round" : j === "bevel" ? "StrokeJoin.Bevel" : "StrokeJoin.Miter";
          const emitShape = (sh: typeof spec.shapes[number]): string => {
            if (sh.kind === "group") {
              return `KilnSvgShape.Group(${ktFloat(sh.opacity)}, listOf(${sh.children.map(emitShape).join(", ")}))`;
            }
            const p = sh.paint;
            const pArgs: string[] = [];
            const ref = svgPaintRef(p.fill);
            // A line has no area to fill.
            const fillKt = ref === undefined ? ktSvgColor(p.fill) : sh.kind === "line" ? "KilnSvgColor.None" : ktGradient(ref);
            if (fillKt !== "KilnSvgColor.Fixed(Color(0xFF000000))") pArgs.push(`fill = ${fillKt}`);
            if (p.fillRule === "evenodd") pArgs.push("evenOdd = true");
            const strokeKt = ktSvgColor(p.stroke);
            if (strokeKt !== "KilnSvgColor.None") pArgs.push(`stroke = ${strokeKt}`);
            if (p.strokeWidth !== 1) pArgs.push(`strokeWidth = ${ktFloat(p.strokeWidth)}`);
            if (p.strokeLinecap !== "butt") pArgs.push(`strokeCap = ${ktCap(p.strokeLinecap)}`);
            if (p.strokeLinejoin !== "miter") pArgs.push(`strokeJoin = ${ktJoin(p.strokeLinejoin)}`);
            if (p.strokeMiterlimit !== 4) pArgs.push(`strokeMiter = ${ktFloat(p.strokeMiterlimit)}`);
            if (p.opacity !== 1) pArgs.push(`opacity = ${ktFloat(p.opacity)}`);
            if (p.fillOpacity !== 1) pArgs.push(`fillOpacity = ${ktFloat(p.fillOpacity)}`);
            if (p.strokeOpacity !== 1) pArgs.push(`strokeOpacity = ${ktFloat(p.strokeOpacity)}`);
            const paintKt = `KilnSvgPaint(${pArgs.join(", ")})`;
            switch (sh.kind) {
              case "path": return `KilnSvgShape.PathData(${JSON.stringify(sh.d)}, ${paintKt})`;
              case "circle": return `KilnSvgShape.Circle(${ktFloat(sh.cx)}, ${ktFloat(sh.cy)}, ${ktFloat(sh.r)}, ${paintKt})`;
              case "ellipse": return `KilnSvgShape.Ellipse(${ktFloat(sh.cx)}, ${ktFloat(sh.cy)}, ${ktFloat(sh.rx)}, ${ktFloat(sh.ry)}, ${paintKt})`;
              case "rect": return `KilnSvgShape.Rectangle(${ktFloat(sh.x)}, ${ktFloat(sh.y)}, ${ktFloat(sh.width)}, ${ktFloat(sh.height)}, ${ktFloat(sh.rx)}, ${ktFloat(sh.ry)}, ${paintKt})`;
              case "line": return `KilnSvgShape.Line(${ktFloat(sh.x1)}, ${ktFloat(sh.y1)}, ${ktFloat(sh.x2)}, ${ktFloat(sh.y2)}, ${paintKt})`;
              case "polyline": return `KilnSvgShape.Polyline(floatArrayOf(${sh.points.map(ktFloat).join(", ")}), false, ${paintKt})`;
              case "polygon": return `KilnSvgShape.Polyline(floatArrayOf(${sh.points.map(ktFloat).join(", ")}), true, ${paintKt})`;
            }
          };
          const shapeExprs = spec.shapes.map(emitShape);
          const iconExpr = hoist("svg", `KilnSvgIcon(${spec.viewBox.map(ktFloat).join(", ")}, listOf(${shapeExprs.join(", ")}))`);
          const args = [`icon = ${iconExpr}`, `modifier = ${paddedMod}`];
          const hasOwnColor = variants.any(s => Boolean(s.dyn?.color || s.text.colorKt));
          if (hasOwnColor && themedProject && !variants.any(s => Boolean(s.dyn?.color))) {
            // A theme changes the colour of the drawing alone.
            const paint = next("__kiln_svg_");
            line(bodyIndent, `val ${paint}: () -> Color = ${arg(s => themeRef(s.text.colorKt) !== null
              ? `${themeRef(s.text.colorKt)}.let { ref -> { ref() } }`
              : s.text.colorKt ? `{ ${s.text.colorKt} }` : "LocalKilnTextStyle.current.let { style -> { style.paint } }")}`);
            args.push(`color = ${paint}`);
          } else if (hasOwnColor) {
            const colorExpr = arg(s => s.dyn?.color ?? s.text.colorKt ??
              `LocalKilnTextStyle.current.${inkProject ? "paint" : "color"}`);
            args.push(`color = { ${colorExpr} }`);
          }
          if (titleExprVal) args.push(`contentDescription = ${titleExprVal}`);
          if (gradientUsed) {
            args.push(`brushes = rememberKilnSvgBrushes(${iconExpr}${themedStops.length ? `, listOf(${themedStops.join(", ")})` : ""})`);
          }
          line(bodyIndent, `KilnSvg(${args.join(", ")})`, node.span);
        }
      } else if (node.name === "Input") {
        const valExpr = readAttr(node, "value", "null", bodyIndent);
        const phExpr = readAttr(node, "placeholder", "null", bodyIndent);
        const disExpr = prepared.disabled ?? `kilnUiTruthy(${readAttr(node, "disabled", "false", bodyIndent)})`;
        const onInputExpr = readHandler(node, "onInput", bodyIndent);
        const onSubmitExpr = readHandler(node, "onSubmit", bodyIndent);
        // A colour in motion is not in the constant style: a field takes it as a part of its style.
        const [constant, color] = textArgs();
        const textStyle = constant.replace("style =", "textStyle =") + (color?.startsWith("color = { ")
          ? `.copy(color = ${color.slice("color = { ".length, -" }".length)})`
          : inkProject ? `.kilnPainted(${arg(s => themeRef(s.text.colorKt) ?? "null")}, ${
            arg(s => String(Boolean(s.text.declared & textBits.color)))})` : "");
        const args = [
          `value = ${valExpr}`,
          `onInput = ${onInputExpr}`,
          `onSubmit = ${onSubmitExpr}`,
          `placeholder = ${phExpr}`,
          `disabled = ${disExpr}`,
          ...(idExpr ? [`id = ${idExpr}`] : []),
          `modifier = ${paddedMod}`,
          ...(prepared.interaction ? [`interactionSource = ${prepared.interaction}`] : []),
          ...(prepared.focused ? [`onFocusChange = { ${prepared.focused} = it }`] : []),
          textStyle,
          ...optional("caretColor", s => s.text.caretKt, "null"),
        ];
        if (rules.hasPlaceholder) {
          const phColorExpr = arg(s => s.placeholderColor === "currentColor"
            ? "Color.Unspecified"
            : s.placeholderColor ? s.placeholderColor.kt : "Color(0xFF757575)");
          if (phColorExpr !== "Color(0xFF757575)") args.push(`placeholderColor = ${phColorExpr}`);
          const phOpacityExpr = arg(s => ktFloat(s.placeholderOpacity ?? 1));
          if (phOpacityExpr !== "1f") args.push(`placeholderOpacity = ${phOpacityExpr}`);
        }
        for (const [name, expr] of [["onFocus", readHandler(node, "onFocus", bodyIndent)],
          ["onBlur", readHandler(node, "onBlur", bodyIndent)], ["ref", readAttr(node, "ref", "null", bodyIndent)]]) {
          if (expr !== "null") args.push(`${name} = ${expr}`);
        }
        line(bodyIndent, `KilnInput(${args.join(", ")})`, node.span);
      } else if (textButton(node)) {
        const boxAlign = arg(s => {
          const hAl = (s.direction === "row" ? s.justifyContent : s.alignItems);
          const vAl = (s.direction === "row" ? s.alignItems : s.justifyContent);
          return hAl === "center" && vAl === "center" ? "Alignment.Center"
            : hAl === "center" ? "Alignment.TopCenter"
              : vAl === "center" ? "Alignment.CenterStart"
                : "Alignment.TopStart";
        });
        const label = emitTextValueExpr(node.children, bodyIndent);
        const ownSpace = (s: ResolvedElementStyle) => !inheritsWhiteSpace || s.raw["white-space"] !== undefined;
        const breaks = variants.every(s => breaksWords(s) === "true") ? "true" : arg(breaksWords);
        const btArgs = [
          `text = ${arg(s => textExpr(label, s))}`,
          ...textArgs(),
          ...(breaks === "true" ? [] : [`modifier = Modifier${wholeWords(breaks)}`]),
          ...optional("softWrap", s => !ownSpace(s) ? "!LocalKilnTextStyle.current.nowrap" : s.text.nowrap ? "false" : null, "true"),
          ...optional("maxLines", s => ownSpace(s) && s.text.nowrap ? "1" : s.text.maxLines !== null ? String(s.text.maxLines)
            : ownSpace(s) ? null : "if (LocalKilnTextStyle.current.nowrap) 1 else Int.MAX_VALUE", "Int.MAX_VALUE"),
          ...overflowArg(s => s.text.ellipsis ? "TextOverflow.Ellipsis" : s.overflowHidden ? "TextOverflow.Clip"
            : s.text.nowrap ? "TextOverflow.Visible" : null),
        ];
        line(bodyIndent, `Box(modifier = ${paddedMod}, contentAlignment = ${boxAlign}) {`, node.span);
        line(bodyIndent + "    ", `BasicText(${btArgs.join(", ")})`);
        line(bodyIndent, "}");
      } else {
        emitContainer(node, variants, bodyIndent, parentCtx, {
          boxMod, paddedMod, padSuffix, root, layoutOf, injectedOpts: opts, plan: plan!,
          lifted: chainPart(variants, (s, world) => wrapsOf(s, world).inner),
          openOf: (s, world) => wrapsOf(s, world).open,
        });
      }

      if (directional) {
        bodyIndent = bodyIndent.slice(0, -4);
        line(bodyIndent, "}");
      }
      if (inheritedArgs.length) line(indent, "}");
      if (inheritedScope) line(indent, "}");
      emitMainAutoSpacerWhen(indent, parentCtx, variants, (s, w) => layoutOf(s, w).scope.mainAutoAfter);
      if (shown !== "true") line(indent.slice(0, -4), "}");
    }

    interface ContainerPlan {
      flowSummaries: FlowChildSummary[];
      hasAbsolute: boolean;
      needsBwc: boolean;
      slotOnly?: boolean;
      decision: ReturnType<typeof pickStockContainer>;
      /** The parent aligns this container by its baseline. */
      reportsBaseline: boolean;
    }

    /** Chooses the container of an element, one for all its variants. */
    function planContainer(
      node: Tag,
      variants: StyleVariants,
      root: boolean,
      layoutOf: (s: ResolvedElementStyle, world: World) => Layout,
      /** A component root whose caller aligns it by baseline. */
      alignedByCaller: boolean,
    ): ContainerPlan {
      const { flowSummaries, hasAbsolute, childUsesPercent } = summarizeFlowChildren(node.children, styles, compMeta);
      // Rule C: BoxWithConstraints ONLY when direct children use %/calc whose basis isn't already known statically
      const measuresSlot = holdsSlot(node.children) && node.name !== "Scroll" &&
        slotsWithBasis(modules, css).has(`${module.file}::${emitting.name}`);
      const needsBwc = (childUsesPercent || measuresSlot) && variants.any((s, world) => {
        const { dims, ctx } = layoutOf(s, world);
        return (dims.ownStaticW === null || dims.ownStaticH === null) &&
          (ctx.kind !== "flex" || widthFromParent(s, ctx));
      });

      // One kind of container must be correct for every variant of the element and of its parent.
      const decided = new Map<string, ReturnType<typeof pickStockContainer>>();
      let shown: ResolvedElementStyle[] | undefined;
      variants.collect((s, world) => {
        const { dims, ctx } = layoutOf(s, world);
        // Root block/flex Column (width: auto, not inline-flex) fills viewport width -> definite cross width!
        const rootFillsCrossW = root && s.direction !== "row" && s.width === null &&
          s.display !== "inline-flex" && s.display !== "inline-block";
        const definiteCross = s.direction === "row"
          ? dims.ownBasisHExpr !== null
          : dims.ownBasisWExpr !== null || rootFillsCrossW || needsBwc;
        const key = JSON.stringify([ctx, definiteCross]);
        if (!decided.has(key)) {
          const visible = shown ??= variants.stylesFor(LAYOUT_CSS_PROPS).filter(v => !v.isHidden);
          // The content of a slot knows its parent only as `KilnFlex`, which reads the items' own data.
          // Along a scroll `weight` divides what is left of the viewport, which is nothing once the content is
          // longer; CSS keeps the content of a growing item.
          const growsInScroll = node.name === "Scroll" &&
            flowSummaries.some(child => child.variants.some(v => v.grow > 0));
          decided.set(key, holdsSlot(node.children)
            ? { kind: "flex", reason: "slot", singleFlexMaxIndex: null }
            : growsInScroll ? { kind: "flex", reason: "scroll+grow", singleFlexMaxIndex: null }
            : pickStockContainer(visible, ctx, flowSummaries, root, definiteCross));
        }
      });
      const decisions = [...decided.values()];
      const decision = decisions.every(d =>
        d.kind === decisions[0].kind && d.singleFlexMaxIndex === decisions[0].singleFlexMaxIndex &&
        d.reason === decisions[0].reason)
        ? decisions[0]
        : decisions.every(d => d.kind === decisions[0].kind && d.singleFlexMaxIndex === decisions[0].singleFlexMaxIndex)
          ? { ...decisions[0], reason: decisions.find(d => d.reason === "A:flex-none-no-shrink")?.reason ?? decisions[0].reason }
          : { kind: "flex" as const, reason: "variant-container", singleFlexMaxIndex: null };
      const negative = (decision.kind === "row" || decision.kind === "column") &&
        flowSummaries.some(child => child.variants.some(v => v.margin.some(m => m !== null && m.dp < 0)));
      // A container which its parent aligns by baseline has to report the CSS one (that of its first
      // item when none of its own is baseline-aligned), which stock containers do not synthesize.
      const reportsBaseline = flowSummaries.length > 0 &&
        variants.any((s, world) => {
          const { ctx } = layoutOf(s, world);
          // A component root learns about the alignment from `alignedByCaller`: it has no parent here.
          return alignedByCaller || ctx.kind === "flex" &&
            (Boolean(ctx.baselineSource) || (s.alignSelf === "auto" ? ctx.alignItems : s.alignSelf) === "baseline");
        });
      const forced = negative ? "negative-margin"
        : reportsBaseline && decision.kind !== "flex" ? "nested-baseline" : null;
      // Measured for the slot alone, the element must stay the size it was: only a width it is given is a basis.
      const slotOnly = needsBwc && !childUsesPercent;
      return { flowSummaries, hasAbsolute, needsBwc, slotOnly, reportsBaseline,
        decision: forced ? { kind: "flex" as const, reason: forced, singleFlexMaxIndex: null } : decision };
    }

    /**
     * Where content may be larger than the Compose bound while CSS lets it overflow (F5):
     * `outer` goes before the paint, when the size follows the content and the paint covers all of
     * it; `inner` goes between the paint and the padding, when the size is given and only the
     * children keep theirs.
     */
    function contentWraps(
      node: Tag,
      s: ResolvedElementStyle,
      layout: Layout,
      plan: ContainerPlan,
      opts: PrimitiveOpts,
      /** Kotlin Boolean of a component root: whether its caller forces the size. */
      forced: (axis: Axis) => string,
    ): { outer: string; inner: string; open: Record<Axis, boolean> } {
      const { ctx, dims } = layout;
      const root = Boolean(opts.isComponentRoot) && ctx.kind === "root";
      const open = { v: false, h: false };
      let outer = "";
      let inner = "";
      const visible = plan.flowSummaries.length > 0 && !s.isHidden && node.name !== "Scroll";
      for (const axis of ["v", "h"] as const) {
        const along = s.direction === (axis === "v" ? "column" : "row");
        const composeOpen = axis === "v" ? ctx.openH : ctx.openW;
        const sized = ownSize(s, axis) !== null || maxSize(s, axis) !== null || s.aspectRatio !== null;
        const stretched = opts[axis === "v" ? "absStretchH" : "absStretchW"] !== undefined ||
          forcedByParent(s, ctx, axis);
        const automatic = contentSized(s, axis);
        // A clipping item may shrink below its content: the size its parent gives holds.
        const clipped = ctx.kind === "flex" && (axis === "v") !== ctx.isRow && s.overflowHidden && s.shrink > 0;
        const bounded = !composeOpen && visible && along &&
          !subtreeNeedsBound(node, axis, module, emitting, modules, css);
        const justify = s.justifyContent === "start" || s.justifyContent === "flex-start" ? "start"
          : s.justifyContent === "center" ? "center"
            : s.justifyContent === "end" || s.justifyContent === "flex-end" ? "end" : null;
        const fixedItems = plan.decision.kind === (axis === "v" ? "column" : "row") && justify !== null &&
          plan.flowSummaries.every(child => child.variants.every(v => v.grow === 0 &&
            (axis === "v" ? v.margin[0] !== null && v.margin[2] !== null : v.margin[1] !== null && v.margin[3] !== null)));
        let before = "";
        let after = "";
        if (bounded && root && automatic) {
          // The caller knows whether it forces the size; its alignment comes with its modifier.
          before = `.then(if (${forced(axis)}) Modifier else Modifier${unboundedContent(axis, "start")})`;
          if (fixedItems) after = `.then(if (${forced(axis)}) Modifier${unboundedContent(axis, justify)} else Modifier)`;
        } else if (bounded && automatic && !stretched && !clipped) {
          if (!fitsParent(s, layout, plan, axis)) before = unboundedContent(axis, givenAlign(s, ctx, axis));
        } else if (bounded && fixedItems) {
          // A size given by `flex` or by a definite stretch; other sizes are unknown to CSS as well.
          const definite = sized || clipped || s.grow > 0 || s.basis !== null ||
            (axis === "v" ? ctx.basisHExpr : ctx.basisWExpr) !== null;
          // Content which is known to fit its own box needs nothing.
          const own = axis === "v" ? dims.ownStaticH : dims.ownStaticW;
          const content = staticContentMain([s], plan.flowSummaries, own, dims.ownStaticW);
          const fits = own !== null && content !== null && content <= own + 1e-6;
          if (!fits && definite && (plan.decision.reason === "A:flex-none-no-shrink" || (automatic && (stretched || clipped)))) {
            after = unboundedContent(axis, justify);
          }
        }
        outer += before;
        inner += after;
        // Lifted for certain: by the element itself, or passed through from above. A root lifts in
        // both cases of its caller only when it has both modifiers.
        open[axis] = root && before !== "" ? after !== ""
          : before !== "" || after !== "" || (composeOpen && !sized && !stretched);
      }
      return { outer, inner, open };
    }

    /** All heights (widths) are known and the content is no larger than the parent's. */
    function fitsParent(s: ResolvedElementStyle, { ctx, dims }: Layout, plan: ContainerPlan, axis: Axis): boolean {
      const room = axis === "v" ? ctx.staticH : ctx.staticW;
      const across = acrossParent(ctx, axis) || ctx.kind === "box";
      const edges = axis === "v" ? dims.edgeVNum : dims.edgeHNum;
      // The room of an absolute element also depends on its insets.
      if (s.position === "absolute" || !across || room === null || edges === null) return false;
      const margins = (axis === "v" ? [s.margin[0], s.margin[2]] : [s.margin[3], s.margin[1]])
        .map(length => resolveStaticLength(length, ctx.staticW));
      const content = staticContentMain([s], plan.flowSummaries, null, dims.ownStaticW);
      return content !== null && margins.every(m => m !== null) &&
        content + edges + margins[0]! + margins[1]! <= room + 1e-6;
    }

    function emitContainer(
      node: Tag,
      variants: StyleVariants,
      indent: string,
      parentCtx: Ctx,
      box: {
        boxMod: string;
        paddedMod: string;
        padSuffix: string;
        root: boolean;
        layoutOf: (s: ResolvedElementStyle, world: World) => Layout;
        injectedOpts: PrimitiveOpts;
        plan: ContainerPlan;
        /** `inner` of `contentWraps`, per variant. */
        lifted: string;
        openOf: (s: ResolvedElementStyle, world: World) => Record<Axis, boolean>;
      },
    ) {
      const { boxMod, paddedMod, padSuffix, root, layoutOf, injectedOpts, plan, lifted, openOf } = box;
      // === Emit Container Primitive (Box / Row / Column / KilnFlex / Scroll) ===
      const { flowSummaries, hasAbsolute, needsBwc, slotOnly, decision } = plan;

      const isScroll = node.name === "Scroll";
      const scrollHoriz = isScroll && node.attributes.direction?.kind === "value" &&
        node.attributes.direction.expression.kind === "stringLiteral" &&
        node.attributes.direction.expression.value === "horizontal";
      const scrollSuffix = isScroll
        ? `.kilnScroll(horizontal = ${scrollHoriz})`
        : "";

      // Every `Scroll` has its own rule, with or without the CSS properties.
      const viewport = (body: (at: string) => void) => {
        if (!isScroll) return body(indent);
        const args = [`horizontal = ${scrollHoriz}`, ...scrollSnapArgs(variants, "snapType", "scrollPadding")];
        line(indent, `KilnScrollViewport(${args.join(", ")}) {`, node.span);
        body(indent + "    ");
        line(indent, "}");
      };

      const emitContainerBody = (innerIndent: string, cMod: string, bwcW: string | null, bwcH: string | null,
        { boxMod, padSuffix }: Pick<typeof box, "boxMod" | "padSuffix"> = box) => {
        const flatChildren = flattenChildren(node.children);
        const positions = new Map(flatChildren.map(c => [c, positionsOf(c, styles, compMeta)]));
        const absolute = (c: UiNode) => positions.get(c)!.absolute;
        const inFlow = (c: UiNode) => positions.get(c)!.flow;
        const moving = flatChildren.filter(c => absolute(c) && inFlow(c));
        const flowNodes = flatChildren.filter(c => !absolute(c) || inFlow(c));
        const absNodes = flatChildren.filter(c => absolute(c) && !inFlow(c));

        const childCtx = (kind: ContainerKind | "absolute", singleFlexMax: boolean, baselineSource = false): Ctx => {
          const at = (s: ResolvedElementStyle, world: World): ParentLayoutContext => {
            const { dims, ctx } = layoutOf(s, world);
            const childBasisWExpr = dims.ownBasisWExpr ?? bwcW;
            const childBasisHExpr = dims.ownBasisHExpr ?? bwcH;
            const childKind = kind === "absolute" ? "box" : kind;
            const main = s.direction === "row" ? dims.ownStaticW : dims.ownStaticH;
            const content = main === null ? null : staticContentMain([s], plan.flowSummaries, main, dims.ownStaticW);
            return {
              kind: childKind,
              isRow: s.direction === "row",
              wraps: childKind === "flex" && s.wrap,
              alignItems: s.alignItems,
              justifyContent: s.justifyContent,
              basisWExpr: childBasisWExpr,
              // A scroll measures its content without a bound, and `matchParentSize` under a negative
              // `z-index` gives a fixed size: there the basis stays the measured one.
              selfMeasured: childKind !== "flex" || isScroll || absNodes.some(child => below(child)) ? undefined
                : (s.direction === "row" ? dims.ownBasisWExpr === null ? bwcW : null
                  : dims.ownBasisHExpr === null ? bwcH : null) ?? undefined,
              // Without a declared basis it is what the element measured, if it did.
              exactW: dims.ownBasisWExpr === null ? bwcW !== null
                : finalWidth(s, ctx, Boolean(inlineSizes(node)?.width)),
              basisHExpr: childBasisHExpr,
              staticW: dims.ownStaticW,
              staticH: dims.ownStaticH,
              // Absolute children measure against the box itself, which only `flow` can know to be open.
              openW: (isScroll && scrollHoriz) || (kind !== "absolute" && openOf(s, world).h),
              openH: (isScroll && !scrollHoriz) || (kind !== "absolute" && openOf(s, world).v),
              definiteCross: childKind === "row" ? childBasisHExpr !== null : childKind === "column" ? childBasisWExpr !== null : false,
              parentBorder: isScroll ? [0, 0, 0, 0] as [number, number, number, number] : s.borderWidths,
              scrollsAlong: isScroll ? scrollHoriz ? "h" as const : "v" as const : undefined,
              parentPad: [0, 1, 2, 3].map(i => resolveStaticLength(s.padding[i], ctx.staticW) ?? 0) as
                [number, number, number, number],
              singleFlexMax,
              baselineSource,
              mainFits: content !== null && content <= main! + 1e-6,
            };
          };
          const decisionTree = variants.decide((s, world) => JSON.stringify(at(s, world)));
          if ("value" in decisionTree) return JSON.parse(decisionTree.value);
          const axes = decisionAxes(decisionTree);
          const parsed = new Map<string, ParentLayoutContext>();
          const lookup = (world: World) => {
            const value = evaluateDecision(decisionTree, world);
            let found = parsed.get(value);
            if (!found) parsed.set(value, found = JSON.parse(value) as ParentLayoutContext);
            return found;
          };
          // A slot, a call and a list read the block without asking `dyn`: what differs between the
          // variants is chosen when the screen runs, not taken from the first of them.
          const merged: Ctx = { ...lookup(variants.worlds[0]), dyn: { axes, at: lookup } };
          const over = new StyleVariants(axes, () => resolveDeclarations({}, "Box"), "containing block");
          for (const side of ["basisWExpr", "basisHExpr"] as const) {
            if (new Set(over.worlds.map(world => lookup(world)[side])).size > 1) {
              merged[side] = `(${over.expr((_, world) => lookup(world)[side] ?? "null")})`;
            }
          }
          return merged;
        };

        /** Declares a movable child and returns how to place it in the flow and in the absolute layer. */
        const declareMoving = (child: UiNode, pad: string) => {
          if (child.kind !== "tag") return null;
          const element: Tag = child.category === "flow" ? callbackBody(child.children)[0] as Tag : child;
          const meta = element.category === "component"
            ? compMeta.get(`${element.componentFile}::${element.name}`) : undefined;
          const where = whereOf(styles, element);
          const rules = element.category === "primitive" ? rulesOf(styles, element) : meta!.rules!();
          // The condition of the position is needed outside the element, at both places.
          let prepared: Prepared | undefined;
          let childVariants: StyleVariants;
          if (element.category === "primitive" && child === element) {
            prepared = declareAxes(element, rules, pad);
            childVariants = rules.variants(where);
          } else {
            for (const axis of rules.axes) if (axis.kind === "media") axis.kt = mediaKt.get(axis.id)!;
            childVariants = rules.mediaVariants(where);
          }
          const flowCtx = childCtx(decision.kind, false);
          const absoluteCtx = childCtx("absolute", false);
          const space = childVariants.extend([...(flowCtx.dyn?.axes ?? []), ...(absoluteCtx.dyn?.axes ?? [])], undefined, where);
          const flowSpace = space.restrict(s => !s.isHidden && s.position !== "absolute");
          const absoluteSpace = space.restrict(s => !s.isHidden && s.position === "absolute");
          const condition = (position: "absolute" | "flow") => booleanExpression(space.decide(s =>
            String(!s.isHidden && (s.position === "absolute") === (position === "absolute"))));

          const body = next("__kiln_body_");
          const mover = next("__kiln_mv_");
          const passed = next("__kiln_mod_");
          line(pad, `val ${body} = rememberUpdatedState<@Composable (Modifier) -> Unit> { ${passed} ->`);
          const position = (world: World) => {
            const s = rules.at(world).style;
            return ctxAt(s.position === "absolute" ? absoluteCtx : flowCtx, world);
          };
          const axes = space.axes.filter(axis => axis.kind === "media" || rules.axes.some(own => own.id === axis.id) ||
            flowCtx.dyn?.axes.some(a => a.id === axis.id) || absoluteCtx.dyn?.axes.some(a => a.id === axis.id));
          const ctx: Ctx = { ...ctxAt(flowCtx, space.worlds[0]), dyn: { axes, at: position }, injected: passed };
          if (child.category === "primitive") emitPrimitiveNode(child, pad + "    ", ctx, { prepared });
          else emitNode(child, pad + "    ", ctx);
          line(pad, "}");
          line(pad, `val ${mover} = remember { movableContentOf<Modifier> { ${body}.value(it) } }`);

          // A primitive adds its own sizes where it is emitted; a component gets them here.
          const flow = componentLayout({
            isText: element.name === "Text",
            isEmptyLeaf: element.children.length === 0 && element.name !== "Text" && element.name !== "Image" &&
              element.name !== "Input",
          }, flowCtx, flowSpace, pad);
          const scope = (s: ResolvedElementStyle, world: World) => flow.layoutOf(s, world).scope;
          const flowSizes = element.category === "component" ? flow.sizes : () => "";
          return {
            flow: (at: string) => {
              if (!flowSpace.worlds.length) return;
              line(at, `if (${condition("flow")}) {`);
              const inner = at + "    ";
              emitMainAutoSpacerWhen(inner, flowCtx, flowSpace, (s, w) => scope(s, w).mainAutoBefore);
              line(inner, `${mover}(Modifier${chainPart(flowSpace, (s, w) => scope(s, w).outerMod + flowSizes(s, w))})`,
                child.span);
              emitMainAutoSpacerWhen(inner, flowCtx, flowSpace, (s, w) => scope(s, w).mainAutoAfter);
              line(at, "}");
            },
            absolute: (at: string) => {
              line(at, `if (${condition("absolute")}) {`);
              const inner = at + "    ";
              const allowBorder = borderVaries(absoluteSpace, absoluteCtx);
              const simple = absoluteSpace.every((s, world) =>
                Boolean(trySimpleAbsoluteModifier(s, ctxAt(absoluteCtx, world), allowBorder)));
              if (simple) {
                const mod = chainPart(absoluteSpace, (s, world) => {
                  const found = trySimpleAbsoluteModifier(s, ctxAt(absoluteCtx, world), allowBorder)!;
                  return found.mod + (found.stretchW && s.width === null ? ".fillMaxWidth()" : "") +
                    (found.stretchH && s.height === null ? ".fillMaxHeight()" : "");
                });
                line(inner, `${mover}(Modifier${mod})`, child.span);
              } else {
                emitAbsoluteWrapper(element, absoluteSpace, inner, absoluteCtx, (sw, sh) => {
                  line(inner + "    ", `${mover}((if (${sw}) Modifier.fillMaxWidth() else Modifier)` +
                    `.then(if (${sh}) Modifier.fillMaxHeight() else Modifier))`, child.span);
                });
              }
              line(at, "}");
            },
          };
        };

        /** Whether an absolute child is drawn below its siblings. */
        const below = (child: UiNode, at = styles): boolean => {
          if (child.kind !== "tag" || child.category === "flow") return false;
          if (child.category === "primitive") {
            return rulesOf(at, child).variants(whereOf(at, child)).any(v => v.zIndex !== null && v.zIndex < 0);
          }
          const meta = compMeta.get(`${child.componentFile}::${child.name}`);
          if (!meta) return false;
          if (meta.rules) return meta.rules().variants(child.name).any(v => v.zIndex !== null && v.zIndex < 0);
          return inlined(child, at, compMeta).some(root => below(root.node, root.styles)) ||
            rootTags(meta.component.body).some(tag => tag.category === "primitive" && below(tag, meta.styles));
        };

        // KILN-94: the content of a plain flow can be declared apart from the container. What measures
        // itself for the children or lays out absolute ones keeps them; then nothing more of this
        // element is printed, for all of it is written anew.
        const wanted = injectedOpts.frame;
        if (wanted && (wanted.refused || needsBwc || moving.length || absNodes.length || hasAbsolute ||
            !flowNodes.length)) {
          wanted.refused = true;
          return;
        }

        const movers = new Map<UiNode, NonNullable<ReturnType<typeof declareMoving>>>();
        const emitFlowContainer = (fIndent: string, fMod: string) => {
          // With an auto margin in every variant `justify-content` has no free space to distribute.
          const hasMainAuto = flowSummaries.some(fs => variants.any(v => fs.variants.every(c =>
            v.direction === "row" ? (c.margin[3] === null || c.margin[1] === null) : (c.margin[0] === null || c.margin[2] === null),
          )));
          const items = (ctxOf: (index: number) => Ctx, pad: string) => {
            let flowIdx = 0;
            for (const ch of flowNodes) {
              // A transparent component is as many items as its body has.
              const count = positions.get(ch)!.hidden ? 0 : inlined(ch, styles, compMeta).length;
              const single = decision.singleFlexMaxIndex;
              const index = !count ? -1 : single !== null && single >= flowIdx && single < flowIdx + count ? single : flowIdx;
              flowIdx += count;
              const mover = movers.get(ch);
              if (mover) mover.flow(pad);
              else emitNode(ch, pad, needsBwc ? { ...ctxOf(index), measured: true } : ctxOf(index));
            }
          };
          // KILN-94: a container whose state the children name keeps them too: that shows only once they
          // are written.
          const frame = injectedOpts.frame;
          const open = (composable: string, args: string, ctxOf: (index: number) => Ctx) => {
            if (frame) {
              writer.edit(frame.at, text => text.replace("__KILN_FRAME__", `Kiln${composable.replace("Kiln", "")}Frame`));
              line(fIndent, `${composable}(${args}, content = ${frame.content})`, node.span);
              const screen = onScreenBlock;
              frame.children = pad => {
                const before = onScreenBlock;
                onScreenBlock = screen;
                items(ctxOf, pad);
                onScreenBlock = before;
              };
              return;
            }
            line(fIndent, `${composable}(${args}) {`, node.span);
            items(ctxOf, fIndent + "    ");
            line(fIndent, "}");
          };
          if (decision.kind === "box") {
            if (flowNodes.length === 0) {
              line(fIndent, `Box(modifier = ${fMod})`, node.span);
            } else {
              const ctx = childCtx("box", false);
              open("Box", `modifier = ${fMod}`, () => ctx);
            }
          } else if (decision.kind === "row" || decision.kind === "column") {
            const kind = decision.kind;
            const arrangement = variants.expr(s => kind === "row"
              ? ktRowArrangement(hasMainAuto ? "start" : s.justifyContent, s.dyn?.["column-gap"] ?? s.columnGap)
              : ktColumnArrangement(hasMainAuto ? "start" : s.justifyContent, s.dyn?.["row-gap"] ?? s.rowGap));
            const [composable, argument] = kind === "row" ? ["Row", "horizontalArrangement"] : ["Column", "verticalArrangement"];
            const shared = childCtx(kind, false);
            const single = decision.singleFlexMaxIndex === null ? null : childCtx(kind, true);
            open(composable, `modifier = ${fMod}, ${argument} = ${arrangement}`,
              index => single && index === decision.singleFlexMaxIndex ? single : shared);
          } else {
            const style = variants.expr(s => {
              const expr = ktKilnFlexStyleExpr(s, plan.reportsBaseline);
              // Constants are hoisted; a style reading animated state stays inline.
              return hoist("flexStyle", expr);
            });
            const ctx = childCtx("flex", false);
            const first = plan.reportsBaseline ? childCtx("flex", false, true) : ctx;
            open("KilnFlex", `modifier = ${fMod}, style = ${style}`, index => index === 0 ? first : ctx);
          }
        };

        if (moving.length === 0 && absNodes.length === 0 && !hasAbsolute) {
          // `cMod` ends with the padding; the given-size wrap precedes it.
          const pad = padSuffix && cMod.endsWith(padSuffix) ? padSuffix : "";
          emitFlowContainer(innerIndent, `${cMod.slice(0, cMod.length - pad.length)}${lifted}${scrollSuffix}${pad}`);
        } else if (flowSummaries.length === 0 && moving.length === 0) {
          // Pure Box with absolute children (e.g. TV Home root, heroBackdrop, PosterCard!)
          line(innerIndent, `Box(modifier = ${boxMod}${scrollSuffix}) {`, node.span);
          const absCtx = childCtx("absolute", false);
          for (const ch of flatChildren) emitNode(ch, innerIndent + "    ", absCtx);
          line(innerIndent, "}");
        } else {
          // Mixed flow + absolute children: outer Box for border-box & absolutes, inner flow container.
          // A containing block whose size is not given takes it from the flow alone: the absolute
          // children sit in a layer of that size, which takes no part in measuring it.
          const sized = variants.every((s, world) => {
            const { dims } = layoutOf(s, world);
            return dims.resolvedWExpr !== null && dims.resolvedHExpr !== null;
          });
          // A negative `z-index` has to be drawn under the flow, which the layer would prevent.
          const layered = !sized && flowSummaries.length > 0 && !absNodes.some(child => below(child));
          // A scrolled flow gives the box its length, and the absolute layer is as large as the
          // viewport: the padding box of the container, which scrolls with the content.
          line(innerIndent, `Box(modifier = ${boxMod}${scrollSuffix}${layered || isScroll ? ", propagateMinConstraints = true" : ""}) {`, node.span);
          const inner = innerIndent + "    ";
          for (const ch of moving) {
            const mover = declareMoving(ch, inner);
            if (mover) movers.set(ch, mover);
          }
          emitFlowContainer(inner, `${layered || isScroll || !sized && moving.length ? "Modifier" : "Modifier.matchParentSize()"}${lifted}${padSuffix}`);
          const absCtx = childCtx("absolute", false);
          const layer = isScroll && sized ? "Modifier.kilnScrollport()" : layered || isScroll ? "Modifier.matchParentSize()" : null;
          if (layer) line(inner, `Box(modifier = ${layer}) {`);
          const absIndent = layer ? inner + "    " : inner;
          for (const ch of absNodes) emitNode(ch, absIndent, absCtx);
          for (const mover of movers.values()) mover.absolute(absIndent);
          if (layer) line(inner, "}");
          line(innerIndent, "}");
        }
      };

      viewport(at => {
        if (needsBwc) {
          const bwcW = next("__kiln_bwcW_");
          const bwcH = next("__kiln_bwcH_");
          // Absolute children are placed against the padding box: then the padding stays inside.
          // Scrolled content has no bounds, so a scroll container measures its room outside too.
          const paddingInside = hasAbsolute || isScroll;
          const outer = paddingInside ? boxMod : paddedMod;
          const measured = openMeasured(at, `BoxWithConstraints(modifier = ${outer}.kilnSubcomposed(), propagateMinConstraints = true) {`, node.span);
          const pad = at + "    ";
          const edge = (side: "edgeHExpr" | "edgeVExpr") => {
            if (!paddingInside) return "";
            // The border of a scroll container is already outside what was measured.
            const [a, b] = side === "edgeHExpr" ? ["pLeftExpr", "pRightExpr"] as const : ["pTopExpr", "pBottomExpr"] as const;
            const expr = variants.expr((s, world) => {
              const { dims } = layoutOf(s, world);
              if (!isScroll) return dims[side];
              return dims[a] === "0.0" && dims[b] === "0.0" ? "0.0" : `(${dims[a]}) + (${dims[b]})`;
            });
            return expr === "0.0" ? "" : ` - (${expr})`;
          };
          const room = (max: string, side: "edgeHExpr" | "edgeVExpr") => {
            const taken = edge(side);
            return taken ? `(${max}.value.toDouble()${taken}).coerceAtLeast(0.0)` : `${max}.value.toDouble()`;
          };
          const inlineWidth = (s: ResolvedElementStyle) => s.display === "inline-flex" && s.width === null;
          const widthKnown = slotOnly ? "constraints.hasFixedWidth" : variants.expr(s =>
            inlineWidth(s) ? "constraints.hasFixedWidth" : "constraints.hasBoundedWidth");
          measured.value(pad, bwcW, `if (${widthKnown}) ${room("maxWidth", "edgeHExpr")} else null`);
          measured.value(pad, bwcH, `if (constraints.hasFixedHeight) ${room("maxHeight", "edgeVExpr")} else null`);
          const fill = chainPart(variants, (s, world) => {
              const { dims, ctx } = layoutOf(s, world);
              const grows = ctx.kind === "column" && s.grow > 0;
              return dims.resolvedHExpr || injectedOpts.absStretchH || grows ? ".fillMaxHeight()" : "";
            });
          const fillWidth = slotOnly ? "" : chainPart(variants, s => inlineWidth(s) ? "" : ".fillMaxWidth()");
          const inner = `Modifier${fillWidth}${fill}`;
          if (paddingInside) emitContainerBody(pad, `${inner}${padSuffix}`, bwcW, bwcH, { boxMod: inner, padSuffix });
          else emitContainerBody(pad, inner, bwcW, bwcH);
          measured.close();
        } else {
          emitContainerBody(at, paddedMod, null, null);
        }
      });
    }

    interface SizeInput {
      root: boolean;
      densityExpr?: string;
      opts: PrimitiveOpts;
      /**
       * `root`: a component root, whose `flex-basis` only its caller can read. `caller`: what the
       * caller adds to a component, which cannot see the parent: `flex-basis`, percentages and stretch.
       */
      role: "element" | "root" | "caller";
    }

    function widthGroup(tag: string, s: ResolvedElementStyle, layout: Layout, input: SizeInput): string {
      const { dims, ctx, scope, stretchW } = layout;
      const { root, densityExpr, opts, role } = input;
      const parentIsRow = ctx.isRow;
      if (scope.overlaps.h) return "";
      if (scope.mainHandledByParent && parentIsRow) return "";
      const fromBasis = parentIsRow && s.basis !== null && role !== "root";
      // The `KilnFlex` gives a `0%` basis, or the content size, to the item itself.
      if (fromBasis && dims.zeroBasis) return "";
      const wForMain = fromBasis ? dims.resolvedBasisExpr : dims.resolvedWExpr;
      if (wForMain !== null && (role !== "caller" || fromBasis || s.width?.percent != null)) {
        const running = fromBasis ? dims.running.basis : dims.running.width;
        if (running) return `.kilnRunningWidth(${running})`;
        const useFloor = densityExpr && parentIsRow && ((s.basis?.percent != null) || (s.width?.percent != null));
        if (wForMain.includes(".kiln")) {
          return useFloor
            ? `.let { __m -> (${wForMain})?.let { __m.width(kilnFloorPxDp(it, ${densityExpr})) } ?: __m }`
            : `.let { __m -> (${wForMain})?.let { __m.width(it.dp) } ?: __m }`;
        }
        return useFloor ? `.width(kilnFloorPxDp(${wForMain}, ${densityExpr}))` : `.width((${wForMain}).dp)`;
      }
      if (opts.absRatioWExpr) {
        return `.let { __m -> ${opts.absRatioWExpr}?.let { __m.width(it.dp) } ?: if (${String(stretchW)}) __m.fillMaxWidth() else __m }`;
      }
      if (stretchW === true) {
        return scope.outerMod.includes(".matchParentSize()") || scope.outerMod.includes(".fillMaxWidth()") ? "" : ".fillMaxWidth()";
      }
      if (typeof stretchW === "string") return `.let { __m -> if (${stretchW}) __m.fillMaxWidth() else __m }`;
      if (scope.crossStretchViaModifier && !parentIsRow) {
        const bounds = dims.effMinWExpr || dims.effMaxWExpr
          ? `.widthIn(min = ${boundDp(dims.effMinWExpr)}, max = ${boundDp(dims.effMaxWExpr)})`
          : "";
        return `${bounds}.fillMaxWidth()`;
      }
      return root && s.width === null && s.display !== "inline-flex" && s.display !== "inline-block" && tag !== "Text"
        ? ".fillMaxWidth()" : "";
    }

    /** The sizes of `style`, which the runtime reads; `auto` there behaves as no size at all. */
    function dynamicSizeGroup(tag: string, inlineStyle: InlineKt, s: ResolvedElementStyle, layout: Layout, input: SizeInput): string {
      const { dims, ctx, scope, stretchW, stretchH } = layout;
      const { root, densityExpr } = input;
      const parentIsRow = ctx.isRow;
      const args: string[] = [];
      if (inlineStyle.width && !scope.overlaps.h && !(scope.mainHandledByParent && parentIsRow)) {
        args.push(`width = { (${inlineStyle.width.kt}).toDouble() }`);
        if (inlineStyle.width.unit === "%") {
          args.push("widthPercent = true");
          if (ctx.basisWExpr) args.push(`basisW = ${ctx.basisWExpr}`);
          if (densityExpr && parentIsRow) args.push("floorW = true");
        }
        if (dims.resolvedWExpr) args.push(`fallbackWidth = ${dims.resolvedWExpr}`);
        if (dims.effMinWExpr) args.push(`minWidth = ${dims.effMinWExpr}`);
        if (dims.effMaxWExpr) args.push(`maxWidth = ${dims.effMaxWExpr}`);
        if (dims.edgeHExpr !== "0.0") args.push(`edgeW = ${dims.edgeHExpr}`);
        const autoFillW = stretchW === true || (scope.crossStretchViaModifier && !parentIsRow) ||
          (root && s.width === null && s.display !== "inline-flex" && s.display !== "inline-block" && tag !== "Text");
        if (autoFillW) args.push("fillWidthWhenAuto = true");
      }
      if (inlineStyle.height && !scope.overlaps.v && !(scope.mainHandledByParent && !parentIsRow)) {
        args.push(`height = { (${inlineStyle.height.kt}).toDouble() }`);
        if (inlineStyle.height.unit === "%") {
          args.push("heightPercent = true");
          if (ctx.basisHExpr) args.push(`basisH = ${ctx.basisHExpr}`);
          if (densityExpr && !parentIsRow) args.push("floorH = true");
        }
        if (dims.resolvedHExpr) args.push(`fallbackHeight = ${dims.resolvedHExpr}`);
        if (dims.effMinHExpr) args.push(`minHeight = ${dims.effMinHExpr}`);
        if (dims.effMaxHExpr) args.push(`maxHeight = ${dims.effMaxHExpr}`);
        if (dims.edgeVExpr !== "0.0") args.push(`edgeH = ${dims.edgeVExpr}`);
        const autoFillH = stretchH === true || (scope.crossStretchViaModifier && parentIsRow);
        if (autoFillH) args.push("fillHeightWhenAuto = true");
      }
      if (args.length && s.boxSizing === "content-box") args.push("contentBox = true");
      return args.length ? `.kilnDynamicSize(${args.join(", ")})` : "";
    }

    function heightGroup(s: ResolvedElementStyle, layout: Layout, input: SizeInput): string {
      const { dims, ctx, scope, stretchH } = layout;
      const { densityExpr, opts, role } = input;
      const parentIsRow = ctx.isRow;
      if (scope.overlaps.v) return "";
      if (scope.mainHandledByParent && !parentIsRow) return "";
      const fromBasis = !parentIsRow && s.basis !== null && role !== "root";
      if (fromBasis && dims.zeroBasis) return "";
      const hForMain = fromBasis ? dims.resolvedBasisExpr : dims.resolvedHExpr;
      if (hForMain !== null && (role !== "caller" || fromBasis || s.height?.percent != null)) {
        const running = fromBasis ? dims.running.basis : dims.running.height;
        if (running) return `.kilnRunningHeight(${running})`;
        const useFloor = densityExpr && !parentIsRow && ((s.basis?.percent != null) || (s.height?.percent != null));
        if (hForMain.includes(".kiln")) {
          return useFloor
            ? `.let { __m -> (${hForMain})?.let { __m.height(kilnFloorPxDp(it, ${densityExpr})) } ?: __m }`
            : `.let { __m -> (${hForMain})?.let { __m.height(it.dp) } ?: __m }`;
        }
        return useFloor ? `.height(kilnFloorPxDp(${hForMain}, ${densityExpr}))` : `.height((${hForMain}).dp)`;
      }
      if (opts.absRatioHExpr) {
        return `.let { __m -> ${opts.absRatioHExpr}?.let { __m.height(it.dp) } ?: if (${String(stretchH)}) __m.fillMaxHeight() else __m }`;
      }
      if (stretchH === true) {
        return scope.outerMod.includes(".matchParentSize()") || scope.outerMod.includes(".fillMaxHeight()") ? "" : ".fillMaxHeight()";
      }
      if (typeof stretchH === "string") return `.let { __m -> if (${stretchH}) __m.fillMaxHeight() else __m }`;
      if (scope.crossStretchViaModifier && parentIsRow) {
        const bounds = dims.effMinHExpr || dims.effMaxHExpr
          ? `.heightIn(min = ${boundDp(dims.effMinHExpr)}, max = ${boundDp(dims.effMaxHExpr)})`
          : "";
        return `${bounds}.fillMaxHeight()`;
      }
      return "";
    }

    function minMaxGroup(_: ResolvedElementStyle, { dims }: Layout): string {
      let mod = "";
      if (dims.effMinWExpr || dims.effMaxWExpr) {
        const mnDp = dims.effMinWExpr ? `(${dims.effMinWExpr})?.dp ?: Dp.Unspecified` : "Dp.Unspecified";
        const mxDp = dims.effMaxWExpr ? `(${dims.effMaxWExpr})?.dp ?: Dp.Unspecified` : "Dp.Unspecified";
        mod += `.widthIn(min = ${mnDp}, max = ${mxDp})`;
      }
      if (dims.effMinHExpr || dims.effMaxHExpr) {
        const mnDp = dims.effMinHExpr ? `(${dims.effMinHExpr})?.dp ?: Dp.Unspecified` : "Dp.Unspecified";
        const mxDp = dims.effMaxHExpr ? `(${dims.effMaxHExpr})?.dp ?: Dp.Unspecified` : "Dp.Unspecified";
        mod += `.heightIn(min = ${mnDp}, max = ${mxDp})`;
      }
      return mod;
    }

    /**
     * One viewport read per composable; each condition is a derived boolean, so that a resize
     * recomposes only when it crosses a threshold.
     */
    function declareMedia(conditions: MediaCondition[], indent: string) {
      let viewport: string | undefined;
      mediaReduced = undefined;
      for (const media of conditions) {
        const name = next("__kiln_m_");
        if (media.feature === "prefers-reduced-motion") {
          if (!mediaReduced) {
            mediaReduced = next("__kiln_red_");
            line(indent, `val ${mediaReduced} = LocalKilnReducedMotion.current`);
          }
          line(indent, `val ${name} = ${media.value === "reduce" ? mediaReduced : `!${mediaReduced}`}`);
        } else {
          if (!viewport) {
            viewport = next("__kiln_vp_");
            line(indent, `val ${viewport} = rememberKilnViewport()`);
          }
          const side = media.feature.endsWith("width") ? "width" : "height";
          const comparison = media.feature.startsWith("min-") ? ">=" : "<=";
          line(indent, `val ${name} by remember(${viewport}) { derivedStateOf { ${viewport}.${side} ${comparison} ${ktDouble(Number.parseFloat(media.value))} } }`);
        }
        mediaKt.set(mediaAxisId(media), name);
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

    /** Arguments for `scroll-snap-type`, `scroll-padding` and `scroll-behavior` of a scrolling element; none when unset. */
    function scrollSnapArgs(variants: StyleVariants, typeName: string, paddingName: string): string[] {
      const type = (s: ResolvedElementStyle) => {
        const value = s.raw["scroll-snap-type"];
        return value === "x mandatory" || value === "y mandatory" ? `"${value}"` : null;
      };
      const padding = (s: ResolvedElementStyle) => {
        const side = (name: string) => parseLength(s.raw[`scroll-padding-${name}`])?.dp ?? 0;
        const [left, top, right, bottom] = [side("left"), side("top"), side("right"), side("bottom")];
        if (!left && !top && !right && !bottom) return null;
        return hoist("scrollPad", `PaddingValues.Absolute(left = ${ktDp(left)}, top = ${ktDp(top)}, right = ${ktDp(right)}, bottom = ${ktDp(bottom)})`);
      };
      const optional = (name: string, value: (s: ResolvedElementStyle) => string | null, fallback: string) =>
        variants.every(s => value(s) === null)
          ? [] : [`${name} = ${variants.expr(s => value(s) ?? fallback)}`];
      const smooth = (s: ResolvedElementStyle) => s.raw["scroll-behavior"] === "smooth" ? "true" : null;
      return [...optional(typeName, type, "null"), ...optional(paddingName, padding, "PaddingValues(0.dp)"),
        ...optional("smoothScroll", smooth, "false")];
    }

    /** `KilnVirtualList` call: the element's size and paint are in `modifier`. */
    function emitVirtualList(
      node: Tag,
      variants: StyleVariants,
      indent: string,
      modifier: string,
      scrollport: string,
      ctxOf: (s: ResolvedElementStyle, world: World) => ParentLayoutContext,
      widthOf: (s: ResolvedElementStyle, world: World) => string | null,
    ) {
      const dirAttr = node.attributes.direction;
      const isHoriz = dirAttr?.kind === "value" && dirAttr.expression.kind === "stringLiteral" && dirAttr.expression.value === "horizontal";
      const spacing = (s: ResolvedElementStyle) => {
        const animated = s.dyn?.[isHoriz ? "column-gap" : "row-gap"];
        const gap = isHoriz ? s.columnGap : s.rowGap;
        return animated ? `(${animated}).dp` : gap !== 0 ? ktDp(gap) : null;
      };
      const padding = (s: ResolvedElementStyle, world: World) => {
        if (isAllZeroEdges(s.padding)) return null;
        const ctx = ctxOf(s, world);
        const side = (index: number) => {
          const length = s.padding[index];
          if (length.percent === null) return ktLenDp(length);
          const resolved = ktResolveLenDouble(length, ctx.basisWExpr);
          return resolved === null ? ktLenDp({ ...length, percent: null }) : `((${resolved}) ?: 0.0).dp`;
        };
        const value = `PaddingValues(start = ${side(3)}, top = ${side(0)}, end = ${side(1)}, bottom = ${side(2)})`;
        return hoist("pad", value);
      };
      const optional = (name: string, value: (s: ResolvedElementStyle, world: World) => string | null, fallback: string) =>
        variants.every((s, world) => value(s, world) === null)
          ? [] : [`${name} = ${variants.expr((s, world) => value(s, world) ?? fallback)}`];

      line(indent, "KilnScope {", node.span);
      const pad = indent + "    ";
      const itemsExpr = readAttr(node, "items", "emptyList<Nothing>()", pad);
      const keyMode = forKeyMode(node.attributes.keyed);
      const keyedExpr = keyMode.kind === "selector"
        ? evalExpr(keyMode.expression, pad, listSelectorType(node.attributes.items))
        : "{ __item: Any? -> kilnUiIdentity(__item) }";
      const args: string[] = [
        `items = ${itemsExpr}`,
        `keyed = ${keyedExpr}`,
      ];
      let itemSizeArg: string | null = null;
      for (const k of ["contentType", "direction", "itemSize", "estimatedItemSize", "overscan", "prefetch", "anchorKey", "onAnchorChange", "onReachEnd", "onVisibleKeys", "id"]) {
        if (!node.attributes[k]) continue;
        const value = HANDLERS[k] ? readHandler(node, k, pad) : readAttr(node, k, "null", pad);
        if (k === "itemSize") itemSizeArg = value;
        args.push(`${k} = ${value}`);
      }
      if (modifier !== "Modifier") args.push(`modifier = ${modifier}`);
      args.push(`scrollport = ${scrollport}`);
      args.push(...optional("contentPadding", padding, "PaddingValues(0.dp)"));
      args.push(...optional("itemSpacing", spacing, "0.dp"));
      args.push(...scrollSnapArgs(variants, "scrollSnapType", "scrollPadding"));

      const fbAttr = node.attributes.fallback;
      line(pad, "KilnVirtualList(", node.span);
      for (const a of args) line(pad + "    ", `${a},`);
      if (fbAttr) {
        line(pad + "    ", "fallback = {");
        if (fbAttr.kind === "node") emitNode(fbAttr.node, pad + "        ", defaultRootContext());
        else if (fbAttr.kind === "value") {
          const e = evalExpr(fbAttr.expression, pad + "        ");
          line(pad + "        ", looseText(`kilnTextValue(${e})`));
        }
        line(pad + "    ", "},");
      }
      line(pad, ") { __item, __index ->");
      // With `itemSize` the box of an item along the list is given: percentages of its root count from
      // it, and a root which is longer overflows it, as in the DOM list.
      const itemCtx: Ctx = {
        ...defaultRootContext(),
        ...listItemExtent(node, isHoriz, itemSizeArg),
      };
      // KILN-76: across a vertical list an item has the width of its content box. Where that is known
      // without measuring and nothing can flex it, the item does not ask for it again.
      if (!isHoriz && variants.every((s, world) => widthOf(s, world) !== null)) {
        itemCtx.basisWExpr = variants.expr((s, world) => widthOf(s, world)!);
        itemCtx.exactW = true;
      }
      // Across the list, the room of an item is the content box of the list, when every variant
      // gives the same one: a root which fits it needs nothing.
      if (itemCtx.listItem) {
        const room = (s: ResolvedElementStyle) => {
          const sides: (0 | 1 | 2 | 3)[] = isHoriz ? [0, 2] : [3, 1];
          const lengths = [isHoriz ? s.height : s.width, ...sides.map(i => s.padding[i])];
          if (lengths.some(length => length === null || length.percent !== null || length.dyn)) return null;
          return Math.max(0, lengths[0]!.dp - sides.reduce<number>((sum, i) => sum + s.padding[i].dp + s.borderWidths[i], 0));
        };
        const first = room(variants.styleAt(0));
        if (first !== null && variants.every(s => room(s) === first)) {
          if (isHoriz) itemCtx.staticH = first;
          else itemCtx.staticW = first;
        }
      }
      const cb = node.children.length === 1 && node.children[0].kind === "callback" ? node.children[0] : undefined;
      if (cb) {
        cb.parameters.forEach((param, idx) => line(pad + "    ", `val ${uName(param.name)} = ${idx === 0 ? "__item" : "__index"}`, param.span));
        runSetup(cb.setup, pad + "    ");
        emitNode(cb.body, pad + "    ", itemCtx);
      } else {
        for (const ch of node.children) emitNode(ch, pad + "    ", itemCtx);
      }
      line(pad, "}");
      line(indent, "}");
    }

    // === Emit All Components in Module ===
    for (const component of module.components) {
      const name = safeIdentifier(component.name);
      const meta = compMeta.get(`${module.file}::${component.name}`)!;
      const paramList = (includeModifier: boolean) => {
        const ps = component.props.map(prop => {
          const pName = includeModifier ? uName(prop.name) : ktIdent(prop.name);
          if (prop.name === "children") return `${pName}: @Composable () -> Unit = {}`;
          const type = writer.type(prop.type);
          // KILN-17: `Ui_X` takes properties as read functions, so the signal is read in the
          // component's own scope and only the readers recompose. Handlers stay values.
          if (includeModifier && !isFunctionProp(prop.type)) {
            const ret = prop.optional ? ktNullableType(type, prop.type) : type;
            return `${pName}: () -> ${ret}${prop.optional ? " = { null }" : ""}`;
          }
          const nullable = prop.optional ? ktNullableType(type, prop.type) : type;
          return `${pName}: ${nullable}${prop.optional ? " = null" : ""}`;
        });
        if (includeModifier) ps.push("modifier: Modifier = Modifier");
        if (includeModifier && meta.needsParent) {
          const sizes = [meta.inline?.width, meta.inline?.height].flatMap(size => size ? [", () -> Double"] : [])
            .concat(meta.motion.map(({ state }) => `, ${state ? RUNNING_STATE : "Double"}`));
          ps.push(`__kilnParent: ((Int${sizes.join("")}) -> Modifier)? = null`);
        }
        if (includeModifier) {
          for (const axis of rootWraps(meta, modules, css, compMeta)) {
            ps.push(`${forcedParam(axis)}: ${meta.needsParent ? "(Int) -> Boolean = { false }" : "Boolean = false"}`);
          }
        }
        return ps.join(", ");
      };

      if (component.exported) {
        line("", "@Composable");
        line("", `fun Screen_${name}(${paramList(false)}) {`);
        // KILN-17: public parameters stay values; `Ui_X` receives read functions over them.
        const passArgs: string[] = [];
        for (const prop of component.props) {
          const pId = ktIdent(prop.name);
          const uId = uName(prop.name);
          if (prop.name === "children" || isFunctionProp(prop.type)) {
            passArgs.push(`${uId} = ${pId}`);
          } else {
            const stId = `__kiln_state_${safeIdentifier(prop.name)}`;
            line("    ", `val ${stId} = app.kiln.runtime.kilnUiSource(${pId})`);
            passArgs.push(`${uId} = ${stId}`);
          }
        }
        const rootWidth = screenRootFills(styles, component);
        if (rootWidth) passArgs.push("modifier = androidx.compose.ui.Modifier.fillMaxWidth()");
        const page = pageVariants(modules, css).has(`${module.file}::${component.name}`) ? "Page_" : "Ui_";
        const hostCall = `app.kiln.runtime.KilnScreenHost { ${page}${name}(${passArgs.join(", ")}) }`;
        if (hasCustomFonts) {
          const fontsPkg = contractsPackage ? `${contractsPackage}.fonts` : "kiln.generated.fonts";
          line("    ", `androidx.compose.runtime.CompositionLocalProvider(app.kiln.runtime.LocalKilnCustomFonts provides ${fontsPkg}.KilnAppFonts) { ${hostCall} }`);
        } else {
          line("    ", hostCall);
        }
        line("", "}");
      }

      const isCalled = calledComponents(modules).has(`${module.file}::${component.name}`);
      const emitFunction = (prefix: string, placement?: RootPlacement) => {
      asScreen = !placement && (prefix === "Page_" || !isCalled);
      const placedParams = placement ? [
        ...Array.from({ length: placement.inputs }, (_, i) => `__kilnIn${i}: Double?`),
        ...(placement.axes.some(axis => axis.kind !== "media") ? ["__kilnCtx: Int"] : []),
      ] : [];
      const receiver = placement ? scopeReceivers[(JSON.parse(placement.rows[0]) as ParentLayoutContext).kind] ?? "" : "";
      line("", "@Composable");
      line("", `internal fun ${receiver}${prefix}${name}(${[paramList(true), ...placedParams].filter(Boolean).join(", ")}) {`,
        component.span);
      for (const prop of component.props) {
        if (prop.name === "children") continue;
        const pId = uName(prop.name);
        if (constants.get(component)?.has(prop.name)) {
          // A handler which no call passes is nothing; a value prop is already its getter.
          line("    ", isFunctionProp(prop.type)
            ? `val ${propGetter(prop.name)}: () -> ${ktNullableType(writer.type(prop.type), prop.type)} = { null }`
            : `val ${propGetter(prop.name)} = ${pId}`);
          continue;
        }
        // KILN-17: the latest read function of the caller is kept, so memo and effect never see a
        // stale one; the getter calls it where the component needs the value.
        line("    ", `val ${propGetter(prop.name)} = ${isFunctionProp(prop.type) ? "kilnHandlerProp" : "kilnProp"}(${pId})`);
      }
      if (component.requires) {
        const contexts = component.requires.map(item => {
          const inUi = item.file.endsWith(".tsx") && !logicFiles.has(item.file);
          return `${item.file.endsWith(".tsx") ? uiPackage(item.file) : kotlinPackageForModule(item.file)}.${inUi ? uName(item.name) : ktValueName(item.name)}`;
        });
        line("    ", `if (!kilnUiHasContexts(${contexts.join(", ")})) return`, component.span);
      }
      mediaKt = new Map();
      const conditions = new Map(mediaConditionsOf(component, styles, compMeta).map(media => [mediaKey(media), media]));
      for (const axis of placement?.axes ?? []) if (axis.media) conditions.set(mediaKey(axis.media), axis.media);
      declareMedia([...conditions.values()], "    ");
      if (componentUsesTimers(component)) {
        line("    ", "val __kiln_timers = rememberKilnTimers()");
      }
      runSetup(component.setup, "    ");
      checks = memoChecks(component, componentOf, readProps);
      const rootMemos = checks.parts.get(component.body);
      if (rootMemos) {
        line("    ", `if (!${memosReady(rootMemos)}) return`, component.span);
        checks.parts.delete(component.body);
      }
      emitting = component;
      windowReaders = windowAccessors(component.setup, windowNames);
      cover = planPaintCover(component.body, { rules: node => rulesOf(styles, node), keyframes });
      coverNames = new Map();
      unframed = new Set();
      // A screen's root is in the page, which is as large as the host gives it, as `html` and `body` of
      // Kiln's styles are as large as the window.
      const pageContext: Ctx = placement ? placedContext(placement, mediaKt) : defaultRootContext();
      const roots = rootTags(component.body).filter(tag => tag.category === "primitive" && tag.name !== "Overlay")
        .map(tag => rulesOf(styles, tag).variants(whereOf(styles, tag)));
      const onWindow = asScreen && roots.some(root => root.any(style => style.position === "absolute"));
      const ofHeight = asScreen && !onWindow && roots.some(root => root.any(style =>
        [style.height, style.minHeight, style.maxHeight].some(length => length?.percent != null)));
      const inPage = ofHeight || asScreen && !onWindow && roots.some(root => root.any(style =>
        [style.width, style.minWidth, style.maxWidth, ...style.padding].some(length => length?.percent != null)));
      // A called component knows the width its percentages of padding are of only from what holds it.
      if (!asScreen && !placement && rootPadsByPercent(styles, component)) {
        const containing = next("__kiln_cb_");
        line("    ", `val ${containing} = LocalKilnContaining.current.width.let { if (it.isNaN()) 0.0 else it }`);
        pageContext.basisWExpr = containing;
      }
      // A root which is one of several things stacks them as blocks.
      const several = inPage && (component.body.kind !== "tag" || component.body.category === "flow");
      let pad = "    ";
      const screens: ReturnType<typeof openMeasured>[] = [];
      if (inPage) {
        const page = openMeasured(pad, ofHeight ? PAGE_OPEN.replace("fillMaxWidth", "fillMaxSize") : PAGE_OPEN);
        screens.push(page);
        pad += "    ";
        page.value(pad, "__kiln_pageW", "kilnPageWidth()");
        pageContext.basisWExpr = "__kiln_pageW";
        pageContext.exactW = true;
        if (ofHeight) {
          page.value(pad, "__kiln_pageH", "if (constraints.hasBoundedHeight) maxHeight.value.toDouble() else null");
          pageContext.basisHExpr = "__kiln_pageH";
        }
        if (several) {
          line(pad, "Column(modifier = Modifier.fillMaxWidth()) {");
          pad += "    ";
          Object.assign(pageContext, { kind: "column", isRow: false, alignItems: "stretch" });
        }
      }
      if (onWindow) {
        const window = openMeasured(pad, "BoxWithConstraints(modifier = Modifier.fillMaxSize().kilnSubcomposed()) {");
        screens.push(window);
        pad += "    ";
        window.value(pad, "__kiln_winW", "maxWidth.value.toDouble()");
        window.value(pad, "__kiln_winH", "maxHeight.value.toDouble()");
        Object.assign(pageContext, { kind: "box", basisWExpr: "__kiln_winW", exactW: true, basisHExpr: "__kiln_winH" });
      }
      emitNode(component.body, pad, pageContext, {
        isComponentRoot: !onWindow && !several && !placement,
        needsParent: meta.needsParent,
        callerMotion: meta.motion,
        ownsZIndex: meta.ownsZIndex,
      });
      while (pad.length > 4) {
        pad = pad.slice(4);
        const screen = screens.find(found => found.indent === pad);
        if (screen) screen.close();
        else line(pad, "}");
      }
      line("", "}");
      };
      emitFunction("Ui_");
      if (pageVariants(modules, css).has(`${module.file}::${component.name}`)) emitFunction("Page_");
      for (const placement of placements.get(`${module.file}::${component.name}`)?.values() ?? []) {
        emitFunction(`Ui${placement.id}_`, placement);
      }
    }

    // Emit hoisted file-level constants (valid anywhere at file scope in Kotlin; initialized in <clinit>)
    if (hoistedDecls.length > 0) {
      line("", "");
      for (const decl of hoistedDecls) line("", decl);
    }
  };

  // KILN-41/2: все импорты из логических и .tsx-модулей уже добавлены выше с префиксом `u_` для значений,
  // чтобы ни одно имя пользователя не пересекалось с Compose.
  const kt = emitKotlinModule(module.logic, {
    packageName, fileName, fragments: { imports, render }, importPackage: uiPackage,
    skipImportFiles: logicFiles, userIdentPrefix: "u_", userImportedNames: importedUserNames,
  });
  const path = `compose/${packageName.slice("kiln.generated.".length).replaceAll(".", "/")}/${fileName}`;
  outputs.set(path, kt.code);
  outputs.set(`${path}.map.json`, serialize(kt.sourceMap));
}
