/**
 * Код чужой платформы не попадает в сборку. Удаляется то, что было достижимо от корней до
 * свёртки и недостижимо после: объявления, их импорты, переэкспорты, типы и классы CSS.
 * Корни — экспорт файлов, которые никто в проекте не импортирует, и маршруты; всё, что не было
 * достижимо и раньше, остаётся. Слов конкретных платформ здесь нет.
 */
import type { KilnTarget, TargetInput } from "./index.ts";
import { foldPlatform } from "./platform.ts";
import type { CssIr, CssModule } from "../style/index.ts";
import type { LogicExportDecl, LogicImportDecl, LogicModule } from "../logic/index.ts";
import type { CssCheckContext, GraphRef, GraphUnit, ProjectGraph, UiEdit, UiModule, UiNode } from "../parse/index.ts";
import type { JsxNode, Span } from "../ir/index.ts";

interface Unit extends GraphUnit { file: string }

interface Sweep {
  removed(unit: Unit): boolean;
  /** Объявление, в котором стоит позиция, убрано. */
  gone(file: string, pos: number): boolean;
  /** Убраны все объявления файла. */
  emptied(file: string): boolean;
  live(file: string, pos: number): boolean;
  units: Map<string, Unit[]>;
  resolve(ref: GraphRef): Unit[];
}

function sweep(graph: ProjectGraph, input: TargetInput, dead: NonNullable<TargetInput["dead"]>): Sweep {
  const units = new Map(Object.entries(graph).map(([file, info]) => [file, info.units.map(unit => ({ ...unit, file }))]));
  const all = [...units.values()].flat();
  const live = (file: string, pos: number) => !dead[file]?.some(range => pos >= range.start && pos < range.end);
  const resolve = (ref: GraphRef): Unit[] => ref.file === undefined ? []
    : (units.get(ref.file) ?? []).filter(unit => (ref.local ? unit.names : unit.exports).includes(ref.name!));

  const imported = new Set(Object.entries(graph).flatMap(([file, info]) => [
    ...info.imports.flatMap(entry => entry.target && (!entry.names.length || entry.names.some(name => !name.typeOnly))
      ? [entry.target] : []),
    // `export … from` импортирует так же, как `import`.
    ...info.units.flatMap(unit => unit.names.length ? []
      : unit.refs.flatMap(ref => ref.file && ref.file !== file && !ref.binding ? [ref.file] : [])),
  ]));
  const routes = input.routes ?? [];
  const rootFiles = new Set([...units.keys()].filter(file => !imported.has(file)));
  for (const route of routes) rootFiles.add(route.span.file);
  const roots = [
    ...all.filter(unit => rootFiles.has(unit.file) && unit.exports.length),
    ...routes.flatMap(route => (units.get(route.component.file) ?? []).filter(unit =>
      unit.names.includes(route.component.name) || unit.exports.includes(route.component.name))),
  ];

  function reach(extra: Unit[], alive: (file: string, pos: number) => boolean): Set<Unit> {
    const seen = new Set<Unit>();
    const loaded = new Set<string>();
    const queue: Unit[] = [];
    const mark = (unit: Unit) => {
      if (seen.has(unit)) return;
      seen.add(unit);
      queue.push(unit);
    };
    // Загрузка модуля выполняет его инициализаторы, как в браузере.
    const load = (file: string) => {
      if (loaded.has(file)) return;
      loaded.add(file);
      for (const unit of units.get(file) ?? []) if (unit.effect) mark(unit);
      for (const entry of graph[file]?.imports ?? []) if (entry.target && !entry.names.length) load(entry.target);
    };
    for (const unit of [...roots, ...extra]) mark(unit);
    for (const file of rootFiles) load(file);
    for (let unit = queue.pop(); unit; unit = queue.pop()) {
      load(unit.file);
      for (const ref of unit.refs) if (alive(unit.file, ref.pos)) for (const target of resolve(ref)) mark(target);
    }
    return seen;
  }

  const before = reach([], () => true);
  // Недостижимое и раньше остаётся, поэтому нужное ему — тоже.
  const after = reach(all.filter(unit => !before.has(unit)), live);
  const removed = (unit: Unit) => before.has(unit) && !after.has(unit);
  const at = (file: string, pos: number) => (units.get(file) ?? []).find(unit => pos >= unit.start && pos < unit.end);
  return {
    units, resolve, live, removed,
    gone: (file, pos) => {
      const unit = at(file, pos);
      return Boolean(unit && removed(unit));
    },
    emptied: file => Boolean(units.get(file)?.length) && units.get(file)!.every(removed),
  };
}

/** Удаление операторов из исходного текста; правки внутри удалённого пропадают. */
function cut(edits: readonly UiEdit[], units: readonly Unit[], removed: (unit: Unit) => boolean): UiEdit[] {
  const ranges: { start: number; end: number }[] = [];
  const statements = new Map<number, Unit[]>();
  for (const unit of units) statements.set(unit.statement.start, [...statements.get(unit.statement.start) ?? [], unit]);
  for (const list of statements.values()) {
    const first = list.findIndex(unit => !removed(unit));
    if (first < 0) ranges.push(list[0].statement);
    else {
      // Часть `const a = …, b = …` или `export { a, b }`: вместе с соседней запятой.
      if (first > 0) ranges.push({ start: list[0].start, end: list[first].start });
      for (let i = first + 1; i < list.length; i++) {
        if (removed(list[i])) ranges.push({ start: list[i - 1].end, end: list[i].end });
      }
    }
  }
  return [
    ...edits.filter(edit => !ranges.some(range => edit.start >= range.start && edit.end <= range.end)),
    ...ranges.map(({ start, end }) => ({ start, end, text: "" })),
  ];
}

/** Идентификаторы записей и объединений, названные в типах и выражениях. */
function typeIds(value: unknown, out: Set<string>): Set<string> {
  if (!value || typeof value !== "object") return out;
  if (Array.isArray(value)) {
    for (const item of value) typeIds(item, out);
    return out;
  }
  const node = value as Record<string, unknown>;
  if ((node.kind === "record" || node.kind === "union") && typeof node.id === "string") out.add(node.id);
  for (const key of ["recordId", "variantRecordId", "narrowedRecordId", "unionId"]) {
    if (typeof node[key] === "string") out.add(node[key] as string);
  }
  for (const item of Object.values(node)) typeIds(item, out);
  return out;
}

function pruneTypes(modules: { original: LogicModule; pruned: LogicModule; roots: unknown[] }[], sweep: Sweep) {
  const used = new Set<string>();
  const usedBefore = new Set<string>();
  for (const { original, pruned, roots } of modules) {
    typeIds([pruned.functions, pruned.vars, pruned.exports, roots], used);
    typeIds([original.functions, original.vars, original.exports, roots], usedBefore);
  }
  const declarations = modules.flatMap(({ original }) => [...original.records, ...original.unions]);
  const close = (set: Set<string>) => {
    // Поля записей и варианты объединений называют другие типы; `Set` растёт по ходу обхода.
    for (const id of set) {
      for (const decl of declarations) if (decl.id === id) typeIds(decl, set);
    }
    return set;
  };
  // Объявленный в файле тип живёт и без ссылки из IR, пока живо его объявление.
  for (const { original } of modules) {
    const types = (sweep.units.get(original.file) ?? []).filter(unit => unit.type);
    for (const decl of [...original.records, ...original.unions]) {
      const unit = types.find(item => item.names.includes(decl.name));
      if (unit ? !sweep.removed(unit) : !usedBefore.has(decl.id)) used.add(decl.id);
    }
  }
  close(used);
  for (const { original, pruned } of modules) {
    pruned.unions = original.unions.filter(union => used.has(union.id));
    pruned.records = original.records.filter(record => used.has(record.id) || Boolean(record.unionId && used.has(record.unionId)));
  }
}

function pruneCss(css: CssIr, graph: ProjectGraph, swept: Sweep): { css: CssIr; dropped: Set<string> } {
  const before = new Set<string>(), after = new Set<string>();
  const beforeModules = new Set<string>(), afterModules = new Set<string>(), whole = new Set<string>();
  for (const list of swept.units.values()) for (const unit of list) {
    for (const ref of unit.refs) {
      if (!ref.css) continue;
      const key = `${ref.css}\0${ref.className}`;
      before.add(key);
      beforeModules.add(ref.css);
      if (swept.removed(unit) || !swept.live(unit.file, ref.pos)) continue;
      after.add(key);
      afterModules.add(ref.css);
      if (ref.className === null) whole.add(ref.css);
    }
  }
  const dropped = new Set(css.modules.map(module => module.file).filter(file => {
    if (afterModules.has(file)) return false;
    const importers = Object.entries(graph).filter(([, info]) => info.imports.some(entry => entry.css === file));
    return beforeModules.has(file) || importers.length > 0 && importers.every(([name]) => swept.emptied(name));
  }));
  const modules = css.modules.filter(module => !dropped.has(module.file)).map((module): CssModule => {
    if (whole.has(module.file)) return module;
    const gone = new Set(Object.entries(module.classes).filter(([name]) => {
      const key = `${module.file}\0${name}`;
      return before.has(key) && !after.has(key);
    }).map(([, scoped]) => scoped));
    if (!gone.size) return module;
    const rules = module.rules.flatMap(rule => {
      const selectors = rule.selectors.filter(selector => !gone.has(selector.scoped) &&
        !(selector.ancestor && gone.has(selector.ancestor.scoped)));
      return !selectors.length ? [] : selectors.length === rule.selectors.length ? [rule] : [{ ...rule, selectors }];
    });
    const animations = (list: CssModule["rules"]) => new Set(list.flatMap(rule =>
      rule.declarations["animation-name"]?.animationNames ?? []));
    const kept = animations(rules), used = animations(module.rules);
    return {
      ...module, rules,
      classes: Object.fromEntries(Object.entries(module.classes).filter(([, scoped]) => !gone.has(scoped))),
      keyframes: module.keyframes.filter(frames => kept.has(frames.scoped) || !used.has(frames.scoped)),
    };
  });
  return { css: { ...css, modules }, dropped };
}

/** Проверки CSS идут по дереву разбора: убираются узлы и классы, которых в сборке нет. */
function pruneChecks(checks: CssCheckContext, css: CssIr, swept: Sweep): CssCheckContext {
  const live = (span: Span) => swept.live(span.file, span.start) && !swept.gone(span.file, span.start);
  const scoped = new Set(css.modules.flatMap(module => Object.values(module.classes)));
  const classesOf = (node: JsxNode) => {
    // Условный класс чужой ветки остаётся в дереве разбора, но не на элементе этой сборки.
    const dead = new Set(node.attributes.flatMap(attribute => attribute.cssClasses ?? [])
      .filter(item => !live(item.span)).map(item => item.scoped));
    return checks.classesOf(node)?.filter(name => scoped.has(name) && !dead.has(name));
  };
  // Узел мёртвой ветки остаётся без классов, поэтому правила цели ничего на нём не найдут.
  return { ...checks, ir: css, classesOf };
}

function prune(source: TargetInput, folded: TargetInput): { input: TargetInput; kiln: Set<string> } {
  const graph = source.graph!;
  const swept = sweep(graph, source, folded.dead ?? {});
  const kiln = new Set<string>();
  const used = new Set<string>(), usedBefore = new Set<string>();
  for (const list of swept.units.values()) for (const unit of list) {
    for (const ref of unit.refs) {
      const alive = !swept.removed(unit) && swept.live(unit.file, ref.pos);
      if (alive && ref.kiln) kiln.add(ref.kiln);
      if (!ref.binding) continue;
      const key = `${unit.file}\0${ref.binding}`;
      usedBefore.add(key);
      if (alive) used.add(key);
    }
  }
  const { css, dropped } = source.css ? pruneCss(source.css, graph, swept) : { css: source.css, dropped: new Set<string>() };

  const keeps = (file: string, imported: string, local: string, target: string | null) => {
    const declared = target === null ? [] : swept.resolve({ pos: 0, file: target, name: imported });
    if (declared.length && declared.every(unit => swept.removed(unit))) return false;
    const key = `${file}\0${local}`;
    return !usedBefore.has(key) || used.has(key);
  };
  const logicImports = (module: LogicModule): LogicImportDecl[] => module.imports.map(decl => {
    if (decl.kind !== "local" || !decl.resolvedFile) return decl;
    const names = decl.names.filter(name => keeps(module.file, name.imported, name.local, decl.resolvedFile));
    const gone = swept.emptied(decl.resolvedFile) || decl.names.length > 0 && !names.length;
    return gone ? { ...decl, names: [], resolvedFile: null } : { ...decl, names };
  });
  const declarations = (module: LogicModule): LogicModule => ({
    ...module,
    imports: logicImports(module),
    functions: module.functions.filter(fn => !swept.gone(module.file, fn.span.start)),
    vars: module.vars.filter(decl => !swept.gone(module.file, decl.span.start)),
    exports: module.exports.flatMap((decl): LogicExportDecl[] => {
      const names = decl.names.filter(name => !(swept.units.get(module.file) ?? []).some(unit =>
        !unit.names.length && unit.exports.includes(name.exported) && swept.removed(unit)));
      return names.length === decl.names.length ? [decl] : names.length ? [{ ...decl, names }] : [];
    }),
  });

  const views = folded.views.map(view => {
    const components = view.components.filter(component => !swept.gone(view.file, component.span.start));
    const imports = view.imports.map(entry => {
      if (entry.css) return dropped.has(entry.css) ? { ...entry, css: undefined, file: null, names: [] } : entry;
      if (entry.specifier === "@plasma-media/kiln" || !entry.file) return entry;
      const names = entry.names.filter(name => keeps(view.file, name.imported, name.local, entry.file));
      const gone = swept.emptied(entry.file) || entry.names.length > 0 && !names.length;
      return gone ? { ...entry, file: null, names: [] } : { ...entry, names };
    });
    return { ...view, components, imports, logic: declarations(view.logic),
      edits: cut(view.edits, swept.units.get(view.file) ?? [], unit => swept.removed(unit)) };
  });
  const modules = (folded.logic?.modules ?? []).map(declarations);

  pruneTypes([
    ...views.map((view, i) => ({ original: folded.views[i].logic, pruned: view.logic,
      roots: [view.components.map(component => [component.props, component.setup, component.body])] })),
    ...modules.map((pruned, i) => ({ original: folded.logic!.modules[i], pruned, roots: [] })),
  ], swept);

  const empty = (module: LogicModule) => !module.functions.length && !module.vars.length &&
    !module.records.length && !module.unions.length && !module.exports.length;
  // Файл убирается, только если что-то из него убрано: пустые и раньше остаются как были.
  const vanished = (file: string) => (swept.units.get(file) ?? []).some(unit => swept.removed(unit));
  const keptViews = views.filter(view => !(view.components.length === 0 && empty(view.logic) && vanished(view.file)));
  const keptModules = modules.flatMap(module => {
    if (empty(module) && vanished(module.file)) return [];
    if (!module.file.endsWith(".tsx")) return [module];
    // Веб копирует такой файл как есть, поэтому правится его текст.
    const units = swept.units.get(module.file) ?? [];
    const rewritten = (graph[module.file]?.imports ?? []).flatMap((entry): UiEdit[] => {
      if (entry.css || !entry.target && !entry.names.length) return [];
      const names = entry.names.filter(name => keeps(module.file, name.imported, name.local, entry.target));
      const removed = entry.target !== null && swept.emptied(entry.target);
      if (!removed && names.length === entry.names.length) return [];
      const values = removed ? [] : names.filter(name => !name.typeOnly);
      const named = values.filter(name => name.imported !== "default").map(name => `${name.imported} as ${name.local}`);
      const bindings = values.filter(name => name.imported === "default").map(name => name.local);
      if (named.length) bindings.push(`{ ${named.join(", ")} }`);
      return [{ start: entry.start, end: entry.end,
        text: bindings.length ? `import ${bindings.join(", ")} from ${JSON.stringify(entry.specifier)};` : "" }];
    });
    const sourceEdits = cut([...module.sourceEdits ?? [], ...rewritten], units, unit => swept.removed(unit));
    return [sourceEdits.length ? { ...module, sourceEdits } : module];
  });

  const ir = { ...source.ir, modules: source.ir.modules.flatMap(module => {
    const components = module.components.filter(component => !swept.gone(module.file, component.span.start));
    return !components.length && module.components.length ? [] : [{ ...module, components }];
  }) };

  return {
    kiln,
    input: {
      ...folded, ir, css, views: keptViews,
      logic: folded.logic && { ...folded.logic, modules: keptModules },
      cssChecks: source.cssChecks && css && pruneChecks(source.cssChecks, css, swept),
    },
  };
}

/**
 * То, что попадает в сборку платформы: ветки других свёрнуты, их объявления убраны.
 * Проект без `usePlatform()`/`useTvMode()` возвращается без изменений.
 */
export function targetInput(target: KilnTarget, source: TargetInput, platform: string): TargetInput {
  let known = targetInputs.get(source);
  if (!known) targetInputs.set(source, known = new WeakMap());
  let byPlatform = known.get(target);
  if (!byPlatform) known.set(target, byPlatform = new Map());
  let found = byPlatform.get(platform);
  if (!found) byPlatform.set(platform, found = prunedInput(target, source, platform));
  return found;
}

/** A check and the emit which follows it get one object, so that what the first works out serves the second. */
const targetInputs = new WeakMap<TargetInput, WeakMap<KilnTarget, Map<string, TargetInput>>>();

function prunedInput(target: KilnTarget, source: TargetInput, platform: string): TargetInput {
  const build = (tvMode?: boolean) => {
    const folded = foldPlatform(source, platform, tvMode);
    return (folded.views === source.views && folded.logic === source.logic) || !source.graph ? { input: folded, kiln: undefined } : prune(source, folded);
  };
  const first = build();
  const tvMode = target.tvMode?.[platform];
  if (tvMode === undefined || !source.graph) return first.input;
  // Переопределить режим может только `setTvMode` из того, что осталось в сборке.
  const setsTvMode = first.kiln ? first.kiln.has("setTvMode")
    : Object.values(source.graph).some(file => file.units.some(unit => unit.refs.some(ref => ref.kiln === "setTvMode")));
  return setsTvMode ? first.input : build(tvMode).input;
}
