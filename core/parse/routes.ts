import * as ast from "tsrs/ast";
import { compareText, type Span } from "../ir/index.ts";
import type { Diagnostic } from "./index.ts";
import { contains, relativePath } from "./config.ts";

export type RouteCode = `KROUTE000${1 | 2 | 3 | 4 | 5}`;
export type SearchKind = "string" | "number" | "boolean";
export interface RouteDefinition {
  path: string;
  parent: string | null;
  params: string[];
  search: Record<string, { kind: SearchKind; optional: boolean }>;
  history: boolean;
  component: { file: string; name: string };
  span: Span;
}

function propertyName(name: ast.PropertyName) {
  if (ast.isIdentifier(name) || ast.isStringLiteral(name)) return name.text;
}

/** `export default function Home` is the symbol `default`; the targets know the component as `Home`. */
export function declaredName(node: ast.Node) {
  if ((ast.isFunctionDeclaration(node) || ast.isVariableDeclaration(node)) && node.name && ast.isIdentifier(node.name)) {
    return node.name.text;
  }
}

function record(value: ast.Expression | undefined) {
  if (!value || !ast.isObjectLiteralExpression(value)) return;
  const entries = new Map<string, ast.Expression>();
  for (const item of value.properties) {
    if (!ast.isPropertyAssignment(item) && !ast.isShorthandPropertyAssignment(item)) return;
    const name = propertyName(item.name);
    if (!name || entries.has(name)) return;
    if (ast.isShorthandPropertyAssignment(item)) {
      if (!ast.isIdentifier(item.name)) return;
      entries.set(name, item.name);
    } else entries.set(name, item.initializer);
  }
  return entries;
}

export function compileRoutes(
  routeRoot: string, sourceRoot: string,
  fileName: (file: string) => string, isCompiled: (file: string) => boolean,
  files: ReadonlyMap<string, ast.SourceFile>,
  symbolAt: (node: ast.Node) => { name: string; declaration?: ast.Node } | undefined,
  matchesType: (node: ast.Node, kind: SearchKind) => boolean,
  requiredProps: (node: ast.Node) => string[],
  diagnostics: Diagnostic[],
  /** Gets the declaration of the component of every route. */
  components = new Map<string, ast.Node>(),
): RouteDefinition[] {
  const routes = new Map<string, RouteDefinition>();
  const patterns = new Set<string>();
  function report(source: ast.SourceFile, node: ast.Node, code: RouteCode, message: string) {
    const start = node.getStart(source);
    const { line, character } = source.getLineAndCharacterOfPosition(start);
    const file = relativePath(sourceRoot, source.fileName);
    diagnostics.push({ code, level: "error", file, line: line + 1, column: character + 1, message,
      span: { file, start, end: node.getEnd() } });
  }

  for (const [file, source] of files) {
    if (!contains(routeRoot, file) || file.endsWith(".d.ts")) continue;
    const segments = relativePath(routeRoot, file).replace(/\.[cm]?tsx?$/, "").split("/");
    if (segments.at(-1) === "index") segments.pop();
    const path = "/" + segments.join("/");
    source.forEachChild(statement => {
      if (!ast.isVariableStatement(statement) || !statement.modifiers?.some(item => item.kind === ast.SyntaxKind.ExportKeyword)) return;
      for (const declaration of statement.declarationList.declarations) {
        if (!ast.isIdentifier(declaration.name) || declaration.name.text !== "Route") continue;
        const initializer = declaration.initializer;
        const invalid = (message: string, where: ast.Node = declaration) => report(source, where, "KROUTE0001", message);
        if (!initializer || !ast.isCallExpression(initializer) || !ast.isCallExpression(initializer.expression)
            || !ast.isIdentifier(initializer.expression.expression)
            || (symbolAt(initializer.expression.expression)?.name ?? initializer.expression.expression.text) !== "createFileRoute") {
          invalid("Export Route as createFileRoute(path)({ component, search, history }).");
          continue;
        }
        const argument = initializer.expression.arguments[0];
        if (!argument || !ast.isStringLiteral(argument) || argument.text !== path ||
            segments.some(segment => !/^(?:[A-Za-z0-9_~-]+|\$[A-Za-z_][\w]*)$/.test(segment))) {
          invalid(`Route path must match its file: ${path}.`, argument ?? declaration);
          continue;
        }
        const pattern = segments.map(segment => segment.startsWith("$") ? "$" : segment).join("/");
        const params = segments.filter(segment => segment.startsWith("$")).map(segment => segment.slice(1));
        if (patterns.has(pattern) || params.length !== new Set(params).size) {
          invalid("Duplicate route URL pattern or path parameter.", argument);
          continue;
        }
        const options = record(initializer.arguments[0]);
        const component = options?.get("component");
        const componentSymbol = component && symbolAt(component);
        const componentNode = componentSymbol?.declaration;
        const componentFile = componentNode?.getSourceFile().fileName;
        const history = options?.get("history");
        const search = options?.has("search") ? record(options.get("search")) : new Map<string, ast.Expression>();
        if (!options || [...options.keys()].some(key => !["component", "search", "history"].includes(key)) ||
            !componentFile || !isCompiled(componentFile) || !search ||
            (history && history.kind !== ast.SyntaxKind.TrueKeyword && history.kind !== ast.SyntaxKind.FalseKeyword)) {
          invalid("Expected a source component, a search schema and a boolean history option.", initializer);
          continue;
        }
        const required = requiredProps(component!);
        if (required.length) {
          report(source, component!.parent, "KROUTE0004", `Route component ${component!.getText(source)} requires the ` +
            `${required.length > 1 ? "props" : "prop"} ${required.join(", ")}, and a route passes no props. ` +
            "Hint: read route parameters with useRouteParams() or useSearch(), and make each prop optional " +
            "or wrap the component in one without required props.");
        }
        const fields: RouteDefinition["search"] = Object.create(null);
        for (const [name, schema] of search) {
          if (!ast.isStringLiteral(schema) || !/^(?:string|number|boolean)\??$/.test(schema.text)) {
            invalid("Search fields use string, number or boolean with an optional ? suffix.", schema);
          } else {
            fields[name] = { kind: schema.text.replace(/\?$/, "") as SearchKind, optional: schema.text.endsWith("?") };
          }
        }
        patterns.add(pattern);
        components.set(path, componentNode!);
        routes.set(path, { path, parent: null, params, search: fields, history: history?.kind !== ast.SyntaxKind.FalseKeyword,
          component: { file: fileName(componentFile), name: declaredName(componentNode!) ?? componentSymbol!.name },
          span: { file: relativePath(sourceRoot, file), start: initializer.getStart(source), end: initializer.getEnd() } });
      }
    });
  }

  for (const route of routes.values()) {
    if (route.path === "/") continue;
    let prefix = route.path;
    while (prefix !== "/") {
      prefix = prefix.slice(0, prefix.lastIndexOf("/")) || "/";
      if (routes.has(prefix)) {
        route.parent = prefix;
        break;
      }
    }
  }

  for (const [file, source] of files) {
    if (!isCompiled(file)) continue;
    function visit(node: ast.Node) {
      const call = ast.isCallExpression(node) && ["navigate", "href"].includes(symbolAt(node.expression)?.name ?? "");
      const element = ast.isJsxSelfClosingElement(node) || ast.isJsxOpeningElement(node);
      const tag = element ? symbolAt(node.tagName)?.name ?? node.tagName.getText(source) : undefined;
      if (call || element && (tag === "Link" || tag === "RouteLink")) {
        const attributes = ast.isCallExpression(node) ? undefined : new Map<string, ast.Expression>(node.attributes.properties.flatMap(item => {
          if (!ast.isJsxAttribute(item) || !item.initializer) return [];
          const value = item.initializer;
          const expression = ast.isJsxExpression(value) ? value.expression : value;
          return expression ? [[item.name.getText(source), expression] as const] : [];
        }));
        const options = ast.isCallExpression(node) ? record(node.arguments[0])
          : tag === "RouteLink" ? record(attributes?.get("destination")) : attributes;
        const to = options?.get("to");
        const route = to && ast.isStringLiteral(to) ? routes.get(to.text) : undefined;
        if (!route) report(source, to ?? node, "KROUTE0002", "Unknown or nonliteral route.");
        else {
          function validate(section: "params" | "search", expected: RouteDefinition["search"]) {
            const value = options?.get(section);
            const fields = value ? record(value) : new Map<string, ast.Expression>();
            if (!fields) return report(source, value!, "KROUTE0003", `Expected a literal ${section} object.`);
            const prototype = value && ast.isObjectLiteralExpression(value) && value.properties.find(item =>
              ast.isPropertyAssignment(item) && propertyName(item.name) === "__proto__");
            if (prototype) {
              report(source, prototype, "KROUTE0003", "JavaScript reads __proto__: in an object literal as the " +
                "prototype, not as a field. Hint: write the shorthand, { __proto__ }, with a variable of that name.");
            }
            for (const [key, field] of fields) {
              const kind = Object.hasOwn(expected, key) ? expected[key].kind : undefined;
              if (!kind || !matchesType(field, kind)) {
                report(source, field, "KROUTE0003", `Unexpected or invalid ${section} field ${key}.`);
              }
            }
            for (const [key, field] of Object.entries(expected)) {
              if (!field.optional && !fields.has(key)) report(source, value ?? node, "KROUTE0003", `Missing ${section} field ${key}.`);
            }
          }
          validate("params", Object.fromEntries(route.params.map(key => [key, { kind: "string", optional: false }])));
          validate("search", route.search);
        }
      }
      node.forEachChild(visit);
    }
    source.forEachChild(visit);
  }

  return [...routes.values()].sort((a, b) => compareText(a.path, b.path));
}
