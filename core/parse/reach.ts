/*
 * KFOC0005: a control on a screen with a `FocusGroup` which no group can list, so the arrows never reach it.
 * A warning is given only when this is certain; every doubt is silence.
 *
 * A screen is a route component or a component which no other component uses as a tag. Its tree is walked
 * through components and their children. An element is judged over all the screens it is on: one screen
 * where it is (or may be) listed silences it, and a screen without groups says nothing about it.
 * When a component takes the `id` from its properties, the call which has to give it is judged instead.
 */
import { SymbolFlags, type Checker } from "tsrs/sync";
import * as ast from "tsrs/ast";
import { htmlTags } from "../ir/index.ts";
import type { CssIr } from "../style/index.ts";
import { declaredName } from "./routes.ts";
import type { UiModule } from "./ui.ts";
import { elementStyles, forEachPrimitive, type Diagnostic } from "./index.ts";

export interface ReachComponent {
  /** Name of the module, as in diagnostics. */
  file: string;
  name: string;
  declaration: ast.FunctionDeclaration | ast.ArrowFunction | ast.FunctionExpression;
}

/** An element which some screen cannot reach; `chains` holds its ancestors and itself on each such screen. */
export interface ReachCandidate {
  diagnostic: Diagnostic;
  chains: string[][];
}

/** What a condition says about the device: `tv` and `notTv` name the mode for which it is true. */
type Verdict = "true" | "false" | "tv" | "notTv" | "device" | undefined;

const deviceCalls = new Set(["usePlatform", "useTvMode", "useWindowClass"]);
const flow = new Set(["Show", "Switch", "Match", "For", "Loading", "Errored"]);

interface Slot { nodes: readonly ast.Node[]; context: Context }
interface Context {
  /** Nothing here is reported: another device, never shown, or not understood. */
  silent: boolean;
  chain: string[];
  component: ReachComponent;
  slot?: Slot;
  /** Where this instance of the component is used; a screen has no such place, its properties are not known. */
  call?: { tag: ast.JsxOpeningLikeElement; context: Context };
  stack: readonly ReachComponent[];
}

interface Screen {
  groups: boolean;
  /** A `targets` which the build cannot list. */
  open: boolean;
  listed: Set<string>;
  controls: { key: string; id: string | undefined; chain: string[]; report: () => Diagnostic }[];
}

export function findUnreachable(
  checker: Checker, components: readonly ReachComponent[], routes: readonly { file: string; name: string }[],
  /** Whether the declaration is of the Kiln API. */
  isKiln: (declaration: ast.Node) => boolean,
): ReachCandidate[] {
  const keyOf = (node: ast.Node) => `${node.getSourceFile().fileName}:${node.pos}`;
  const byKey = new Map(components.map(component => [keyOf(component.declaration), component]));

  // The checker answers over IPC, and one node is asked about on every screen which shows it.
  const cached = <T>(read: (node: ast.Node) => T) => {
    const known = new Map<ast.Node, T>();
    return (node: ast.Node): T => {
      if (!known.has(node)) known.set(node, read(node));
      return known.get(node)!;
    };
  };
  const symbolOf = cached(node => {
    const raw = ast.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
      ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
    return raw && (raw.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(raw) : raw);
  });
  const declarationOf = cached(node => symbolOf(node)?.declarations[0]?.resolve());
  /** The name under which the Kiln API exports what the expression refers to. */
  const kilnName = (node: ast.Node): string | undefined => {
    const symbol = symbolOf(node);
    const declaration = symbol?.declarations[0]?.resolve();
    return declaration && isKiln(declaration) ? symbol!.name : undefined;
  };
  const componentOf = (tag: ast.JsxOpeningLikeElement): ReachComponent | undefined => {
    let declaration: ast.Node | undefined = declarationOf(tag.tagName);
    if (declaration && ast.isVariableDeclaration(declaration)) declaration = declaration.initializer;
    if (declaration && ast.isExportAssignment(declaration)) declaration = declaration.expression;
    while (declaration && ast.isParenthesizedExpression(declaration)) declaration = declaration.expression;
    return declaration && byKey.get(keyOf(declaration));
  };
  const openingOf = (node: ast.Node): ast.JsxOpeningLikeElement | undefined =>
    ast.isJsxElement(node) ? node.openingElement : ast.isJsxSelfClosingElement(node) ? node : undefined;
  const attributeOf = (tag: ast.JsxOpeningLikeElement, name: string) =>
    tag.attributes.properties.find((item): item is ast.JsxAttribute =>
      ast.isJsxAttribute(item) && item.name.getText() === name);
  const written = (attribute: ast.JsxAttribute | undefined): ast.Expression | undefined => {
    const value = attribute?.initializer;
    return value && ast.isJsxExpression(value) ? value.expression : value as ast.Expression | undefined;
  };
  const hasSpread = (tag: ast.JsxOpeningLikeElement) => tag.attributes.properties.some(item => !ast.isJsxAttribute(item));

  /** Every value a component is given by a property, over all the places which use it. */
  const given = new Map<ReachComponent, Map<string, ast.Expression[]>>();
  const used = new Set<ReachComponent>();
  for (const component of components) {
    const visit = (node: ast.Node): void => {
      const tag = openingOf(node);
      const target = tag && componentOf(tag);
      if (target) {
        if (target !== component) used.add(target);
        const properties = given.get(target) ?? new Map<string, ast.Expression[]>();
        given.set(target, properties);
        for (const item of tag.attributes.properties) {
          if (!ast.isJsxAttribute(item)) continue;
          const value = written(item);
          const name = item.name.getText();
          if (value) properties.set(name, [...properties.get(name) ?? [], value]);
        }
      }
      node.forEachChild(visit);
    };
    visit(component.declaration);
  }

  /** The literal behind an expression: through parentheses, casts and `const` names. */
  const literal = (node: ast.Expression, seen = new Set<ast.Node>()): ast.Expression => {
    while (ast.isParenthesizedExpression(node) || ast.isAsExpression(node) || ast.isSatisfiesExpression(node) ||
        ast.isNonNullExpression(node)) node = node.expression;
    if (!ast.isIdentifier(node)) return node;
    const declaration = declarationOf(node);
    if (!declaration || seen.has(declaration) || !ast.isVariableDeclaration(declaration) || !declaration.initializer ||
        !(declaration.parent.flags & ast.NodeFlags.Const)) return node;
    seen.add(declaration);
    return literal(declaration.initializer, seen);
  };
  const text = (node: ast.Expression): string | undefined => {
    const value = literal(node);
    return ast.isStringLiteral(value) || ast.isNoSubstitutionTemplateLiteral(value) ? value.text : undefined;
  };
  /** Adds the ids `targets` can hold; false when they cannot be listed. */
  const listTargets = (node: ast.Expression, out: Set<string>): boolean => {
    while (ast.isParenthesizedExpression(node) || ast.isSatisfiesExpression(node)) node = node.expression;
    // Only `as const` keeps a named array from being changed after it is written.
    if (ast.isIdentifier(node)) {
      const declaration = declarationOf(node);
      const value = declaration && ast.isVariableDeclaration(declaration) && declaration.initializer;
      if (!value || !ast.isAsExpression(value) || value.type.getText() !== "const") return false;
      node = value.expression;
    } else if (ast.isAsExpression(node)) node = node.expression;
    if (ast.isConditionalExpression(node)) return listTargets(node.whenTrue, out) && listTargets(node.whenFalse, out);
    if (!ast.isArrayLiteralExpression(node)) return false;
    return node.elements.every(element => {
      if (ast.isSpreadElement(element)) return listTargets(element.expression, out);
      const value = text(element);
      if (value !== undefined) out.add(value);
      return value !== undefined;
    });
  };

  /** Whether the value may differ between devices: it comes from the platform, TV mode or window class. */
  const fromDevice = cached((root: ast.Node): boolean => {
    const seen = new Set<object>();
    const depends = (node: ast.Node): boolean => {
      if (seen.has(node)) return false;
      seen.add(node);
      if (ast.isIdentifier(node)) {
        if (deviceCalls.has(kilnName(node) ?? "")) return true;
        const declaration = declarationOf(node);
        if (!declaration || declaration.getSourceFile().isDeclarationFile) return false;
        if (ast.isVariableDeclaration(declaration)) return Boolean(declaration.initializer && depends(declaration.initializer));
        if (ast.isBindingElement(declaration)) {
          let owner: ast.Node = declaration;
          while (owner && !ast.isVariableDeclaration(owner)) owner = owner.parent;
          return Boolean(owner && depends(owner));
        }
        if (ast.isFunctionDeclaration(declaration)) return Boolean(declaration.body && depends(declaration.body));
        if (ast.isParameterDeclaration(declaration)) {
          const component = byKey.get(keyOf(declaration.parent));
          if (!component) return false;
          const properties = given.get(component);
          const read = ast.isPropertyAccessExpression(node.parent) && node.parent.expression === node
            ? node.parent.name.text : undefined;
          const values = read === undefined ? [...properties?.values() ?? []].flat() : properties?.get(read) ?? [];
          return values.some(depends);
        }
        return false;
      }
      let found = false;
      node.forEachChild(child => { if (!found) found = depends(child); });
      return found;
    };
    return depends(root);
  });
  const isTvRead = (node: ast.Expression): boolean => {
    if (!ast.isCallExpression(node) || node.arguments.length) return false;
    let accessor: ast.Expression = node.expression;
    if (ast.isIdentifier(accessor)) {
      const declaration = declarationOf(accessor);
      if (!declaration || !ast.isVariableDeclaration(declaration) || !declaration.initializer) return false;
      accessor = declaration.initializer;
    }
    return ast.isCallExpression(accessor) && kilnName(accessor.expression) === "useTvMode";
  };
  /** The property of the current component which the expression reads. */
  const propertyRead = (node: ast.Expression, component: ReachComponent): string | undefined => {
    if (!ast.isPropertyAccessExpression(node) || !ast.isIdentifier(node.expression)) return;
    const declaration = declarationOf(node.expression);
    return declaration && ast.isParameterDeclaration(declaration) &&
      keyOf(declaration.parent) === keyOf(component.declaration) ? node.name.text : undefined;
  };
  /**
   * The expression behind a read of an accessor: `const open = () => …` or `createMemo(() => …)` whose
   * function only returns a value. Anything else is returned as it is.
   */
  const unfold = (node: ast.Expression): ast.Expression => {
    const seen = new Set<ast.Node>();
    for (let out = literal(node); ;) {
      if (!ast.isCallExpression(out) || out.arguments.length || !ast.isIdentifier(out.expression)) return out;
      const declaration = declarationOf(out.expression);
      if (!declaration || seen.has(declaration) || !ast.isVariableDeclaration(declaration)) return out;
      seen.add(declaration);
      let made = declaration.initializer;
      if (made && ast.isCallExpression(made) && kilnName(made.expression) === "createMemo") made = made.arguments[0];
      if (!made || !ast.isArrowFunction(made) || made.parameters.length) return out;
      let body: ast.Node | undefined = made.body;
      if (ast.isBlock(body)) {
        const only = body.statements.length === 1 ? body.statements[0] : undefined;
        body = only && ast.isReturnStatement(only) ? only.expression : undefined;
      }
      if (!body) return out;
      out = literal(body as ast.Expression);
    }
  };
  /**
   * Whether an expression the build cannot work out reads a property which this place of the screen
   * fixes (not given, or a constant): its outcome may be fixed too.
   */
  const readsFixed = (root: ast.Node, context: Context): boolean => {
    const seen = new Set<ast.Node>();
    const reads = (node: ast.Node): boolean => {
      if (ast.isPropertyAccessExpression(node) && propertyRead(node, context.component) !== undefined) {
        return known(node, context) !== undefined;
      }
      // A local function reads what its body reads.
      if (ast.isIdentifier(node)) {
        const declaration = declarationOf(node);
        if (!declaration || seen.has(declaration) || declaration.getSourceFile().isDeclarationFile) return false;
        seen.add(declaration);
        if (ast.isVariableDeclaration(declaration)) return Boolean(declaration.initializer && reads(declaration.initializer));
        return ast.isFunctionDeclaration(declaration) && Boolean(declaration.body && reads(declaration.body));
      }
      let found = false;
      node.forEachChild(child => { if (!found) found = reads(child); });
      return found;
    };
    return reads(root);
  };
  /** A value which the build knows at this place of the screen; a property which is not given is `undefined`. */
  const known = (node: ast.Expression, context: Context): { value: string | boolean | null | undefined } | undefined => {
    const out = unfold(node);
    if (ast.isStringLiteral(out) || ast.isNoSubstitutionTemplateLiteral(out)) return { value: out.text };
    if (out.kind === ast.SyntaxKind.TrueKeyword) return { value: true };
    if (out.kind === ast.SyntaxKind.FalseKeyword) return { value: false };
    if (out.kind === ast.SyntaxKind.NullKeyword) return { value: null };
    if (ast.isIdentifier(out) && out.text === "undefined") return { value: undefined };
    if (ast.isBinaryExpression(out) && out.operatorToken.kind === ast.SyntaxKind.QuestionQuestionToken) {
      const left = known(out.left, context);
      return left && (left.value ?? undefined) === undefined ? known(out.right, context) : left;
    }
    if (ast.isConditionalExpression(out)) {
      const test = known(out.condition, context);
      return test && known(test.value ? out.whenTrue : out.whenFalse, context);
    }
    const name = propertyRead(out, context.component);
    const call = context.call;
    if (name === undefined || name === "children" || !call || hasSpread(call.tag)) return;
    const attribute = attributeOf(call.tag, name);
    if (!attribute) return { value: undefined };
    if (!attribute.initializer) return { value: true };
    const value = written(attribute);
    return value && known(value, call.context);
  };
  /** A read of `merge()` or `omit()` of the properties: a default there may hide the element for good. */
  const fromProjection = (node: ast.Expression): boolean => {
    if (ast.isPropertyAccessExpression(node)) node = node.expression;
    else return false;
    const declaration = ast.isIdentifier(node) ? declarationOf(node) : undefined;
    const value = declaration && ast.isVariableDeclaration(declaration) ? declaration.initializer : undefined;
    return Boolean(value && ast.isCallExpression(value) && ["merge", "omit"].includes(kilnName(value.expression) ?? ""));
  };
  /**
   * An `id` which a component takes from its properties, as it is known on this screen: followed up the
   * calls to the one which gives it. Nothing is returned when it is not certain.
   */
  const passed = (node: ast.Expression, context: Context) => {
    let expression = node;
    for (let current = context; ;) {
      const property = propertyRead(literal(expression), current.component);
      const call = current.call;
      if (property === undefined || property === "children" || !call || hasSpread(call.tag)) return;
      const at = { tag: call.tag, context: call.context, property };
      const attribute = attributeOf(call.tag, property);
      if (!attribute) return { ...at, id: undefined };
      const given = written(attribute);
      if (!given) return;
      // A value from a property further up is named at the call which writes it.
      if (propertyRead(literal(given), call.context.component) === undefined) {
        const value = literal(given);
        const none = value.kind === ast.SyntaxKind.NullKeyword || ast.isIdentifier(value) && value.text === "undefined";
        const id = text(given);
        return id === undefined && !none ? undefined : { ...at, id };
      }
      expression = given;
      current = call.context;
    }
  };
  const opposite: Record<string, Verdict> = { true: "false", false: "true", tv: "notTv", notTv: "tv", device: "device" };
  const judge = (node: ast.Expression, context: Context): Verdict => {
    const value = unfold(node);
    const constant = known(value, context);
    if (constant) return constant.value ? "true" : "false";
    if (ast.isPrefixUnaryExpression(value) && value.operator === ast.SyntaxKind.ExclamationToken) {
      const inner = judge(value.operand, context);
      return inner && opposite[inner];
    }
    if (ast.isBinaryExpression(value)) {
      const equal = value.operatorToken.kind === ast.SyntaxKind.EqualsEqualsEqualsToken;
      if (equal || value.operatorToken.kind === ast.SyntaxKind.ExclamationEqualsEqualsToken) {
        const left = known(value.left, context), right = known(value.right, context);
        if (left && right) return (left.value === right.value) === equal ? "true" : "false";
      }
      const and = value.operatorToken.kind === ast.SyntaxKind.AmpersandAmpersandToken;
      if (and || value.operatorToken.kind === ast.SyntaxKind.BarBarToken) {
        const sides = [judge(value.left, context), judge(value.right, context)];
        if (sides.includes(and ? "false" : "true")) return and ? "false" : "true";
        if (and && sides.includes("notTv")) return "notTv";
        if (and && sides.includes("tv")) return "tv";
        if (sides.every(side => side === (and ? "true" : "false"))) return and ? "true" : "false";
        return sides.some(side => side === "device" || side === "tv" || side === "notTv") ? "device" : undefined;
      }
    }
    if (isTvRead(value)) return "tv";
    // "device" stands for every condition which is not understood: both of its branches are left out.
    return fromDevice(value) || fromProjection(value) || readsFixed(value, context) ? "device" : undefined;
  };
  /** Whether the branch of a condition is left out: `yes` is the branch of a true condition. */
  const leftOut = (verdict: Verdict, yes: boolean) =>
    verdict === "device" || verdict === (yes ? "false" : "true") || verdict === (yes ? "notTv" : "tv");

  /** The words about the control, or about the component call which has to give it the id. */
  const unreachable = (intrinsic: string, id: string | undefined,
    through: { tag: ast.JsxOpeningLikeElement; property: string } | undefined) => {
    const arrows = "the arrows move only to the ids in the targets of a FocusGroup";
    if (!through) {
      return id === undefined ? `this <${intrinsic}>: it has no id, and ${arrows}. Give it an id and add that id to targets`
        : `<${intrinsic} id=${JSON.stringify(id)}>: no FocusGroup of its screen lists this id. Add the id to the targets of a group`;
    }
    const name = through.tag.tagName.getText();
    const { property } = through;
    return id === undefined
      ? `this <${name}>: it passes no ${property} to its <${intrinsic}>, and ${arrows}. Pass ${property} and add that id to targets`
      : `<${name} ${property}=${JSON.stringify(id)}>: no FocusGroup of its screen lists this id, which is the id of its ` +
        `<${intrinsic}>. Add the id to the targets of a group`;
  };

  const screenOf = (root: ReachComponent): Screen => {
    const screen: Screen = { groups: false, open: false, listed: new Set(), controls: [] };
    const hush = (context: Context, silent: boolean): Context => silent ? { ...context, silent: true } : context;

    const branch = (node: ast.Node | undefined, context: Context, verdict: Verdict, yes: boolean) => {
      if (node) walk(node, hush(context, leftOut(verdict, yes)));
    };

    const element = (node: ast.JsxElement | ast.JsxSelfClosingElement, context: Context) => {
      const tag = openingOf(node)!;
      const children = ast.isJsxElement(node) ? [...node.children] : [];
      const intrinsic = ast.isIdentifier(tag.tagName) && /^[a-z]/.test(tag.tagName.text) ? tag.tagName.text : undefined;
      const all = (next: Context) => {
        for (const child of children) walk(child, next);
        for (const item of tag.attributes.properties) if (ast.isJsxAttribute(item)) walk(item, next);
      };
      if (intrinsic) {
        const source = node.getSourceFile();
        const chain = attributeOf(tag, "class") ? [...context.chain, `${context.component.file}:${node.getStart(source)}`] : context.chain;
        const kind = htmlTags[intrinsic];
        if ((kind === "Button" || kind === "Input") && !context.silent && !hasSpread(tag)) {
          const disabled = attributeOf(tag, "disabled");
          const off = disabled && (!disabled.initializer || judge(written(disabled)!, context) === "true");
          const attribute = attributeOf(tag, "id");
          const value = written(attribute);
          let id = value && text(value);
          const through = value && id === undefined ? passed(value, context) : undefined;
          if (through) id = through.id;
          // A computed id may be in any list.
          if (!off && (!attribute || id !== undefined || through)) {
            const at = through ?? { tag, context, property: undefined };
            const file = at.context.component.file;
            const where = at.tag.getSourceFile();
            const start = at.tag.getStart(where);
            const key = `${file}:${start}` + (at.property === undefined ? "" : `:${at.property}`);
            screen.controls.push({ key, id, chain, report: () => {
              const { line, character } = where.getLineAndCharacterOfPosition(start);
              return { code: "KFOC0005", level: "warning", file, line: line + 1, column: character + 1,
                message: `The arrow keys cannot reach ${unreachable(intrinsic, id, through)}.`,
                span: { file, start, end: at.tag.getEnd() } };
            } });
          }
        }
        return all({ ...context, chain });
      }
      const name = kilnName(tag.tagName);
      if (name === "FocusGroup") {
        const targets = attributeOf(tag, "targets");
        if (hasSpread(tag)) screen.groups = screen.open = true;
        // Without `id` or `targets` the group does nothing.
        else if (targets && attributeOf(tag, "id")) {
          screen.groups = true;
          const value = written(targets);
          if (!value || !listTargets(value, screen.listed)) screen.open = true;
        }
        return all(context);
      }
      if (name && flow.has(name)) {
        const fallback = attributeOf(tag, "fallback");
        if (name === "Show" || name === "Match") {
          const when = written(attributeOf(tag, "when"));
          const verdict = when && judge(when, context);
          for (const child of children) branch(child, context, verdict, true);
          return branch(fallback, context, verdict, false);
        }
        if (name === "Switch") {
          // After a `Match` on the device, the rest is what another device shows.
          let rest = context;
          const visit = (child: ast.Node) => {
            if (ast.isJsxText(child)) return;
            const match = openingOf(child);
            walk(child, rest);
            const when = match && written(attributeOf(match, "when"));
            const verdict = when && judge(when, rest);
            if (verdict && verdict !== "false") rest = hush(rest, true);
          };
          children.forEach(visit);
          if (fallback) walk(fallback, rest);
          return;
        }
        const each = written(attributeOf(tag, "each"));
        return all(hush(context, Boolean(each && fromDevice(each))));
      }
      const component = componentOf(tag);
      if (component) {
        // A component inside itself shows every element by its second instance.
        if (context.stack.filter(item => item === component).length >= 2) return;
        const attribute = written(attributeOf(tag, "children"));
        const nodes = children.some(child => !ast.isJsxText(child)) || !attribute ? children : [attribute];
        return walk(component.declaration.body!, { ...context, component, slot: { nodes, context },
          call: { tag, context }, stack: [...context.stack, component] });
      }
      // `VirtualList`, a provider of a context, or a component which the build does not know.
      const each = written(attributeOf(tag, "items"));
      all(hush(context, name === "VirtualList" ? Boolean(each && fromDevice(each)) : !isProvider(tag)));
    };
    const isProvider = (tag: ast.JsxOpeningLikeElement) => {
      const declaration = declarationOf(tag.tagName);
      return Boolean(declaration && ast.isVariableDeclaration(declaration) && declaration.initializer &&
        ast.isCallExpression(declaration.initializer) && kilnName(declaration.initializer.expression) === "createContext");
    };

    function walk(node: ast.Node, context: Context): void {
      if (ast.isJsxElement(node) || ast.isJsxSelfClosingElement(node)) return element(node, context);
      if (ast.isConditionalExpression(node)) {
        const verdict = judge(node.condition, context);
        branch(node.whenTrue, context, verdict, true);
        return branch(node.whenFalse, context, verdict, false);
      }
      if (ast.isBinaryExpression(node)) {
        const operator = node.operatorToken.kind;
        if (operator === ast.SyntaxKind.AmpersandAmpersandToken) return branch(node.right, context, judge(node.left, context), true);
        if (operator === ast.SyntaxKind.BarBarToken) {
          walk(node.left, context);
          return branch(node.right, context, judge(node.left, context), false);
        }
      }
      if (ast.isIfStatement(node)) {
        const verdict = judge(node.expression, context);
        branch(node.thenStatement, context, verdict, true);
        return branch(node.elseStatement, context, verdict, false);
      }
      if (ast.isSwitchStatement(node) && fromDevice(node.expression)) context = hush(context, true);
      // Markup kept under a name is shown wherever the name is, which is not followed.
      if (ast.isVariableDeclaration(node) && node.initializer && (ast.isJsxElement(node.initializer) ||
          ast.isJsxSelfClosingElement(node.initializer) || ast.isJsxFragment(node.initializer))) context = hush(context, true);
      if (ast.isPropertyAccessExpression(node) && node.name.text === "children" && ast.isIdentifier(node.expression)) {
        const declaration = declarationOf(node.expression);
        if (declaration && ast.isParameterDeclaration(declaration) &&
            keyOf(declaration.parent) === keyOf(context.component.declaration)) {
          const slot = context.slot;
          if (!slot) return;
          const inner: Context = { ...slot.context, silent: context.silent || slot.context.silent, chain: context.chain };
          for (const child of slot.nodes) walk(child, inner);
          return;
        }
      }
      node.forEachChild(child => walk(child, context));
    }

    walk(root.declaration.body!, { silent: false, chain: [], component: root, stack: [root] });
    return screen;
  };

  const isRoute = (component: ReachComponent) => {
    const { declaration } = component;
    const own = ast.isFunctionDeclaration(declaration) ? declaration : declaration.parent;
    const name = declaredName(own) ?? component.name;
    return routes.some(route => route.file === component.file && route.name === name);
  };
  const silenced = new Set<string>();
  const found = new Map<string, { report: () => Diagnostic; chains: string[][] }>();
  for (const root of components) {
    if (used.has(root) && !isRoute(root)) continue;
    const screen = screenOf(root);
    if (!screen.groups) continue;
    for (const control of screen.controls) {
      if (control.id !== undefined && (screen.open || screen.listed.has(control.id))) silenced.add(control.key);
      else {
        const entry = found.get(control.key) ?? { report: control.report, chains: [] };
        found.set(control.key, entry);
        entry.chains.push(control.chain);
      }
    }
  }
  return [...found].filter(([key]) => !silenced.has(key))
    .map(([, { report, chains }]) => ({ diagnostic: report(), chains }));
}

/**
 * The warnings of the candidates, without the elements which the CSS never shows: `display: none` on the
 * element or above it, in every state, or decided by a media query (another screen may show it).
 */
export function reachDiagnostics(candidates: readonly ReachCandidate[], views: UiModule[], css: CssIr): Diagnostic[] {
  if (!candidates.length) return [];
  const hidden = new Set<string>();
  forEachPrimitive(views, css, (node, sheets) => {
    const styles = elementStyles(node, css, sheets);
    if (!styles) return;
    if (styles.worlds.every(world => world.declarations.display?.css === "none") ||
        styles.own.some(({ rule }) => rule.media.length && rule.declarations.display) &&
        styles.worlds.some(world => world.declarations.display?.css === "none")) {
      hidden.add(`${node.span.file}:${node.span.start}`);
    }
  });
  return candidates.filter(candidate => candidate.chains.some(chain => !chain.some(key => hidden.has(key))))
    .map(candidate => candidate.diagnostic);
}
