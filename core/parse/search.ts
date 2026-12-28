/**
 * KILN-75: `useSearch<T>()`. The type of the call is checked against the routes from which the call is reached;
 * the routers hold the values, so a page only reads the fields of `T` from the search of its own entry.
 */
import { SymbolFlags, TypeFlags, type Checker, type Type } from "tsrs/sync";
import * as ast from "tsrs/ast";
import { compareText } from "../ir/index.ts";
import type { RouteDefinition, SearchKind } from "./routes.ts";

export interface SearchRead { name: string; kind: SearchKind; optional: boolean; declaration?: ast.Node }

/** The fields of `T`, or why it is not a type of search parameters. */
export function searchFields(checker: Checker, node: ast.TypeNode): SearchRead[] | string {
  const type = checker.getTypeFromTypeNode(node);
  const isObject = (item: Type): boolean => item.isIntersectionType()
    ? item.getTypes().every(isObject) : Boolean(item.flags & TypeFlags.Object);
  if (!isObject(type)) return "it is not an object type";
  if (checker.getIndexInfosOfType(type).length) return "it has an index signature, so its fields are not known";
  if (type.getCallSignatures().length) return "it is a function";
  const fields: SearchRead[] = [];
  for (const property of checker.getPropertiesOfType(type)) {
    const value = checker.getTypeOfSymbolAtLocation(property, node);
    const members = value.isUnionType() ? value.getTypes() : [value];
    const given = members.filter(item => !(item.flags & TypeFlags.Undefined));
    const boolean = given.length > 0 && given.every(item => item.flags & (TypeFlags.Boolean | TypeFlags.BooleanLiteral)) &&
      (given.length === 2 || Boolean(given[0].flags & TypeFlags.Boolean));
    const kind = boolean ? "boolean" : given.length !== 1 ? undefined
      : given[0].flags & TypeFlags.String ? "string" : given[0].flags & TypeFlags.Number ? "number" : undefined;
    if (!kind) {
      return `field ${property.name} is ${checker.typeToString(value)}: an address can give any value of its kind, ` +
        "so a field is a string, a number or a boolean";
    }
    fields.push({ name: property.name, kind, declaration: property.declarations[0]?.resolve(),
      optional: Boolean(property.flags & SymbolFlags.Optional) || given.length !== members.length });
  }
  return fields.length ? fields : "it has no fields";
}

const property = (name: string) => /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);

/** The call which fits these routes: a field is required only when every one of them requires it. */
function suggestion(routes: readonly RouteDefinition[]): string {
  const names = [...new Set(routes.flatMap(route => Object.keys(route.search)))].sort(compareText);
  const fields = names.flatMap(name => {
    const declared = routes.flatMap(route => Object.hasOwn(route.search, name) ? [route.search[name]] : []);
    if (new Set(declared.map(field => field.kind)).size > 1) return [];
    const required = declared.length === routes.length && declared.every(field => !field.optional);
    return [`${property(name)}${required ? "" : "?"}: ${declared[0].kind}`];
  });
  return fields.length ? `Hint: write useSearch<{ ${fields.join("; ")} }>().`
    : `Hint: ${routes.map(route => route.path).join(", ")} declare no search field which can be read here; ` +
      "add it to search in createFileRoute or remove the call.";
}

/** Why `T` does not fit the routes, one sentence per field. */
function mismatches(fields: readonly SearchRead[], routes: readonly RouteDefinition[]): string[] {
  const known = [...new Set(routes.flatMap(route => Object.keys(route.search)))].sort(compareText);
  return fields.flatMap(field => {
    const declaring = routes.filter(route => Object.hasOwn(route.search, field.name));
    if (!declaring.length) {
      return [`No route which reaches this call declares ${field.name} (declared here: ${known.join(", ") || "none"}).`];
    }
    const other = declaring.find(route => route.search[field.name].kind !== field.kind);
    if (other) return [`Field ${field.name} is a ${field.kind} here and a ${other.search[field.name].kind} in ${other.path}.`];
    const absent = !field.optional && routes.find(route =>
      !Object.hasOwn(route.search, field.name) || route.search[field.name].optional);
    return absent ? [`Field ${field.name} is required here, and ${absent.path} may not have it.`] : [];
  });
}

/**
 * The routes of every top-level statement, over the static graph of references: tags, calls, children,
 * values of modules. A function which is used as a value may be rendered anywhere, so it gets no list,
 * as does a statement which no route reaches: both are checked against all routes.
 */
function reachingRoutes(checker: Checker, files: ReadonlyMap<string, ast.SourceFile>,
  roots: ReadonlyMap<string, ast.Node>) {
  const unitOf = (node: ast.Node): ast.Node | undefined => {
    for (let current = node; current.parent; current = current.parent) {
      if (ast.isSourceFile(current.parent)) return current;
      if (ast.isVariableDeclaration(current) && ast.isSourceFile(current.parent.parent.parent)) return current;
    }
  };
  const resolve = (node: ast.Node) => {
    const symbol = ast.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
      ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
    return symbol && (symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol);
  };
  const compiled = new Set([...files.values()].map(source => source.fileName));
  const edges = new Map<ast.Node, Set<ast.Node>>();
  const escaped = new Set<ast.Node>();
  const hasJsx = (node: ast.Node): boolean => ast.isJsxElement(node) || ast.isJsxSelfClosingElement(node) ||
    ast.isJsxFragment(node) || Boolean(node.forEachChild(child => hasJsx(child) || undefined));
  const components = new Map<ast.Node, boolean>();
  const isComponent = (unit: ast.Node) => {
    let found = components.get(unit);
    if (found === undefined) {
      const value = ast.isVariableDeclaration(unit) ? unit.initializer : unit;
      found = Boolean(value && (ast.isFunctionDeclaration(value) || ast.isArrowFunction(value) ||
        ast.isFunctionExpression(value)) && hasJsx(value));
      components.set(unit, found);
    }
    return found;
  };
  /** A use which keeps the place of the component visible: a tag, a call, another name, the route itself. */
  const direct = (node: ast.Node): boolean => {
    let current = node;
    while (ast.isPropertyAccessExpression(current.parent) && current.parent.name === current) current = current.parent;
    const parent = current.parent;
    if ((ast.isJsxOpeningElement(parent) || ast.isJsxSelfClosingElement(parent) || ast.isJsxClosingElement(parent)) &&
        parent.tagName === current) return true;
    if (ast.isCallExpression(parent) && parent.expression === current || ast.isExportAssignment(parent)) return true;
    if (ast.isVariableDeclaration(parent) && parent.initializer === current && ast.isSourceFile(parent.parent.parent.parent)) {
      return true;
    }
    return ast.isPropertyAssignment(parent) && parent.initializer === current && parent.name.getText() === "component" &&
      ast.isCallExpression(parent.parent.parent) && ast.isCallExpression(parent.parent.parent.expression) &&
      parent.parent.parent.expression.expression.getText() === "createFileRoute" ||
      ast.isShorthandPropertyAssignment(parent) && parent.name.getText() === "component";
  };
  for (const source of files.values()) {
    const walk = (node: ast.Node): void => {
      if (ast.isImportDeclaration(node) || ast.isExportDeclaration(node) || ast.isTypeNode(node)) return;
      if (ast.isIdentifier(node)) {
        const declaration = resolve(node)?.declarations[0]?.resolve();
        const target = declaration && compiled.has(declaration.getSourceFile().fileName) ? unitOf(declaration) : undefined;
        const from = target && unitOf(node);
        if (target && from && from !== target) {
          let set = edges.get(from);
          if (!set) edges.set(from, set = new Set());
          set.add(target);
          const own = (declaration as ast.FunctionDeclaration).name === node;
          if (!own && isComponent(target) && !direct(node)) escaped.add(target);
        }
      }
      node.forEachChild(walk);
    };
    walk(source);
  }
  const reached = new Map<ast.Node, Set<string>>();
  const anywhere = new Set<ast.Node>();
  const spread = (start: ast.Node, path: string | undefined) => {
    const queue = [start];
    while (queue.length) {
      const unit = queue.pop()!;
      if (path === undefined) {
        if (anywhere.has(unit)) continue;
        anywhere.add(unit);
      } else {
        let set = reached.get(unit);
        if (!set) reached.set(unit, set = new Set());
        if (set.has(path)) continue;
        set.add(path);
      }
      queue.push(...edges.get(unit) ?? []);
    }
  };
  for (const [path, declaration] of roots) {
    const unit = unitOf(declaration);
    if (unit) spread(unit, path);
  }
  for (const unit of escaped) spread(unit, undefined);
  return (node: ast.Node): ReadonlySet<string> | undefined => {
    const unit = unitOf(node);
    return !unit || anywhere.has(unit) ? undefined : reached.get(unit);
  };
}

export interface SearchProblem { file: string; node: ast.Node; message: string }

export function checkSearch(
  checker: Checker, files: ReadonlyMap<string, ast.SourceFile>, routes: readonly RouteDefinition[],
  /** The declaration of the component of every route, by its path. */
  components: ReadonlyMap<string, ast.Node>,
  kilnName: (node: ast.Node) => string | undefined,
): SearchProblem[] {
  const problems: SearchProblem[] = [];
  const calls: { file: string; node: ast.CallExpression }[] = [];
  for (const [file, source] of files) {
    if (!source.text.includes("useSearch")) continue;
    const walk = (node: ast.Node): void => {
      if (ast.isImportDeclaration(node) || ast.isExportDeclaration(node)) return;
      if (ast.isIdentifier(node) && kilnName(node) === "useSearch") {
        const parent = node.parent;
        if (ast.isCallExpression(parent) && parent.expression === node) calls.push({ file, node: parent });
        else if (!ast.isTypeNode(parent)) {
          problems.push({ file, node, message: "useSearch can only be called by its name. Hint: write useSearch<{ … }>()." });
        }
      }
      node.forEachChild(walk);
    };
    walk(source);
  }
  if (!calls.length) return problems;
  const reaching = reachingRoutes(checker, files, components);
  /** The declarations of the optional fields of every `T`, and the names of each `T` which has one. */
  const optional = new Set<ast.Node>();
  const shapes = new Set<string>();
  const shapeOf = (names: string[]) => JSON.stringify(names.sort(compareText));
  for (const { file, node } of calls) {
    const report = (message: string) => problems.push({ file, node, message });
    if (!routes.length) {
      report("useSearch() reads the search of a route, and the project has no routes. Hint: set routeRoot in " +
        "kiln.config.json and declare search in createFileRoute.");
      continue;
    }
    const paths = reaching(node);
    const list = paths ? routes.filter(route => paths.has(route.path)) : routes;
    const typeNode = node.typeArguments?.[0];
    if (!typeNode) {
      report(`useSearch() needs the type of the parameters it reads. ${suggestion(list)}`);
      continue;
    }
    const fields = searchFields(checker, typeNode);
    if (typeof fields === "string") {
      report(`${typeNode.getText()} can not be the type of useSearch(): ${fields}. ${suggestion(list)}`);
      continue;
    }
    for (const field of fields) if (field.optional && field.declaration) optional.add(field.declaration);
    if (fields.some(field => field.optional)) shapes.add(shapeOf(fields.map(field => field.name)));
    const wrong = mismatches(fields, list);
    if (wrong.length) report(`${wrong.join(" ")} ${suggestion(list)}`);
  }
  if (optional.size) problems.push(...enumerations(checker, files, optional, shapes, shapeOf, kilnName));
  return problems;
}

/**
 * An absent optional parameter is no key on the web and a `null` field of a class on Android, so a list
 * of the keys of such a value would differ between the targets: it is refused.
 */
function enumerations(checker: Checker, files: ReadonlyMap<string, ast.SourceFile>, optional: ReadonlySet<ast.Node>,
  shapes: ReadonlySet<string>, shapeOf: (names: string[]) => string,
  kilnName: (node: ast.Node) => string | undefined): SearchProblem[] {
  const problems: SearchProblem[] = [];
  const holds = (type: Type, seen = new Set<number>()): boolean => {
    if (seen.has(type.id)) return false;
    seen.add(type.id);
    if (type.isUnionType() || type.isIntersectionType() && !(type.flags & TypeFlags.Object)) {
      if (type.getTypes().some(item => holds(item, seen))) return true;
    }
    if (!(type.flags & (TypeFlags.Object | TypeFlags.Intersection))) return false;
    if (type.getCallSignatures().length) return false;
    const properties = checker.getPropertiesOfType(type);
    if (properties.some(item => item.declarations.some(declaration => optional.has(declaration.resolve()!)))) return true;
    // A type written anew with the same fields is the same class on Android.
    if (!type.getAliasSymbol() && properties.some(item => item.flags & SymbolFlags.Optional) &&
        shapes.has(shapeOf(properties.map(item => item.name)))) return true;
    if (type.isTypeReference() && checker.getTypeArguments(type).some(item => holds(item, seen))) return true;
    return properties.some(item => {
      const declaration = item.declarations[0]?.resolve();
      if (!declaration || !files.has(declaration.getSourceFile().fileName)) return false;
      return holds(checker.getTypeOfSymbol(item)!, seen);
    });
  };
  for (const [file, source] of files) {
    const walk = (node: ast.Node): void => {
      if (ast.isCallExpression(node)) {
        const callee = node.expression;
        const name = ast.isPropertyAccessExpression(callee) ? callee.getText(source) : kilnName(callee);
        const at = name && ["Object.keys", "Object.values", "Object.entries", "JSON.stringify", "jsonEncode"].includes(name) ? 0
          : name === "invoke" ? 1 : undefined;
        const value = at === undefined ? undefined : node.arguments[at];
        if (value && holds(checker.getTypeAtLocation(value)!)) {
          problems.push({ file, node, message: `${name}() of the value of useSearch() would list absent optional ` +
            "parameters on Android and not on the web. Hint: read the fields by name, or build an object of your own from them." });
        }
      }
      node.forEachChild(walk);
    };
    walk(source);
  }
  return problems;
}
