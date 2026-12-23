import { readFileSync, statSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { API, DiagnosticCategory, SymbolFlags, TypeFlags, type Type as TsType, type Diagnostic as TsDiagnostic, type Symbol as TsSymbol } from "tsrs/sync";
import * as ast from "tsrs/ast";
import { serverFS } from "tsrs/fs";
import { compareText, irVersion, primitives } from "../ir/index.ts";
import type { Component, JsxNode, Module, ProjectIr, Span } from "../ir/index.ts";
import { cascade, compileCss, cssDiagnostic, defaultTheme, motion, readTheme } from "../style/index.ts";
import type { CssDiagnostic, CssInput, CssIr, CssModule, MediaCondition } from "../style/index.ts";
import { analyzeLogicProject, type LogicDiagnostic, type LogicProjectIr, type LogicSourceInput } from "../logic/index.ts";
import { contains, filesBelow, readConfig, relativePath } from "./config.ts";

import { compileRoutes, type RouteCode, type RouteDefinition } from "./routes.ts";
import { readTranslations, type TranslationCatalog, type TranslationCode } from "./translations.ts";

import { lowerUi, type ComponentDecl, type UiDiagnosticCode, type UiModule, type UiNode } from "./ui.ts";
export { contains, readConfig, relativePath };
export * from "./ui.ts";
export type { RouteCode, RouteDefinition, SearchKind } from "./routes.ts";
export type { TranslationCatalog, TranslationCode } from "./translations.ts";
export type { Span } from "../ir/index.ts";
export const primitiveTypeUrls = ["../api/index.d.ts", "../api/prelude.d.ts", "../api/css.d.ts", "../package.json", "../../cli/package.json", "../../cli/types.d.ts", "../../cli/prelude.d.ts"].map(
  file => new URL(file, import.meta.url),
);
const primitiveTypePaths = new Set(primitiveTypeUrls.map(url => fileURLToPath(url)));
/*
 * The runtime conditions of one element's CSS and the rule for `transform` lists. A diagnostic here
 * and the Compose emitter have to agree on both.
 */

/** Fixed test order of state axes in generated expressions. */
export const stateOrder = ["leaving", "disabled", "focus-visible", "active", "hover", "focus"] as const;
export const mediaKey = (media: MediaCondition) => `${media.feature}:${media.value}`;

export interface ConditionAxis {
  id: string;
  kind: "class" | "media" | "state";
  /** Element which owns a class or state axis. */
  owner?: string;
  state?: string;
  media?: MediaCondition;
}

/** One reachable assignment of all axes. */
export interface ConditionWorld {
  /** Ids of the axes which are true. */
  bits: Set<string>;
  width?: number;
  height?: number;
  reducedMotion?: boolean;
}

/** Test points for one viewport dimension: every threshold, the midpoints and one step outside. */
function points(conditions: MediaCondition[]): (number | undefined)[] {
  const thresholds = [...new Set(conditions.map(media => Number.parseFloat(media.value)).filter(Number.isFinite))]
    .sort((a, b) => a - b);
  if (!thresholds.length) return [undefined];
  const out = [Math.max(0, thresholds[0] - 1)];
  thresholds.forEach((value, index) => {
    out.push(value);
    if (index + 1 < thresholds.length) out.push((value + thresholds[index + 1]) / 2);
  });
  out.push(thresholds[thresholds.length - 1] + 1);
  return out;
}

export function matchesMedia(media: MediaCondition, world: ConditionWorld): boolean {
  if (media.feature === "prefers-reduced-motion") return Boolean(world.reducedMotion) === (media.value === "reduce");
  const size = media.feature.endsWith("width") ? world.width : world.height;
  const value = Number.parseFloat(media.value);
  return size !== undefined && (media.feature.startsWith("min-") ? size >= value : size <= value);
}

function mediaWorlds(axes: ConditionAxis[]): ConditionWorld[] {
  const media = axes.filter(axis => axis.kind === "media");
  const widths = points(media.map(axis => axis.media!).filter(m => m.feature.endsWith("width")));
  const heights = points(media.map(axis => axis.media!).filter(m => m.feature.endsWith("height")));
  const reduced = media.some(axis => axis.media!.feature === "prefers-reduced-motion") ? [false, true] : [undefined];
  const seen = new Set<string>();
  const out: ConditionWorld[] = [];
  for (const width of widths) for (const height of heights) for (const reducedMotion of reduced) {
    const world: ConditionWorld = { bits: new Set(), width, height, reducedMotion };
    for (const axis of media) if (matchesMedia(axis.media!, world)) world.bits.add(axis.id);
    const key = [...world.bits].join("|");
    if (!seen.has(key)) {
      seen.add(key);
      out.push(world);
    }
  }
  return out;
}

/** All reachable assignments: `:focus-visible` implies `:focus` of the same element. */
export function reachableWorlds(axes: ConditionAxis[]): ConditionWorld[] {
  let worlds = mediaWorlds(axes);
  for (const axis of axes) {
    if (axis.kind === "media") continue;
    worlds = worlds.flatMap(world => [world, { ...world, bits: new Set([...world.bits, axis.id]) }]);
  }
  const implied = axes.filter(axis => axis.state === "focus-visible").flatMap(visible => {
    const focus = axes.find(axis => axis.state === "focus" && axis.owner === visible.owner);
    return focus ? [[visible.id, focus.id]] : [];
  });
  return worlds.filter(world => implied.every(([visible, focus]) => !world.bits.has(visible) || world.bits.has(focus)));
}

export type TransformKind = "translate" | "scale" | "rotate";

/** The function a `transform` entry is animated as, e.g. `translateX` as `translate`. */
export function transformKind(name: string): TransformKind | undefined {
  return /^(translate|scale)[xy]?$|^rotate$/.test(name) ? name.replace(/[xy]$/, "") as TransformKind : undefined;
}

/**
 * Transform lists can be interpolated function by function when they have the same functions in the
 * same order; `none` and a shorter list which begins a longer one are padded with identities.
 */
export function compatibleTransforms(lists: readonly (readonly string[])[]): boolean {
  const longest = lists.reduce((a, b) => b.length > a.length ? b : a, []);
  return lists.every(list => list.every((kind, i) => kind === longest[i]));
}

/** The functions of a `transform` value in order. */
function transformFunctions(css: string | undefined): TransformKind[] {
  const out: TransformKind[] = [];
  let depth = 0;
  let name = "";
  for (const char of css && css !== "none" ? css : "") {
    if (char === "(") {
      const kind = depth++ ? undefined : transformKind(name.toLowerCase());
      if (kind) out.push(kind);
      name = "";
    } else if (char === ")") {
      depth--;
    } else if (!depth) {
      name = /\s/.test(char) ? "" : name + char;
    }
  }
  return out;
}

/**
 * KCSS0018: elements with a `transition` of `transform` which have two reachable styles whose
 * function lists cannot be interpolated. Returns the classes and the two declarations of each.
 */
function incompatibleTransitions(views: UiModule[], css: CssIr) {
  const found: { module: string; first: string; second: { css: string; span: { start: number; end: number } } }[] = [];
  const seen = new Set<object>();
  for (const view of views) {
    const imported = new Set(view.imports.flatMap(entry => entry.css ? [entry.css] : []));
    const sheets = css.modules.filter(sheet => imported.has(sheet.file));
    const walk = (node: UiNode): void => {
      if (node.kind === "fragment") node.children.forEach(walk);
      else if (node.kind === "conditional") [node.yes, node.no].forEach(walk);
      else if (node.kind === "callback") walk(node.body);
      else if (node.kind === "tag") {
        if (node.category === "primitive") check(node);
        for (const value of Object.values(node.attributes)) if (value.kind === "node") walk(value.node);
        node.children.forEach(walk);
      }
    };
    const check = (node: Extract<UiNode, { kind: "tag" }>) => {
      const attribute = node.attributes.class;
      if (attribute?.kind !== "classes") return;
      const entries = attribute.entries.flatMap(entry => {
        const scoped = css.modules.find(sheet => sheet.file === entry.module)?.classes[entry.name];
        return scoped ? [{ scoped, conditional: Boolean(entry.test) }] : [];
      });
      const classes = new Set(entries.map(entry => entry.scoped));
      const own = sheets.flatMap(sheet => sheet.rules.flatMap(rule =>
        rule.selectors.some(selector => classes.has(selector.scoped)) ? [{ file: sheet.file, rule }] : []));
      if (!own.some(({ rule }) => rule.declarations.transform)) return;
      const states = new Set(own.flatMap(({ rule }) =>
        rule.selectors.filter(selector => classes.has(selector.scoped)).map(selector => selector.state)));
      const media = new Map(own.flatMap(({ rule }) => rule.media.map(entry => [mediaKey(entry), entry] as const)));
      const axes: ConditionAxis[] = [
        ...stateOrder.filter(state => states.has(state) && (state !== "disabled" || node.attributes.disabled))
          .map(state => ({ id: `s:${state}`, kind: "state" as const, state })),
        ...entries.flatMap((entry, i) => entry.conditional ? [{ id: `c:${i}`, kind: "class" as const }] : []),
        ...[...media].map(([key, entry]) => ({ id: `m:${key}`, kind: "media" as const, media: entry })),
      ];
      // More axes than the emitter allows are its own error.
      if (axes.length > 12) return;
      const starting = own.some(({ rule }) => rule.phase === "starting") ? [false, true] : [false];
      let transitions = false;
      const values: CssModule["rules"][number]["declarations"][string][] = [];
      for (const world of reachableWorlds(axes)) {
        const active = entries.filter((entry, i) => !entry.conditional || world.bits.has(`c:${i}`));
        const present = [...states].filter(state => world.bits.has(`s:${state}`));
        for (const phase of starting) {
          const declarations = cascade({ ...css, modules: sheets }, { classes: active.map(entry => entry.scoped),
            states: present, leaving: present.includes("leaving"), starting: phase, width: world.width,
            height: world.height, reducedMotion: world.reducedMotion });
          if (declarations.display?.css === "none") continue;
          transitions ||= motion(declarations, []).transitions.some(transition =>
            transition.property === "transform" && (transition.durationMs > 0 || transition.delayMs > 0));
          if (declarations.transform) values.push(declarations.transform);
        }
      }
      if (!transitions) return;
      const lists = values.map(value => transformFunctions(value.css));
      for (const [index, list] of lists.entries()) {
        const other = lists.findIndex(earlier => !compatibleTransforms([earlier, list]));
        if (other < 0 || other >= index) continue;
        const second = values[index];
        if (seen.has(second)) return;
        seen.add(second);
        const source = own.find(({ rule }) => rule.declarations.transform === second)!;
        found.push({ module: source.file, first: values[other].css, second });
        return;
      }
    };
    for (const component of view.components) walk(component.body);
  }
  return found;
}

const DEPRECATED_KILN_IMPORTS = new Set([
  "@plasma-media/kiln-primitives",
  "@plasma-media/kiln-primitives/prelude",
  "@kiln/logic",
  "@plasma-media/kiln-runtime-web",
  "@plasma-media/kiln-runtime-web/logic",
]);

export interface Diagnostic {
  code: "KFR0001" | "KFR0002" | "KFR0003" | "KFR0004" | "KFR0005" | "KFR0006" | "KTGT0001" | CssDiagnostic["code"] | TranslationCode | RouteCode | LogicDiagnostic["code"] | UiDiagnosticCode;
  level: "error" | "warning";
  file: string;
  line: number;
  column: number;
  message: string;
  span?: Span;
}

export interface FrontendResult {
  ir: ProjectIr;
  diagnostics: Diagnostic[];
  inputFiles: string[];
  css?: CssIr;
  translations?: TranslationCatalog;
  routes?: RouteDefinition[];
  cssSources?: Record<string, string>;
  logic?: LogicProjectIr;
  logicSources?: Record<string, string>;
  ui?: UiModule[];
}

export type Target = "compose" | "dom";

export interface Manifest {
  version: 1;
  cliVersion: string;
  irVersion: number;
  target: Target;
  inputs: Record<string, string>;
  compilerInputs?: Record<string, string>;
  cssIr?: string;
  outputs: string[];
}

function portableMessage(message: string, directory: string): string {
  return message.replaceAll(directory + "/", "").replace(
    /(?:[A-Za-z]:[\\/]|(?<![.\w])\/)[^\s"'`]+/g,
    path => basename(path)
  );
}

export function analyze(configPath: string): FrontendResult {
  const result: FrontendResult = { ir: { version: irVersion, modules: [] }, diagnostics: [], inputFiles: [] };
  const { diagnostics } = result;
  let config: ReturnType<typeof readConfig>;
  try {
    config = readConfig(configPath);
  } catch (error) {
    diagnostics.push({
      code: "KFR0002", level: "error", file: basename(configPath), line: 1, column: 1,
      message: `Invalid Kiln configuration: ${portableMessage((error as Error).message, dirname(resolve(configPath)))}`,
    });
    return result;
  }

  result.translations = readTranslations(config, diagnostics);
  const { directory, sourceRoot, tsconfig, routeRoot, translations, tokens } = config;
  const sourceTree = filesBelow(sourceRoot);
  const sourceFiles = sourceTree.filter(file => /\.(?:[cm]?ts|tsx)$/.test(file));
  const inputs = new Set([config.config, tsconfig, ...sourceFiles]);
  for (const file of sourceTree) {
    if (file.endsWith(".module.css")) inputs.add(file);
  }
  if (routeRoot) for (const file of filesBelow(routeRoot)) inputs.add(file);
  if (translations) for (const file of filesBelow(translations)) inputs.add(file);
  const fileName = (file: string) => relativePath(sourceRoot, file);
  const cssInputs = new Map<string, CssInput>();
  const cssReferences: {
    module: string; name: string; attribute: JsxNode["attributes"][number]; span: Span; source: string;
  }[] = [];
  const staticClasses = new Map<JsxNode["attributes"][number], number>();
  const directChildren = new Map<JsxNode, JsxNode[]>();
  let theme = defaultTheme as ReturnType<typeof readTheme>;
  if (tokens) {
    inputs.add(tokens);
    try {
      theme = readTheme(readFileSync(tokens, "utf8"));
    } catch {
      diagnostics.push({ code: "KFR0002", level: "error", file: fileName(tokens), line: 1, column: 1,
        message: "Invalid Kiln configuration: expected a readable version 1 token file." });
    }
  }
  const api = new API({
    cwd: directory,
    fs: {
      readFile(file) {
        if (!file.endsWith(".json") || file.split("/").includes("node_modules")) return serverFS.useOS;
        try {
          const content = readFileSync(file, "utf8");
          if (!primitiveTypePaths.has(file)) inputs.add(file);
          return content;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") return serverFS.useOS;
          throw error;
        }
      },
      directoryExists: serverFS.useOS,
      fileExists: serverFS.useOS,
      getAccessibleEntries: serverFS.useOS,
      realpath: serverFS.useOS,
      stat: serverFS.useOS,
      writeFile: serverFS.error,
      removeFile: serverFS.error,
    },
  });
  try {
    const snapshot = api.createSnapshot({ openProjects: [tsconfig] });
    try {
      const project = snapshot.getConfiguredProject(tsconfig);
      if (!project) {
        diagnostics.push({
          code: "KFR0002", level: "error", file: fileName(tsconfig), line: 1, column: 1,
          message: "Invalid Kiln configuration: cannot open the TypeScript project.",
        });
        return result;
      }

      const { program, checker } = project;
      function collect(list: readonly TsDiagnostic[]) {
        for (const diagnostic of list) {
          // Removing the last screen must still publish an empty project.
          if (diagnostic.code === 18003 && sourceFiles.length === 0) continue;
          const isError = diagnostic.category === DiagnosticCategory.Error;
          if (!isError && diagnostic.category !== DiagnosticCategory.Warning) continue;
          const position = diagnostic.startPosition;
          const file = fileName(diagnostic.fileName ?? tsconfig);
          diagnostics.push({
            code: isError ? "KFR0001" : "KFR0005",
            level: isError ? "error" : "warning",
            file,
            line: (position?.line ?? 0) + 1,
            column: (position?.character ?? 0) + 1,
            message: `TS${diagnostic.code}: ${portableMessage(diagnostic.text, directory)}`,
            ...(position ? { span: { file, start: diagnostic.pos, end: diagnostic.end } } : {}),
          });
        }
      }

      collect(program.getConfigFileParsingDiagnostics());
      collect(program.getProgramDiagnostics());
      collect(program.getGlobalDiagnostics());

      const applicationFiles = new Map([...program.getSourceFileNames()].sort(compareText).flatMap(file => {
        const source = program.getSourceFile(file);
        return source && !program.isSourceFileFromExternalLibrary(source) && !program.isSourceFileDefaultLibrary(source)
          ? [[String(file), source] as const] : [];
      }));
      function matchesType(type: TsType, kind: "string" | "number" | "boolean") {
        const target = kind === "string" ? checker.getStringType() : kind === "number" ? checker.getNumberType() : checker.getBooleanType();
        return !(type.flags & (TypeFlags.Any | TypeFlags.Never)) && checker.isTypeAssignableTo(type, target);
      }
      if (routeRoot) {
        result.routes = compileRoutes(routeRoot, sourceRoot, applicationFiles, node => {
          const symbol = checker.getSymbolAtLocation(node);
          const resolved = symbol && (symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol);
          return resolved && { name: resolved.name, declaration: resolved.declarations[0]?.resolve() };
        }, (node, kind) => matchesType(checker.getTypeAtLocation(node), kind), diagnostics);
      }
      for (const file of sourceFiles.sort(compareText)) {
        if (!applicationFiles.has(file)) {
          diagnostics.push({
            code: "KFR0003", level: "error", file: fileName(file), line: 1, column: 1,
            message: "Source file is missing from the TypeScript project.",
          });
        }
      }

      for (const [file, source] of applicationFiles) {
        if (!primitiveTypePaths.has(file) && !file.includes("/node_modules/@plasma-media/kiln/") && !file.includes("/node_modules/@plasma-media/kiln-primitives/")) inputs.add(file);
        collect(program.getSyntacticDiagnostics(file));
        collect(program.getSemanticDiagnostics(file));
        if (!contains(sourceRoot, file)) continue;
        const module: Module = { file: fileName(file), imports: [], cssModules: [], components: [] };
        result.ir.modules.push(module);
        const span = (node: ast.Node): Span => ({
          file: module.file, start: node.getStart(source), end: node.getEnd(),
        });
        const moduleSymbol = checker.getSymbolAtLocation(source);
        const exports = moduleSymbol ? checker.getExportsOfModule(moduleSymbol) : [];
        const unalias = (symbol: TsSymbol) =>
          symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;

        {
          const catalog = result.translations;
          const bindings = new Map<number, string>();
          function issue(code: TranslationCode, node: ast.Node, message: string) {
            const where = span(node);
            const { line, character } = source.getLineAndCharacterOfPosition(where.start);
            diagnostics.push({ code, message, level: "error", file: where.file, line: line + 1, column: character + 1, span: where });
          }
          function symbolId(node: ast.Node) {
            return checker.getSymbolAtLocation(node)?.id;
          }
          function collectTranslations(node: ast.Node) {
            if (ast.isCallExpression(node)) {
              const hook = checker.getSymbolAtLocation(node.expression);
              if (hook && unalias(hook).name === "useTranslation") {
                const argument = node.arguments[0];
                const name = argument && ast.isStringLiteral(argument) ? argument.text : "";
                if (!catalog || !Object.hasOwn(catalog.namespaces, name)) {
                  issue("KI18N0005", argument ?? node, "Unknown or nonliteral translation namespace.");
                } else if (ast.isVariableDeclaration(node.parent) && node.parent.initializer === node) {
                  bindTranslation(node.parent.name, name);
                } else {
                  issue("KI18N0005", node, "Assign the translation hook to a local binding before calling t.");
                }
              }
            }
            node.forEachChild(collectTranslations);
          }
          function bindTranslation(bindingName: ast.BindingName, name: string) {
            if (ast.isObjectBindingPattern(bindingName)) {
              for (const binding of bindingName.elements) {
                if (!binding.name || (binding.propertyName ?? binding.name).getText(source) !== "t") continue;
                const id = symbolId(binding.name);
                if (id !== undefined) bindings.set(id, name);
              }
            } else if (ast.isIdentifier(bindingName)) {
              const id = symbolId(bindingName);
              if (id !== undefined) bindings.set(id, name);
            }
          }
          function checkLiteral(candidate: ast.Expression) {
            if (ast.isParenthesizedExpression(candidate)) checkLiteral(candidate.expression);
            else if (ast.isConditionalExpression(candidate)) {
              checkLiteral(candidate.whenTrue);
              checkLiteral(candidate.whenFalse);
            } else if (ast.isBinaryExpression(candidate)) {
              if ([ast.SyntaxKind.BarBarToken, ast.SyntaxKind.QuestionQuestionToken, ast.SyntaxKind.PlusToken].includes(candidate.operatorToken.kind)) {
                checkLiteral(candidate.left);
                checkLiteral(candidate.right);
              } else if (candidate.operatorToken.kind === ast.SyntaxKind.AmpersandAmpersandToken) {
                checkLiteral(candidate.right);
              }
            } else if ((ast.isStringLiteral(candidate) || ast.isNoSubstitutionTemplateLiteral(candidate)) && candidate.text.trim()) {
              issue("KI18N0008", candidate, "Use a translation for text in markup.");
            } else if (ast.isTemplateExpression(candidate)) {
              if (candidate.head.text.trim() || candidate.templateSpans.some(part => part.literal.text.trim())) {
                issue("KI18N0008", candidate, "Use a translation for text in markup.");
              } else {
                for (const part of candidate.templateSpans) checkLiteral(part.expression);
              }
            }
          }
          function visit(node: ast.Node) {
            if (ast.isCallExpression(node)) {
              const callee = node.expression;
              const name = ast.isPropertyAccessExpression(callee) && callee.name.text === "t"
                ? bindings.get(symbolId(callee.expression) ?? -1)
                : ast.isIdentifier(callee) ? bindings.get(symbolId(callee) ?? -1) : undefined;
              if (name !== undefined) {
                const [key, args] = node.arguments;
                const message = key && ast.isStringLiteral(key) ? catalog?.namespaces[name][key.text] : undefined;
                if (!message) issue("KI18N0006", key ?? node, "Unknown or nonliteral translation key.");
                else {
                  const type = args && checker.getTypeAtLocation(args);
                  const properties = type ? checker.getPropertiesOfType(type) : [];
                  for (const property of properties) {
                    if (!message.parameters.includes(property.name)) issue("KI18N0007", args!, "Unexpected translation parameter " + property.name + ".");
                  }
                  for (const parameter of message.parameters) {
                    const property = properties.find(item => item.name === parameter);
                    if (!property || property.flags & SymbolFlags.Optional) {
                      issue("KI18N0007", args ?? node, "Missing translation parameter " + parameter + ".");
                    } else {
                      const valueType = checker.getTypeOfSymbolAtLocation(property, args!);
                      const isCount = parameter === "count" && message.plural;
                      if (!matchesType(valueType, isCount ? "number" : "string")) {
                        issue("KI18N0007", args!, isCount ? "Plural count must be a number." : "Translation parameter must be a string.");
                      }
                    }
                  }
                }
              }
            }
            const textAttribute = ast.isJsxAttribute(node) &&
              /^(?:title|label|alt|placeholder|aria-label|aria-description|contentDescription|text)$/.test(node.name.getText(source));
            const initializer = textAttribute ? node.initializer : undefined;
            const directExpression = ast.isJsxExpression(node) &&
              (ast.isJsxElement(node.parent) || ast.isJsxFragment(node.parent)) ? node.expression : undefined;
            const candidate = initializer && ast.isJsxExpression(initializer) ? initializer.expression : initializer ?? directExpression;
            if (candidate) checkLiteral(candidate);
            if (ast.isJsxText(node) && node.getText(source).trim()) {
              issue("KI18N0008", node, "Use a translation for text in markup.");
            }
            node.forEachChild(visit);
          }
          source.forEachChild(collectTranslations);
          source.forEachChild(visit);
        }

        const cssBindings = new Map<number, string>();
        const uiDeclarations: { name: string; exported: boolean; exportName?: string; declaration: ComponentDecl }[] = [];
        const classExpressions: { expression: ast.Expression; attribute: JsxNode["attributes"][number] }[] = [];

        function collectJsx(node: ast.Node, roots: JsxNode[]) {
          if (!ast.isJsxElement(node) && !ast.isJsxSelfClosingElement(node) && !ast.isJsxFragment(node)) {
            node.forEachChild(child => collectJsx(child, roots));
            return;
          }
          const tag = ast.isJsxElement(node) ? node.openingElement : ast.isJsxSelfClosingElement(node) ? node : null;
          const symbol = tag && checker.getSymbolAtLocation(tag.tagName);
          const name = tag?.tagName.getText(source) ?? "";
          const canonicalName = symbol ? unalias(symbol).name : name;
          const primitive = primitives.find(candidate => candidate === canonicalName);
          const entry: JsxNode = {
            kind: tag ? primitive ? "primitive" : "component" : "fragment",
            name: primitive ?? name,
            span: span(node),
            attributes: tag?.attributes.properties.map(attribute => ast.isJsxAttribute(attribute)
              ? { name: attribute.name.getText(source), value: attribute.initializer?.getText(source) ?? null, span: span(attribute) }
              : { name: "...", value: attribute.expression.getText(source), span: span(attribute) }) ?? [],
            children: [],
          };
          tag?.attributes.properties.forEach((attribute, index) => {
            if (ast.isJsxAttribute(attribute) && attribute.name.getText(source) === "class" &&
                attribute.initializer && ast.isJsxExpression(attribute.initializer) && attribute.initializer.expression) {
              classExpressions.push({ expression: attribute.initializer.expression, attribute: entry.attributes[index] });
            }
          });
          roots.push(entry);
          if (!ast.isJsxSelfClosingElement(node)) {
            const direct: JsxNode[] = [];
            for (const child of node.children) {
              const first = entry.children.length;
              collectJsx(child, entry.children);
              if (ast.isJsxElement(child) || ast.isJsxSelfClosingElement(child) || ast.isJsxFragment(child)) {
                direct.push(...entry.children.slice(first));
              }
            }
            directChildren.set(entry, direct);
          }
        }

        function addComponent(
          name: ast.Identifier | undefined,
          declaration: ast.FunctionDeclaration | ast.ArrowFunction | ast.FunctionExpression,
          defaultExport = false,
        ) {
          const symbol = name && checker.getSymbolAtLocation(name);
          const exported = symbol ? exports.find(item => unalias(item).id === symbol.id) : undefined;
          if (!declaration.body) return;
          const roots: JsxNode[] = [];
          collectJsx(declaration.body, roots);
          if (!roots.length) return;
          const parameter = declaration.parameters[0];
          const props: Component["props"] = parameter ? checker.getPropertiesOfType(checker.getTypeAtLocation(parameter))
            .map(prop => ({
              name: prop.name,
              type: checker.typeToString(checker.getTypeOfSymbolAtLocation(prop, parameter))
                .replace(/import\("([^"]+)"\)/g, (text, path: string) =>
                  path.startsWith("/") ? `import("${fileName(path)}")` : text),
              optional: Boolean(prop.flags & SymbolFlags.Optional),
            }))
            .sort((a, b) => compareText(a.name, b.name)) : [];
          // Legacy contracts fixtures use ambient useTranslation/navigate without @plasma-media/kiln;
          // screens importing hooks from @plasma-media/kiln are compiled to full UI.
          let usesAmbientAdapter = false;
          function checkAdapter(node: ast.Node) {
            if (ast.isCallExpression(node) && /^(?:useTranslation|navigate)$/.test(node.expression.getText(source))) {
              const sym = checker.getSymbolAtLocation(node.expression);
              const resolved = sym && unalias(sym);
              const declFile = resolved?.declarations[0]?.resolve()?.getSourceFile().fileName;
              const fromKiln = declFile?.endsWith(".d.ts") && (declFile.includes("/core/api/") || declFile.includes("/node_modules/@plasma-media/kiln/"));
              const isLocalVar = declFile === file;
              if (!fromKiln && !isLocalVar) usesAmbientAdapter = true;
            }
            node.forEachChild(checkAdapter);
          }
          checkAdapter(declaration.body);
          if (!usesAmbientAdapter) uiDeclarations.push({ name: name?.text ?? "default", exported: Boolean(exported || defaultExport), exportName: defaultExport ? "default" : exported?.name, declaration });
          if (exported || defaultExport) module.components.push({ name: name?.text ?? "default", span: span(declaration), props, roots });
        }

        source.forEachChild(node => {
          if (ast.isImportDeclaration(node) || ast.isExportDeclaration(node)) {
            const specifier = node.moduleSpecifier;
            if (!specifier || !ast.isStringLiteral(specifier)) return;
            const reference = specifier.text;
            if (reference.startsWith(".") && reference.endsWith(".module.css")) {
              const css = resolve(dirname(file), reference);
              if (statSync(css, { throwIfNoEntry: false })?.isFile()) {
                inputs.add(css);
                const name = fileName(css);
                if (!module.cssModules.includes(name)) module.cssModules.push(name);
                if (!cssInputs.has(name)) cssInputs.set(name, { file: name, source: readFileSync(css, "utf8") });
                if (ast.isImportDeclaration(node) && node.importClause?.name) {
                  const binding = checker.getSymbolAtLocation(node.importClause.name);
                  if (binding) cssBindings.set(binding.id, name);
                }
              } else {
                const { line, character } = source.getLineAndCharacterOfPosition(specifier.getStart(source));
                diagnostics.push({
                  code: "KFR0004", level: "error", file: module.file, line: line + 1, column: character + 1,
                  message: `CSS module ${reference} does not exist.`,
                  span: span(specifier),
                });
              }
              return;
            }
            if (DEPRECATED_KILN_IMPORTS.has(reference)) {
              const { line, character } = source.getLineAndCharacterOfPosition(specifier.getStart(source));
              diagnostics.push({
                code: "KFR0006", level: "error", file: module.file, line: line + 1, column: character + 1,
                message: `Import from ${reference} is deprecated; use "@plasma-media/kiln".`,
                span: span(specifier),
              });
            }
            const resolved = program.getResolvedModuleFromModuleSpecifier(specifier, file);
            module.imports.push({ specifier: reference, file: resolved &&
              reference !== "@plasma-media/kiln" && !DEPRECATED_KILN_IMPORTS.has(reference) ? fileName(resolved.resolvedFileName) : null });
          } else if (ast.isFunctionDeclaration(node)) {
            addComponent(node.name, node, node.modifiers?.some(m => m.kind === ast.SyntaxKind.DefaultKeyword));
          } else if (ast.isExportAssignment(node) && !node.isExportEquals) {
            let value = node.expression;
            while (ast.isParenthesizedExpression(value)) value = value.expression;
            if (ast.isArrowFunction(value)) addComponent(undefined, value, true);
            if (ast.isFunctionExpression(value)) addComponent(value.name, value, true);
          } else if (ast.isVariableStatement(node)) {
            for (const declaration of node.declarationList.declarations) {
              const value = declaration.initializer;
              if (value && ast.isIdentifier(declaration.name) && (ast.isArrowFunction(value) || ast.isFunctionExpression(value))) {
                addComponent(declaration.name, value);
              }
            }
          }
        });
        for (const { expression, attribute } of classExpressions) {
          function collectReferences(node: ast.Node) {
            if (ast.isPropertyAccessExpression(node) && ast.isIdentifier(node.expression)) {
              const symbol = checker.getSymbolAtLocation(node.expression);
              const css = symbol && cssBindings.get(symbol.id);
              if (css) cssReferences.push({ module: css, name: node.name.text,
                attribute, span: span(node.name), source: source.getFullText() });
            }
            node.forEachChild(collectReferences);
          }
          collectReferences(expression);
          const terms = ast.isArrayLiteralExpression(expression) ? expression.elements : [expression];
          if (terms.every(ast.isPropertyAccessExpression)) staticClasses.set(attribute, terms.length);
        }
        if (file.endsWith(".tsx") && !file.endsWith(".d.ts")) {
          const view = lowerUi(program, checker, { file: module.file, absoluteFile: file, source },
            fileName, uiDeclarations, cssBindings, diagnostics, config.contractsPackage);
          if (view) (result.ui ??= []).push(view);
        }

      }

      // Collect logic modules: explicit config.logic + value-imported .ts files under sourceRoot
      // reachable from screens (.tsx) and routes (routeRoot).
      const logicQueue: string[] = [];
      const logicSelected = new Set<string>();
      const isLogicCandidate = (absFile: string) =>
        contains(sourceRoot, absFile) &&
        /\.ts$/.test(absFile) &&
        !absFile.endsWith(".d.ts") &&
        !(routeRoot && contains(routeRoot, absFile)) &&
        applicationFiles.has(absFile);

      const enqueueLogic = (absFile: string) => {
        if (isLogicCandidate(absFile) && !logicSelected.has(absFile)) {
          logicSelected.add(absFile);
          logicQueue.push(absFile);
        }
      };

      for (const explicit of config.logic ?? []) {
        if (applicationFiles.has(explicit)) enqueueLogic(explicit);
      }

      const collectValueImports = (fromFile: string, source: ast.SourceFile) => {
        source.forEachChild(node => {
          if (ast.isImportDeclaration(node) && node.moduleSpecifier && ast.isStringLiteral(node.moduleSpecifier)) {
            const clause = node.importClause;
            if (clause?.phaseModifier === ast.SyntaxKind.TypeKeyword) return;
            if (clause && !clause.name && clause.namedBindings && ast.isNamedImports(clause.namedBindings)) {
              const hasValueSpecifier = clause.namedBindings.elements.some(el => !el.isTypeOnly);
              if (!hasValueSpecifier) return;
            }
            const resolved = program.getResolvedModuleFromModuleSpecifier(node.moduleSpecifier, fromFile);
            if (resolved) enqueueLogic(resolved.resolvedFileName);
          } else if (ast.isExportDeclaration(node) && node.moduleSpecifier && ast.isStringLiteral(node.moduleSpecifier)) {
            if (node.isTypeOnly) return;
            if (node.exportClause && ast.isNamedExports(node.exportClause)) {
              const hasValueSpecifier = node.exportClause.elements.some(el => !el.isTypeOnly);
              if (!hasValueSpecifier) return;
            }
            const resolved = program.getResolvedModuleFromModuleSpecifier(node.moduleSpecifier, fromFile);
            if (resolved) enqueueLogic(resolved.resolvedFileName);
          }
        });
      };

      for (const [file, source] of applicationFiles) {
        const isScreenOrRoute =
          (contains(sourceRoot, file) && file.endsWith(".tsx")) ||
          Boolean(routeRoot && contains(routeRoot, file));
        if (isScreenOrRoute) collectValueImports(file, source);
      }
      while (logicQueue.length > 0) {
        const nextFile = logicQueue.shift()!;
        const sf = applicationFiles.get(nextFile);
        if (sf) collectValueImports(nextFile, sf);
      }

      if (logicSelected.size > 0) {
        const logicInputs: LogicSourceInput[] = [...logicSelected]
          .sort(compareText)
          .map(absFile => ({
            file: fileName(absFile),
            absoluteFile: absFile,
            source: applicationFiles.get(absFile)!,
          }));
        const logicResult = analyzeLogicProject(program, checker, logicInputs, fileName);
        diagnostics.push(...logicResult.diagnostics);
        result.logic = logicResult.ir;
        result.logicSources = Object.fromEntries(
          logicInputs.map(item => [item.file, item.source.getFullText()]),
        );
      }
    } finally {
      snapshot.dispose();
    }
  } finally {
    api.close();
  }
  if (cssInputs.size) {
    const compiled = compileCss([...cssInputs.values()], theme);
    result.css = compiled.ir;
    result.cssSources = Object.fromEntries([...cssInputs].map(([file, input]) => [file, input.source]));
    diagnostics.push(...compiled.diagnostics);
    const modules = new Map(compiled.ir.modules.map(module => [module.file, module]));
    const invalidModules = new Set(compiled.diagnostics.filter(item => item.level === "error").map(item => item.file));
    for (const reference of cssReferences) {
      const scoped = modules.get(reference.module)?.classes[reference.name];
      if (scoped) {
        (reference.attribute.cssClasses ??= []).push({
          module: reference.module, name: reference.name, scoped, span: reference.span,
        });
      } else if (!invalidModules.has(reference.module)) {
        diagnostics.push(cssDiagnostic("KCSS0013", { name: reference.name, path: reference.module },
          reference.span.file, reference.source, reference.span));
      }
    }
    function nodeClasses(node: JsxNode): string[] | undefined {
      if (node.attributes.some(attribute => attribute.name === "...")) return;
      const attribute = node.attributes.find(attribute => attribute.name === "class");
      if (!attribute) return [];
      if (staticClasses.get(attribute) === attribute.cssClasses?.length && attribute.cssClasses) {
        return attribute.cssClasses.map(item => item.scoped);
      }
    }
    const ruleEntries = compiled.ir.modules.flatMap(module => module.rules.map(rule => ({ file: module.file, rule })));
    const matching = (classes: string[]) =>
      ruleEntries.filter(({ rule }) => rule.selectors.some(selector => classes.includes(selector.scoped)));
    const isBlock = (css: string | undefined) => css === "block" || css === "inline-block";
    function hasInFlowChild(node: JsxNode): boolean {
      return (directChildren.get(node) ?? []).some(child => {
        if (child.kind === "fragment") return hasInFlowChild(child);
        if (child.kind !== "primitive") return false;
        const classes = nodeClasses(child);
        return classes !== undefined && matching(classes).every(({ rule }) =>
          !["none", "inherit"].includes(rule.declarations.display?.css) &&
          !["absolute", "inherit"].includes(rule.declarations.position?.css));
      });
    }
    for (const node of directChildren.keys()) {
      if (node.kind !== "primitive") continue;
      const classes = nodeClasses(node);
      if (!classes?.length) continue;
      const display = cascade(compiled.ir, { classes }).display;
      if (!isBlock(display?.css)) continue;
      const rules = matching(classes);
      if (rules.some(({ rule }) => rule.declarations.display && !isBlock(rule.declarations.display.css))) continue;
      if (!hasInFlowChild(node)) continue;
      const declaration = rules.find(({ rule }) => rule.declarations.display === display)!;
      diagnostics.push(cssDiagnostic("KCSS0002", { property: "display", value: display.css },
        declaration.file, cssInputs.get(declaration.file)!.source, display.span));
    }

    const transparentFlow = new Set(["Show", "Switch", "Match", "For", "Loading", "Errored"]);
    function directPrimitiveChildren(node: JsxNode): JsxNode[] {
      const out: JsxNode[] = [];
      for (const child of node.children) {
        if (child.kind === "fragment" || (child.kind === "component" && transparentFlow.has(child.name))) {
          out.push(...directPrimitiveChildren(child));
        } else if (child.kind === "primitive") {
          out.push(child);
        }
      }
      return out;
    }
    for (const parent of directChildren.keys()) {
      if (parent.kind !== "primitive" || parent.name === "Overlay") continue;
      const parentClasses = nodeClasses(parent);
      if (parentClasses === undefined) continue;
      const parentPos = parentClasses.length ? cascade(compiled.ir, { classes: parentClasses }).position?.css : undefined;
      const parentPositioned = parentPos === "relative" || parentPos === "absolute" ||
        matching(parentClasses).some(({ rule }) =>
          rule.declarations.position?.css === "relative" || rule.declarations.position?.css === "absolute");
      if (parentPositioned) continue;
      for (const child of directPrimitiveChildren(parent)) {
        if (child.name === "Overlay") continue;
        const childClasses = nodeClasses(child);
        if (!childClasses?.length) continue;
        const childPos = cascade(compiled.ir, { classes: childClasses }).position;
        if (childPos?.css !== "absolute") continue;
        const childRules = matching(childClasses);
        const decl = childRules.find(({ rule }) => rule.declarations.position === childPos);
        if (!decl) continue;
        const base = cssDiagnostic("KCSS0002", { property: "position", value: "absolute" },
          decl.file, cssInputs.get(decl.file)!.source, childPos.span);
        diagnostics.push({
          ...base,
          message: `${base.message} Direct parent must have position: relative or position: absolute.`,
        });
      }
    }

    // Owner-approved stock Compose diagnostics (KCSS0014-KCSS0018)
    for (const { module, first, second } of incompatibleTransitions(result.ui ?? [], compiled.ir)) {
      diagnostics.push(cssDiagnostic("KCSS0018", { first, second: second.css }, module,
        cssInputs.get(module)!.source, second.span));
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
      const decl = matching(classes).find(({ rule }) => rule.declarations[prop] === val);
      if (!decl) return;
      diagnostics.push(cssDiagnostic(code, args, decl.file, cssInputs.get(decl.file)!.source, val.span));
    };

    for (const parent of directChildren.keys()) {
      if (parent.kind !== "primitive") continue;
      const parentClasses = nodeClasses(parent) ?? [];
      const parentDecls = parentClasses.length ? cascade(compiled.ir, { classes: parentClasses }) : {};
      const isCol = parentDecls["flex-direction"]?.css === "column";
      const mainMaxProp = isCol ? "max-height" : "max-width";
      const mainMinProp = isCol ? "min-height" : "min-width";
      const parentHasBg = Boolean(
        (parentDecls["background-color"] && parentDecls["background-color"].css !== "transparent") ||
        (parentDecls["background-image"] && parentDecls["background-image"].css !== "none"),
      );
      const parentHasStackingContext = Boolean(parentDecls["z-index"] && parentDecls["z-index"].css !== "auto");
      const parentBaseline = parentDecls["align-items"]?.css === "baseline";

      const children = directPrimitiveChildren(parent);
      const flowInfos: { child: JsxNode; classes: string[]; decls: Record<string, { css: string; span: { start: number; end: number } }> }[] = [];

      for (const child of children) {
        const childClasses = nodeClasses(child) ?? [];
        const decls = childClasses.length ? cascade(compiled.ir, { classes: childClasses }) : {};
        if (decls.display?.css === "none") continue;

        // KCSS0017: negative z-index inside a parent with a background and no intermediate stacking context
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

      // KCSS0014: >=2 growing flow children in one container where at least one has max-main (or min-main > 0 with non-zero basis)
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

      // KCSS0016: align-items/align-self: baseline on a nested container with in-flow children (not Text, not empty leaf/Image)
      for (const info of flowInfos) {
        const alignSelf = info.decls["align-self"]?.css;
        const isBaseline = alignSelf === "baseline" || (parentBaseline && (!alignSelf || alignSelf === "auto"));
        if (!isBaseline) continue;
        if (info.child.name === "Text" || info.child.name === "Image" || info.child.name === "Input") continue;
        if (!hasInFlowChild(info.child)) continue;
        if (alignSelf === "baseline" && info.decls["align-self"]) {
          emitCssDiag("KCSS0016", {}, info.classes, "align-self", info.decls["align-self"]);
        } else if (parentDecls["align-items"]) {
          emitCssDiag("KCSS0016", {}, parentClasses, "align-items", parentDecls["align-items"]);
        }
      }

      // KCSS0015 (warning): overflow:hidden on a shrinkable child with non-zero/auto flex-basis inside a potentially shrinking container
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
          const hasContent = info.child.name === "Text" || hasInFlowChild(info.child);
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
  }
  result.inputFiles = [...inputs].sort(compareText);
  result.diagnostics = [...new Map(diagnostics.map(d => [JSON.stringify(d), d])).values()]
    .sort((a, b) => compareText(a.file, b.file) || a.line - b.line || a.column - b.column || compareText(a.message, b.message));
  return result;
}
