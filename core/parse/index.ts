import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { API, DiagnosticCategory, SymbolFlags, TypeFlags, type Type as TsType, type Diagnostic as TsDiagnostic, type Symbol as TsSymbol } from "tsrs/sync";
import * as ast from "tsrs/ast";
import { serverFS } from "tsrs/fs";
import { compareText, deprecatedImports, htmlTags, irVersion, outputName, primitives, removedPrimitives } from "../ir/index.ts";
import { resolveElements } from "./elements.ts";
import type { Component, JsxNode, Module, ProjectIr, Span } from "../ir/index.ts";
import { ancestorKey, cascade, compileCss, cssDiagnostic, defaultTheme, fontContentHeight, motion, readTheme } from "../style/index.ts";
import type { CssDiagnostic, CssInput, CssIr, CssModule, MediaCondition } from "../style/index.ts";
import { analyzeLogicProject, type LogicDiagnostic, type LogicModule, type LogicProjectIr, type LogicSourceInput } from "../logic/index.ts";
import { reservedNames } from "../logic/analyzer.ts";
import { contains, filesBelow, readConfig, relativePath } from "./config.ts";
import { canonicalPaths, isPackageFile, resolvePathAlias } from "./project-files.ts";
import { apiTypeUrls, isKilnTypeFile } from "./type-files.ts";

import { compileRoutes, type RouteCode, type RouteDefinition } from "./routes.ts";
import { buildGraph, type ProjectGraph } from "./graph.ts";
import { readTranslations, type TranslationCatalog, type TranslationCode } from "./translations.ts";

import { findHooks } from "./hooks.ts";
import { checkSearch } from "./search.ts";
import { findAncestors } from "./ancestors.ts";
import { findNestedControls } from "./nested-controls.ts";
import { findUntrackedReads } from "./reactivity.ts";
import { findUnreachable, reachDiagnostics, type ReachCandidate, type ReachComponent } from "./reach.ts";
import { findEarlyCalls } from "./initialization.ts";
import { kilnTypes, lowerUi, type ComponentDecl, type UiDiagnosticCode, type UiModule, type UiNode } from "./ui.ts";
export { contains, readConfig, relativePath };
export * from "./ui.ts";
export * from "./ancestors.ts";
export * from "./boundaries.ts";
export * from "./constant-props.ts";
export type { GraphFile, GraphImport, GraphRef, GraphUnit, ProjectGraph } from "./graph.ts";
export type { RouteCode, RouteDefinition, SearchKind } from "./routes.ts";
export type { TranslationCatalog, TranslationCode } from "./translations.ts";
export type { Span } from "../ir/index.ts";
export { apiTypeUrls, isKilnTypeFile } from "./type-files.ts";
/*
 * The runtime conditions of one element's CSS and the rule for `transform` lists. A diagnostic here
 * and the target emitter have to agree on both.
 */

/** Fixed test order of state axes in generated expressions. */
export const stateOrder = ["leaving", "disabled", "focus-visible", "active", "hover", "focus", "focus-within"] as const;
export const mediaKey = (media: MediaCondition) => `${media.feature}:${media.value}`;

export interface ConditionAxis {
  id: string;
  /** `ancestor`: `.a:state` of an element above, named by `ancestorKey` in `state`. */
  kind: "class" | "media" | "state" | "ancestor";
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
  const implications = [["focus-visible", "focus"], ["focus-visible", "focus-within"], ["focus", "focus-within"]];
  const implied = implications.flatMap(([state, other]) => axes.filter(axis => axis.state === state).flatMap(from => {
    const to = axes.find(axis => axis.state === other && axis.owner === from.owner);
    return to ? [[from.id, to.id]] : [];
  }));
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

export type UiTag = Extract<UiNode, { kind: "tag" }>;

/** One reachable style of an element. */
export interface ElementWorld {
  world: ConditionWorld;
  declarations: CssModule["rules"][number]["declarations"];
}

/** Every style an element with classes can have, and the rules which make them. */
export function elementStyles(node: UiTag, css: CssIr, sheets: CssModule[]) {
  const attribute = node.attributes.class;
  if (attribute?.kind !== "classes") return;
  const entries = attribute.entries.flatMap(entry => {
    const scoped = css.modules.find(sheet => sheet.file === entry.module)?.classes[entry.name];
    return scoped ? [{ scoped, conditional: Boolean(entry.test) }] : [];
  });
  const classes = new Set(entries.map(entry => entry.scoped));
  const own = sheets.flatMap(sheet => sheet.rules.flatMap(rule =>
    rule.selectors.some(selector => classes.has(selector.scoped)) ? [{ file: sheet.file, rule }] : []));
  const states = new Set(own.flatMap(({ rule }) =>
    rule.selectors.filter(selector => classes.has(selector.scoped)).map(selector => selector.state)));
  const media = new Map(own.flatMap(({ rule }) => rule.media.map(entry => [mediaKey(entry), entry] as const)));
  const ancestors = [...new Set(own.flatMap(({ rule }) => rule.selectors.flatMap(selector =>
    selector.ancestor && classes.has(selector.scoped) ? [ancestorKey(selector.ancestor)] : [])))];
  const axes: ConditionAxis[] = [
    ...stateOrder.filter(state => states.has(state) && (state !== "disabled" || node.attributes.disabled))
      .map(state => ({ id: `s:${state}`, kind: "state" as const, state })),
    ...ancestors.map(key => ({ id: `a:${key}`, kind: "ancestor" as const, state: key })),
    ...entries.flatMap((entry, i) => entry.conditional ? [{ id: `c:${i}`, kind: "class" as const }] : []),
    ...[...media].map(([key, entry]) => ({ id: `m:${key}`, kind: "media" as const, media: entry })),
  ];
  // More axes than the emitter allows are its own error.
  if (axes.length > 12) return;
  const starting = own.some(({ rule }) => rule.phase === "starting") ? [false, true] : [false];
  const worlds: ElementWorld[] = [];
  for (const world of reachableWorlds(axes)) {
    const active = entries.filter((entry, i) => !entry.conditional || world.bits.has(`c:${i}`));
    const present = [...states].filter(state => world.bits.has(`s:${state}`));
    for (const phase of starting) {
      worlds.push({ world, declarations: cascade({ ...css, modules: sheets }, {
        classes: active.map(entry => entry.scoped), states: present, leaving: present.includes("leaving"),
        ancestors: ancestors.filter(key => world.bits.has(`a:${key}`)),
        starting: phase, width: world.width, height: world.height, reducedMotion: world.reducedMotion }) });
    }
  }
  return { own, axes, worlds };
}

/** Calls `visit` for every primitive element of the screens, with the sheets its module imports. */
export function forEachPrimitive(views: UiModule[], css: CssIr, visit: (node: UiTag, sheets: CssModule[]) => void) {
  for (const view of views) {
    const imported = new Set(view.imports.flatMap(entry => entry.css ? [entry.css] : []));
    const sheets = css.modules.filter(sheet => imported.has(sheet.file));
    const walk = (node: UiNode): void => {
      if (node.kind === "fragment") node.children.forEach(walk);
      else if (node.kind === "conditional") [node.yes, node.no].forEach(walk);
      else if (node.kind === "callback") walk(node.body);
      else if (node.kind === "tag") {
        if (node.category === "primitive") visit(node, sheets);
        for (const value of Object.values(node.attributes)) if (value.kind === "node") walk(value.node);
        node.children.forEach(walk);
      }
    };
    for (const component of view.components) walk(component.body);
  }
}

/**
 * KCSS0018: elements whose `transform` is animated, by a `transition` or by `@keyframes`, and has
 * reachable values with function lists which cannot be interpolated. Returns the two of each.
 */
export function incompatibleTransitions(views: UiModule[], css: CssIr) {
  const found: { module: string; first: string; second: { css: string; span: { start: number; end: number } } }[] = [];
  const seen = new Set<object>();
  forEachPrimitive(views, css, (node, sheets) => {
    const styles = elementStyles(node, css, sheets);
    if (!styles) return;
    const keyframes = sheets.flatMap(sheet => sheet.keyframes);
    let animated = false;
    const values: { value: ElementWorld["declarations"][string]; file: string }[] = [];
    const sourceOf = (value: ElementWorld["declarations"][string]) =>
      styles.own.find(({ rule }) => rule.declarations.transform === value)?.file;
    for (const { declarations } of styles.worlds) {
      if (declarations.display?.css === "none") continue;
      const { transitions, animations } = motion(declarations, keyframes);
      animated ||= transitions.some(transition =>
        transition.property === "transform" && (transition.durationMs > 0 || transition.delayMs > 0));
      if (declarations.transform) values.push({ value: declarations.transform, file: sourceOf(declarations.transform)! });
      for (const animation of animations) for (const frame of animation.frames) {
        const value = frame.declarations.transform;
        if (!value) continue;
        animated = true;
        const file = sheets.find(sheet => sheet.keyframes.some(entry => entry.frames.includes(frame)))!.file;
        values.push({ value, file });
      }
    }
    if (!animated) return;
    const lists = values.map(entry => transformFunctions(entry.value.css));
    for (const [index, list] of lists.entries()) {
      const other = lists.findIndex(earlier => !compatibleTransforms([earlier, list]));
      if (other < 0 || other >= index) continue;
      const second = values[index];
      if (seen.has(second.value)) return;
      seen.add(second.value);
      found.push({ module: second.file, first: values[other].value.css, second: second.value });
      return;
    }
  });
  return found;
}

export interface Diagnostic {
  code: "KFR0001" | "KFR0002" | "KFR0003" | "KFR0004" | "KFR0005" | "KFR0006" | "KFR0007" | "KFR0008" | "KFOC0005" | "KTGT0001" | CssDiagnostic["code"] | TranslationCode | RouteCode | LogicDiagnostic["code"] | UiDiagnosticCode;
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
  /** Помощники для проверок цели: замыкания над интерналами разбора, без копирования логики. */
  cssChecks?: CssCheckContext;
  /** Тексты файлов маршрутов и переводов, ключ — путь из их span (точные позиции возможностей проекта). */
  sources?: Record<string, string>;
  /** Граф объявлений; есть, только если сборка может свернуть ветки (`usePlatform`, `useTvMode`). */
  graph?: ProjectGraph;
  /** Бинарные файлы шрифтов из `@font-face`: `assetName` → байты файла. */
  fontAssets?: Record<string, Uint8Array>;
}

export interface CssCheckContext {
  ir: CssIr;
  sources: Record<string, string>;
  /** Примитивные узлы, у которых есть прямой потомок. */
  parents: JsxNode[];
  classesOf(node: JsxNode): string[] | undefined;
  matching(classes: string[]): { file: string; rule: CssModule["rules"][number] }[];
  hasInFlowChild(node: JsxNode): boolean;
  primitiveChildren(node: JsxNode): JsxNode[];
}

export function finalizeDiagnostics(diagnostics: Diagnostic[]): Diagnostic[] {
  return [...new Map(diagnostics.map(d => [JSON.stringify(d), d])).values()]
    .sort((a, b) => compareText(a.file, b.file) || a.line - b.line || a.column - b.column || compareText(a.message, b.message));
}

export interface Manifest {
  version: 1;
  cliVersion: string;
  irVersion: number;
  target: string;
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

export function analyze(configPath: string, typeUrls: readonly URL[] = apiTypeUrls): FrontendResult {
  const result: FrontendResult = { ir: { version: irVersion, modules: [] }, diagnostics: [], inputFiles: [] };
  const { diagnostics } = result;
  const typeFiles = new Set(typeUrls.map(url => resolve(fileURLToPath(url))));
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
  const canonical = canonicalPaths(sourceRoot);
  const fileName = (file: string) => relativePath(sourceRoot, canonical(file));
  const cssInputs = new Map<string, CssInput>();
  const cssAbsolutePaths = new Map<string, string>();
  const uiSources = new Map<string, string>();
  const reachComponents: ReachComponent[] = [];
  let reach: ReachCandidate[] = [];
  const cssReferences: {
    module: string; name: string; attribute: JsxNode["attributes"][number]; span: Span; source: string;
  }[] = [];
  const staticClasses = new Map<JsxNode["attributes"][number], number>();
  const directChildren = new Map<JsxNode, JsxNode[]>();
  const jsxNodes: JsxNode[] = [];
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
          if (!isKilnTypeFile(file, typeFiles)) inputs.add(file);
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
        // Пакет workspace TypeScript тоже считает внешней библиотекой; по реальному пути это исходники.
        return source && !program.isSourceFileDefaultLibrary(source) && (!program.isSourceFileFromExternalLibrary(source) ||
          !isPackageFile(file) && !/\.d(?:\.[\w-]+)?\.[cm]?ts$/.test(file) && !isKilnTypeFile(file, typeFiles))
          ? [[String(file), source] as const] : [];
      }));
      function matchesType(type: TsType, kind: "string" | "number" | "boolean") {
        const target = kind === "string" ? checker.getStringType() : kind === "number" ? checker.getNumberType() : checker.getBooleanType();
        return !(type.flags & (TypeFlags.Any | TypeFlags.Never)) && checker.isTypeAssignableTo(type, target);
      }
      // KILN-31: один файл — один модуль, под каким бы путём программа его ни открыла.
      const instances = new Map<string, string>();
      for (const file of applicationFiles.keys()) {
        const name = canonical(file);
        if (!instances.has(name) || file === name) instances.set(name, file);
      }
      const instanceOf = (file: string) => instances.get(canonical(file)) ?? file;
      const inSourceRoot = (file: string) => contains(sourceRoot, canonical(file));
      const isProjectCode = (file: string) => applicationFiles.has(file) && /\.tsx?$/.test(file) &&
        !/\.d(?:\.[\w-]+)?\.[cm]?ts$/.test(file) && !isKilnTypeFile(file, typeFiles) && !isPackageFile(file);

      /** Файл только с типами: кода в нём нет, но цель берёт из него объявления типов. */
      const typesOnly = (file: string) => {
        const source = applicationFiles.get(file);
        return Boolean(source && isProjectCode(file)) && source!.statements.every(statement =>
          ast.isTypeAliasDeclaration(statement) || ast.isInterfaceDeclaration(statement) ||
          ast.isImportDeclaration(statement) || ast.isExportDeclaration(statement) && statement.isTypeOnly);
      };
      /** Импорты и переэкспорты файла, от которых в выводе что-то должно остаться. */
      function valueReferences(source: ast.SourceFile) {
        const found: { specifier: ast.StringLiteral; names: ast.Identifier[] | undefined }[] = [];
        source.forEachChild(node => {
          if ((ast.isImportDeclaration(node) || ast.isExportDeclaration(node)) && node.moduleSpecifier &&
              ast.isStringLiteral(node.moduleSpecifier)) {
            const target = importedFile(node.moduleSpecifier, source.fileName);
            if (target && typesOnly(target)) return void found.push({ specifier: node.moduleSpecifier, names: [] });
          }
          if (ast.isImportDeclaration(node) && ast.isStringLiteral(node.moduleSpecifier)) {
            const clause = node.importClause;
            if (clause?.phaseModifier === ast.SyntaxKind.TypeKeyword) return;
            const bindings = clause?.namedBindings;
            const names = clause && [
              ...(clause.name ? [clause.name] : []),
              ...(bindings && ast.isNamedImports(bindings)
                ? bindings.elements.filter(element => !element.isTypeOnly).map(element => element.name)
                : bindings ? [bindings.name] : []),
            ];
            if (names && !names.length && bindings && ast.isNamedImports(bindings)) return;
            found.push({ specifier: node.moduleSpecifier, names });
          } else if (ast.isExportDeclaration(node) && node.moduleSpecifier && ast.isStringLiteral(node.moduleSpecifier)) {
            if (node.isTypeOnly) return;
            const clause = node.exportClause;
            const names = clause && ast.isNamedExports(clause)
              ? clause.elements.filter(element => !element.isTypeOnly).map(element => element.name as ast.Identifier)
              : undefined;
            if (names && !names.length) return;
            found.push({ specifier: node.moduleSpecifier, names });
          }
        });
        return found;
      }
      const importedFile = (specifier: ast.StringLiteral, from: string) => {
        const resolved = program.getResolvedModuleFromModuleSpecifier(specifier, from);
        return resolved && instanceOf(resolved.resolvedFileName);
      };

      // Всё под `sourceRoot` плюс то, что код проекта импортирует по значению из других папок.
      // Внешняя папка не обходится и корней не даёт.
      const compiled = new Set([...instances.values()].filter(file => inSourceRoot(file) && !isPackageFile(file)));
      const roots = [...compiled].filter(file => file.endsWith(".tsx") || Boolean(routeRoot && contains(routeRoot, file)))
        .concat((config.logic ?? []).filter(file => applicationFiles.has(file)).map(instanceOf));
      const visited = new Set(roots);
      for (const file of roots) {
        for (const { specifier } of valueReferences(applicationFiles.get(file)!)) {
          const target = importedFile(specifier, file);
          if (!target || visited.has(target) || !isProjectCode(target)) continue;
          visited.add(target);
          compiled.add(target);
          roots.push(target);
        }
      }
      /** Путь `*.module.css` из исходников проекта: относительный или через псевдоним `paths`. */
      const cssPath = (specifier: string, from: string) => {
        if (!specifier.endsWith(".module.css")) return;
        if (specifier.startsWith(".")) return resolve(dirname(from), specifier);
        const alias = resolvePathAlias(program.getCompilerOptions(), specifier);
        return alias && !isPackageFile(alias) ? alias : undefined;
      };
      const compiledFiles = [...compiled].sort((a, b) => compareText(fileName(a), fileName(b)));

      const routeComponents = new Map<string, ast.Node>();
      if (routeRoot) {
        result.routes = compileRoutes(routeRoot, sourceRoot, fileName, file => compiled.has(instanceOf(file)), applicationFiles, node => {
          const symbol = checker.getSymbolAtLocation(node);
          const resolved = symbol && (symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol);
          return resolved && { name: resolved.name, declaration: resolved.declarations[0]?.resolve() };
        }, (node, kind) => matchesType(checker.getTypeAtLocation(node), kind), node => {
          // The same test as the parameters of `Screen_X`: one without `?` has no default. `children` has one.
          const signature = checker.getTypeAtLocation(node)?.getCallSignatures()[0];
          return signature?.parameters.length ? checker.getPropertiesOfType(checker.getParameterType(signature, 0))
            .filter(prop => prop.name !== "children" && !(prop.flags & SymbolFlags.Optional))
            .map(prop => prop.name).sort(compareText) : [];
        }, diagnostics, routeComponents);
      }
      for (const file of sourceFiles.sort(compareText)) {
        if (!applicationFiles.has(file)) {
          diagnostics.push({
            code: "KFR0003", level: "error", file: fileName(file), line: 1, column: 1,
            message: "Source file is missing from the TypeScript project.",
          });
        }
      }

      // KILN-19a/1: .tsx-файлы с компонентами (в т.ч. с амбиентными адаптерами, без представления).
      // Компонент-лесс .tsx, импортируемый экраном, понижается как логический модуль.
      const componentAbsFiles = new Set<string>();
      for (const file of applicationFiles.keys()) {
        if (!isKilnTypeFile(file, typeFiles)) inputs.add(file);
        collect(program.getSyntacticDiagnostics(file));
        collect(program.getSemanticDiagnostics(file));
      }
      // The type of `component` refuses such a screen too, for the editor; its text does not name the props.
      for (const own of diagnostics.filter(item => item.code === "KROUTE0004")) {
        for (let index = diagnostics.length - 1; index >= 0; index--) {
          const item = diagnostics[index];
          if (item.code === "KFR0001" && item.message.startsWith("TS2322:") && item.file === own.file &&
              item.span!.start >= own.span!.start && item.span!.end <= own.span!.end) diagnostics.splice(index, 1);
        }
      }
      // KILN-32: свои хуки и значения уровня модуля — до разбора модулей: им нужен весь проект.
      const hooks = findHooks(checker, new Map(compiledFiles.map(file => [file, applicationFiles.get(file)!])), typeFiles);
      const reactive = findUntrackedReads(checker, new Map(compiledFiles.map(file => [file, applicationFiles.get(file)!])),
        typeFiles, hooks).map(problem => ({ ...problem, code: "KLOG0027" as const }));
      const early = compiledFiles.flatMap(file => findEarlyCalls(checker, applicationFiles.get(file)!)
        .map(problem => ({ ...problem, file, code: "KLOG0028" as const })));
      for (const problem of [...hooks.problems.map(problem => ({ ...problem, code: "KLOG0026" as const })), ...reactive, ...early]) {
        const source = applicationFiles.get(problem.file)!;
        const where = { file: fileName(problem.file), start: problem.node.getStart(source), end: problem.node.getEnd() };
        const { line, character } = source.getLineAndCharacterOfPosition(where.start);
        diagnostics.push({ code: problem.code, level: "error", file: where.file, line: line + 1, column: character + 1,
          message: problem.message, span: where });
      }
      const kilnExport = (node: ast.Node) => {
        let symbol = checker.getSymbolAtLocation(node);
        if (symbol && symbol.flags & SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
        const declared = symbol?.declarations[0]?.resolve()?.getSourceFile().fileName;
        return declared !== undefined && isKilnTypeFile(declared, typeFiles) ? symbol!.name : undefined;
      };
      for (const problem of checkSearch(checker, new Map(compiledFiles.map(file => [file, applicationFiles.get(file)!])),
        result.routes ?? [], routeComponents, kilnExport)) {
        const source = applicationFiles.get(problem.file)!;
        const where = { file: fileName(problem.file), start: problem.node.getStart(source), end: problem.node.getEnd() };
        const { line, character } = source.getLineAndCharacterOfPosition(where.start);
        diagnostics.push({ code: "KROUTE0005", level: "error", file: where.file, line: line + 1, column: character + 1,
          message: problem.message, span: where });
      }
      for (const file of compiledFiles) {
        const source = applicationFiles.get(file)!;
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
          const intrinsic = tag && ast.isIdentifier(tag.tagName) && /^[a-z]/.test(name) ? name : undefined;
          const primitive = intrinsic ? htmlTags[intrinsic] ?? "Box" : primitives.find(candidate => candidate === canonicalName);
          // Провайдер контекста раскладки не создаёт: для проверок CSS это фрагмент.
          const provides = Boolean(tag && symbol && hooks.contexts.has(unalias(symbol).id));
          const entry: JsxNode = {
            kind: tag && !provides ? primitive ? "primitive" : "component" : "fragment",
            name: primitive ?? name,
            ...(intrinsic ? { tag: intrinsic } : {}),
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
          jsxNodes.push(entry);
          if (intrinsic !== "svg" && !ast.isJsxSelfClosingElement(node)) {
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
          // KILN-19a/5: функция с JSX и именем со строчной буквы — не компонент Kiln.
          if (name && /^[a-z]/.test(name.text)) {
            const { line, character } = source.getLineAndCharacterOfPosition(declaration.getStart(source));
            diagnostics.push({
              code: "KLOG0024", level: "error", file: module.file, line: line + 1, column: character + 1,
              message: `Function ${name.text} returns JSX but has a lowercase name: it is not a component. Make it a component — use an uppercase first letter.`,
              span: span(declaration),
            });
            return;
          }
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
              const fromKiln = declFile !== undefined && isKilnTypeFile(declFile, typeFiles);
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
            const sheet = cssPath(reference, file);
            if (sheet !== undefined) {
              const css = canonical(sheet);
              if (statSync(css, { throwIfNoEntry: false })?.isFile()) {
                inputs.add(css);
                const name = fileName(css);
                if (!module.cssModules.includes(name)) module.cssModules.push(name);
                if (!cssInputs.has(name)) {
                  cssInputs.set(name, { file: name, source: readFileSync(css, "utf8") });
                  cssAbsolutePaths.set(name, css);
                }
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
            if (deprecatedImports.has(reference)) {
              const { line, character } = source.getLineAndCharacterOfPosition(specifier.getStart(source));
              diagnostics.push({
                code: "KFR0006", level: "error", file: module.file, line: line + 1, column: character + 1,
                message: `Import from ${reference} is deprecated; use "@plasma-media/kiln".`,
                span: span(specifier),
              });
            }
            if (reference === "@plasma-media/kiln" && ast.isImportDeclaration(node)) {
              const bindings = node.importClause?.namedBindings;
              for (const element of bindings && ast.isNamedImports(bindings) ? bindings.elements : []) {
                const imported = element.propertyName ?? element.name;
                const replacement = removedPrimitives[imported.getText(source)];
                if (!replacement) continue;
                const { line, character } = source.getLineAndCharacterOfPosition(imported.getStart(source));
                diagnostics.push({
                  code: "KFR0006", level: "error", file: module.file, line: line + 1, column: character + 1,
                  message: `${imported.getText(source)} is gone from "@plasma-media/kiln": write ${replacement}.`,
                  span: span(imported),
                });
              }
            }
            const resolved = program.getResolvedModuleFromModuleSpecifier(specifier, file);
            module.imports.push({ specifier: reference, file: resolved &&
              reference !== "@plasma-media/kiln" && !deprecatedImports.has(reference) ? fileName(resolved.resolvedFileName) : null });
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
          uiSources.set(module.file, source.getFullText());
          const view = uiDeclarations.length ? lowerUi(program, checker, { file: module.file, absoluteFile: file, source },
            fileName, uiDeclarations, cssBindings, diagnostics, typeFiles, config.contractsPackage, hooks) : undefined;
          if (view) (result.ui ??= []).push(view);
          if (view) reachComponents.push(...uiDeclarations.map(item => ({ file: module.file, ...item })));
        }
        // KILN-19a/1: файл с компонентами не кандидат в логические модули (даже без представления).
        // Локальный (без export) компонент — тоже компонент: файл понижает парсер UI.
        if (module.components.length > 0 || uiDeclarations.length > 0) componentAbsFiles.add(file);
      }

      // A project without a group has nothing to be unreachable from.
      if (reachComponents.some(item => item.declaration.getSourceFile().text.includes("FocusGroup"))) {
        reach = findUnreachable(checker, reachComponents, (result.routes ?? []).map(route => route.component),
          declaration => isKilnTypeFile(declaration.getSourceFile().fileName, typeFiles));
      }

      // Collect logic modules: explicit config.logic + value-imported .ts files under sourceRoot
      // reachable from screens (.tsx) and routes (routeRoot).
      const logicQueue: string[] = [];
      const logicSelected = new Set<string>();
      const isLogicCandidate = (absFile: string) =>
        compiled.has(absFile) &&
        (/\.ts$/.test(absFile) || /\.tsx$/.test(absFile)) &&
        !absFile.endsWith(".d.ts") &&
        !(routeRoot && contains(routeRoot, absFile)) &&
        // KILN-19a/1: .tsx-файл с компонентами не дублируется в логику;
        // компонент-лесс .tsx, импортируемый экраном, понижается как логический модуль.
        (!absFile.endsWith(".tsx") || !componentAbsFiles.has(absFile));

      const enqueueLogic = (absFile: string) => {
        if (isLogicCandidate(absFile) && !logicSelected.has(absFile)) {
          logicSelected.add(absFile);
          logicQueue.push(absFile);
        }
      };

      for (const explicit of config.logic ?? []) {
        if (applicationFiles.has(explicit)) enqueueLogic(instanceOf(explicit));
      }

      const collectValueImports = (fromFile: string) => {
        for (const { specifier } of valueReferences(applicationFiles.get(fromFile)!)) {
          const target = importedFile(specifier, fromFile);
          if (target) enqueueLogic(target);
        }
      };

      for (const file of compiledFiles) {
        if (file.endsWith(".tsx") || Boolean(routeRoot && contains(routeRoot, file))) collectValueImports(file);
      }
      while (logicQueue.length > 0) collectValueImports(logicQueue.shift()!);

      // KILN-33: файл с типами и кодом, на который ссылаются только за типами (`import type`,
      // `export type`, `import("…")`): в вывод идут объявления типов, код — нет.
      const typeSelected = new Set<string>();
      const specifiers = (source: ast.SourceFile) => {
        const found: ast.StringLiteral[] = [];
        const walk = (node: ast.Node): void => {
          const specifier = ast.isImportDeclaration(node) || ast.isExportDeclaration(node) ? node.moduleSpecifier
            : ast.isImportTypeNode(node) && ast.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined;
          if (specifier && ast.isStringLiteral(specifier)) found.push(specifier);
          node.forEachChild(walk);
        };
        walk(source);
        return found;
      };
      const typeQueue = compiledFiles.filter(file => file.endsWith(".tsx") || logicSelected.has(file) ||
        Boolean(routeRoot && contains(routeRoot, file)));
      for (const file of typeQueue) {
        for (const specifier of specifiers(applicationFiles.get(file)!)) {
          const target = importedFile(specifier, file);
          if (!target || typeSelected.has(target) || logicSelected.has(target) || componentAbsFiles.has(target) ||
              !isProjectCode(target) || Boolean(routeRoot && contains(routeRoot, target))) continue;
          typeSelected.add(target);
          typeQueue.push(target);
          if (!compiled.has(target)) { compiled.add(target); compiledFiles.push(target); }
        }
      }

      // Один модуль вывода на файл: имена внешней папки не должны лечь на чужие.
      const outputKeys = new Map<string, string>();
      for (const file of compiledFiles) {
        const name = fileName(file);
        const key = outputName(name).replace(/\.tsx?$/, "").replace(/[^A-Za-z0-9_/]/g, "_").toLowerCase();
        const other = outputKeys.get(key);
        if (other !== undefined && (name.startsWith("../") || other.startsWith("../"))) {
          diagnostics.push({ code: "KFR0008", level: "error", file: name, line: 1, column: 1,
            message: `Modules ${other} and ${name} get the same output name; rename one of them.` });
        }
        outputKeys.set(key, name);
      }

      // Страховка: импорт по значению без файла в выводе — ошибка, а не тихо потерянный код.
      const failedLines = new Set(diagnostics.filter(item => item.level === "error").map(item => `${item.file}:${item.line}`));
      const isValue = (node: ast.Node) => {
        let symbol = checker.getSymbolAtLocation(node);
        if (symbol && symbol.flags & SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
        return !symbol || Boolean(symbol.flags & SymbolFlags.Value);
      };
      for (const file of compiledFiles.filter(file => visited.has(file) && !isKilnTypeFile(file, typeFiles))) {
        diagnostics.push(...reservedNames(applicationFiles.get(file)!, fileName(file)));
      }
      // Только то, что попадает в вывод: `.ts`, до которого не доходит ни один импорт, не выводится.
      for (const file of compiledFiles.filter(file => visited.has(file))) {
        const source = applicationFiles.get(file)!;
        for (const { specifier, names } of valueReferences(source)) {
          const reference = specifier.text;
          if (reference === "@plasma-media/kiln" || deprecatedImports.has(reference)) continue;
          // Относительный и псевдонимный `*.module.css` разобраны выше.
          if (cssPath(reference, file) !== undefined) continue;
          const resolved = program.getResolvedModuleFromModuleSpecifier(specifier, file);
          const target = resolved && instanceOf(resolved.resolvedFileName);
          if (target && (compiled.has(target) && isProjectCode(target) || isKilnTypeFile(target, typeFiles))) continue;
          if (names && !names.some(isValue)) continue;
          if (!names && target && /\.d(?:\.[\w-]+)?\.[cm]?ts$/.test(target)) {
            const symbol = checker.getSymbolAtLocation(specifier);
            if (symbol && !checker.getExportsOfModule(symbol).some(item => item.flags & SymbolFlags.Value)) continue;
          }
          const reason = !target ? "it does not resolve to a source file"
            : isPackageFile(target) ? "it belongs to a package in node_modules"
            : /\.d(?:\.[\w-]+)?\.[cm]?ts$/.test(target) ? "it resolves to a declaration file without an implementation"
            : !/\.tsx?$/.test(target) ? "only .ts, .tsx and *.module.css files are compiled"
            : "the file is not part of the TypeScript project";
          const where = { file: fileName(file), start: specifier.getStart(source), end: specifier.getEnd() };
          const { line, character } = source.getLineAndCharacterOfPosition(where.start);
          if (failedLines.has(`${where.file}:${line + 1}`)) continue;
          diagnostics.push({ code: "KFR0007", level: "error", file: where.file, line: line + 1, column: character + 1,
            message: `Import of ${reference} has no file in the output: ${reason}. Use "import type" if only types are needed.`,
            span: where });
        }
      }

      // В графе то же, что собирается: всё под `sourceRoot`, достижимое из внешних папок и маршруты.
      const projectFiles = new Map([...applicationFiles].filter(([file]) => !/\.d\.[cm]?ts$/.test(file) &&
        !isKilnTypeFile(file, typeFiles) && (compiled.has(file) || Boolean(routeRoot && contains(routeRoot, file)))));
      if ([...projectFiles.values()].some(source => /usePlatform|useTvMode/.test(source.getFullText()))) {
        result.graph = buildGraph(program, checker, projectFiles, fileName, importedFile, cssPath);
      }

      if (logicSelected.size > 0 || typeSelected.size > 0) {
        const logicInputs: LogicSourceInput[] = [...logicSelected, ...typeSelected]
          .sort((a, b) => compareText(fileName(a), fileName(b)))
          .map(absFile => ({
            file: fileName(absFile),
            absoluteFile: absFile,
            source: applicationFiles.get(absFile)!,
            ...(typeSelected.has(absFile) ? { typesOnly: true as const } : {}),
          }));
        const lowered = new Map<string, LogicModule>();
        for (const absFile of logicSelected) {
          if (!hooks.files.has(absFile)) continue;
          const view = lowerUi(program, checker, { file: fileName(absFile), absoluteFile: absFile, source: applicationFiles.get(absFile)! },
            fileName, [], new Map(), diagnostics, typeFiles, config.contractsPackage, hooks)!;
          (result.ui ??= []).push(view);
          lowered.set(view.file, view.logic);
        }
        const logicResult = analyzeLogicProject(program, checker, logicInputs, fileName, lowered, kilnTypes(typeFiles),
          node => hooks.hooks.has(node));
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
  // The rules of blocks and scrolling hold without any CSS file too: a `div` is a block anyway.
  if (cssInputs.size || result.ui?.length) {
    const fontAssets: Record<string, Uint8Array> = Object.create(null);
    const compiled = compileCss([...cssInputs.values()], theme, {
      resolveFont: (cssFile, url) => {
        const absCss = cssAbsolutePaths.get(cssFile);
        if (!absCss) return null;
        const clean = url.split(/[?#]/)[0];
        const absFont = canonical(resolve(dirname(absCss), clean));
        const exists = Boolean(statSync(absFont, { throwIfNoEntry: false })?.isFile());
        if (!exists) return { file: relativePath(config.directory, absFont), exists: false };
        inputs.add(absFont);
        const bytes = readFileSync(absFont);
        const contentHash = createHash("sha256").update(bytes).digest("hex");
        const contentHeight = fontContentHeight(bytes);
        const ext = clean.toLowerCase().endsWith(".otf") ? ".otf" : ".ttf";
        fontAssets[`font_${contentHash.slice(0, 16)}${ext}`] = bytes;
        return { file: relativePath(config.directory, absFont), exists: true, contentHash, ...(contentHeight ? { contentHeight } : {}) };
      },
    });
    if (Object.keys(fontAssets).length) result.fontAssets = fontAssets;
    if (cssInputs.size) {
      result.css = compiled.ir;
      result.cssSources = Object.fromEntries([...cssInputs].map(([file, input]) => [file, input.source]));
    }
    diagnostics.push(...compiled.diagnostics);
    diagnostics.push(...reachDiagnostics(reach, result.ui ?? [], compiled.ir));
    // Every name which `data-theme` can take has a block; `:root` has no name.
    const declaredThemes = compiled.ir.themes?.themes ?? {};
    for (const view of result.ui ?? []) {
      for (const use of view.themeUses ?? []) {
        for (const name of use.names.filter(name => !Object.hasOwn(declaredThemes, name))) {
          diagnostics.push(cssDiagnostic("KCSS0032", { reason: `there is no [data-theme="${name}"] block. ` +
            `Hint: declare it, or list it with the values of :root: :root, [data-theme="${name}"] { … }.` },
            view.file, view.source, use.span));
        }
      }
    }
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
    resolveElements(result.ui ?? [], compiled.ir, (code, reason, file, value) =>
      diagnostics.push(cssDiagnostic(code, { reason }, file,
        cssInputs.get(file)?.source ?? result.sources?.[file] ?? uiSources.get(file)!, value.span)),
      (file, start) => {
        for (const entry of jsxNodes) if (entry.span.file === file && entry.span.start === start) entry.name = "Scroll";
      });
    for (const problem of findAncestors(result.ui ?? [], compiled.ir, jsxNodes).problems) {
      diagnostics.push(cssDiagnostic("KCSS0035", { selector: problem.selector, reason: problem.reason },
        problem.file, cssInputs.get(problem.file)!.source, problem.span));
    }
    for (const problem of findNestedControls(result.ui ?? [], (result.routes ?? []).map(route => route.component))) {
      const line = (view: UiModule, at: number) => view.source.slice(0, at).split("\n");
      const before = line(problem.view, problem.span.start);
      const through = problem.through.length ? ` (${problem.through.map(name => `<${name}>`).join(" → ")})` : "";
      diagnostics.push({ code: "K129", level: "error", file: problem.view.file, line: before.length,
        column: before.at(-1)!.length + 1, span: problem.span,
        message: `<${problem.inner}> inside a <button>: HTML does not allow it. The outer <button> is at ` +
          `${problem.outer.view.file}:${line(problem.outer.view, problem.outer.span.start).length}${through}. ` +
          "Hint: put the two side by side in a <div>." });
    }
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
      // A `div` with `display: block` is a block container; what it cannot repeat is KCSS0027.
      if (!hasInFlowChild(node) || display!.css === "block" && ["Box", "Scroll", "Overlay"].includes(node.name)) continue;
      const declaration = rules.find(({ rule }) => rule.declarations.display === display)!;
      diagnostics.push(cssDiagnostic("KCSS0002", { property: "display", value: display.css },
        declaration.file, cssInputs.get(declaration.file)!.source, display.span));
    }

    // Scroll position properties work only on the two scrolling elements.
    for (const node of jsxNodes) {
      if (node.kind !== "primitive" || node.name === "VirtualList" || node.name === "Scroll") continue;
      const classes = node.attributes.find(attribute => attribute.name === "class")?.cssClasses?.map(item => item.scoped);
      if (!classes?.length) continue;
      for (const { file, rule } of matching(classes)) {
        for (const [property, value] of Object.entries(rule.declarations)) {
          if (property !== "scroll-snap-type" && property !== "scroll-behavior" && !property.startsWith("scroll-padding-")) continue;
          diagnostics.push(cssDiagnostic("KCSS0020", {
            property: property.startsWith("scroll-padding-") ? "scroll-padding" : property,
            element: node.tag ? `<${node.tag}>` : node.name,
          }, file, cssInputs.get(file)!.source, value.span));
        }
      }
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


    if (cssInputs.size) result.cssChecks = {
      ir: compiled.ir,
      sources: result.cssSources!,
      parents: [...directChildren.keys()].filter(node => node.kind === "primitive"),
      classesOf: nodeClasses,
      matching,
      hasInFlowChild,
      primitiveChildren: directPrimitiveChildren,
    };
  }
  // Тексты файлов маршрутов и переводов: точные строки/столбцы для возможностей проекта.
  // Ключи совпадают с путями из span, чтобы collectUsage мог найти текст без знания корня проекта.
  const projectSources: Record<string, string> = {};
  const readProjectSource = (absolute: string, key: string) => {
    if (key in projectSources) return;
    try { projectSources[key] = readFileSync(absolute, "utf8"); } catch { /* файл недоступен — позиция останется 1:1 */ }
  };
  for (const route of result.routes ?? []) readProjectSource(join(config.sourceRoot, route.span.file), route.span.file);
  for (const source of result.translations?.sources ?? []) readProjectSource(join(config.directory, source.span.file), source.span.file);
  if (Object.keys(projectSources).length) result.sources = projectSources;
  result.inputFiles = [...inputs].sort(compareText);
  result.diagnostics = finalizeDiagnostics(diagnostics);
  return result;
}
