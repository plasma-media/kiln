import { createHash } from "node:crypto";
import {
  cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmdirSync, rmSync, writeFileSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { analyze, apiTypeUrls, contains, finalizeDiagnostics, readConfig, relativePath, type Diagnostic, type Manifest, type RouteDefinition } from "@plasma-media/kiln-core/parse";
import { compareText, serialize, type ProjectIr } from "@plasma-media/kiln-core/ir";
import { cssSpecUrls, type CssIr } from "@plasma-media/kiln-core/style";
import type { LogicProjectIr } from "@plasma-media/kiln-core/logic";
import type { KilnTarget, TargetInput } from "@plasma-media/kiln-core/target";
import { checkTarget, targetInput } from "@plasma-media/kiln-core/target";
import { compose } from "@plasma-media/kiln-target-compose";
import { dom } from "@plasma-media/kiln-target-web";
import cliPackage from "../package.json" with { type: "json" };

/** Реестр целей: имя в --target → цель. Новая цель — папка в targets/ и строка здесь. */
const targets: Record<string, KilnTarget> = { compose, dom };

/**
 * Пути типов самого cli и имён платформ целей — ядро знает только свои файлы (KILN-18-5).
 * `package.json` цели читает TypeScript, разрешая `./platforms`: это часть компилятора, а не вход проекта.
 */
const cliTypeUrls = [
  ...["../package.json", "../types.d.ts", "../prelude.d.ts", "../jsx-runtime.d.ts"].map(file => new URL(file, import.meta.url)),
  ...["@plasma-media/kiln-target-compose/platforms", "@plasma-media/kiln-target-web/platforms"].flatMap(specifier => {
    const types = new URL(import.meta.resolve(specifier));
    return [types, new URL("./package.json", types)];
  }),
];

interface BuildOptions {
  config: string;
  target: string;
  /** Одна из платформ цели; по умолчанию первая. */
  platform?: string;
  out: string;
}

export function formatDiagnostic(diagnostic: Diagnostic): string {
  const { file, line, column, level, code, message } = diagnostic;
  return `${file}:${line}:${column}: ${level} ${code}: ${message}`;
}

/**
 * KILN-19a: в памяти IR узлы `call`/`methodCall` несут `builtin: JsBuiltinId`
 * (ключ каталога) — по нему цели выбирают вывод и полнота проверяется типами.
 * Отладочный дамп `logic-ir.json` приводится к прежнему виду (легаси-имена
 * вызовов, без `builtin` у `methodCall`), чтобы снимок сгенерированного кода
 * после пунктов 1–3 не менялся.
 */
const CATALOG_BUILTIN_TO_LEGACY: Record<string, string> = {
  "global.parseInt": "parseInt", "global.parseFloat": "parseFloat", "global.String": "stringFrom",
  "global.setTimeout": "setTimeout", "global.setInterval": "setInterval",
  "global.clearTimeout": "clearTimeout", "global.clearInterval": "clearInterval",
  "Promise.all": "promiseAll", "Promise.race": "promiseRace", "Promise.allSettled": "promiseAllSettled",
  "Array.from": "arrayFrom",
  "JSON.stringify": "jsonEncode",
  "Object.keys": "objectKeys", "Object.values": "objectValues", "Object.entries": "objectEntries", "Object.fromEntries": "objectFromEntries",
  "Number.parseInt": "parseInt", "Number.parseFloat": "parseFloat",
  "Number.isNaN": "numberIsNaN", "Number.isFinite": "numberIsFinite", "Number.isInteger": "numberIsInteger",
  "Math.floor": "mathFloor", "Math.ceil": "mathCeil", "Math.round": "mathRound", "Math.abs": "mathAbs",
  "Math.trunc": "mathTrunc", "Math.sign": "mathSign", "Math.sqrt": "mathSqrt", "Math.log": "mathLog",
  "Math.exp": "mathExp", "Math.clz32": "mathClz32", "Math.pow": "mathPow", "Math.min": "mathMin", "Math.max": "mathMax",
};

function logicIrForDump(logic: LogicProjectIr): unknown {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v !== null && typeof v === "object") {
      const obj = v as Record<string, unknown>;
      if (obj.kind === "methodCall") {
        const rest: Record<string, unknown> = {};
        for (const [k, val] of Object.entries(obj)) if (k !== "builtin") rest[k] = walk(val);
        return rest;
      }
      if (obj.kind === "call" && typeof obj.builtin === "string" && obj.builtin in CATALOG_BUILTIN_TO_LEGACY) {
        return { ...obj, builtin: CATALOG_BUILTIN_TO_LEGACY[obj.builtin] };
      }
      const out: Record<string, unknown> = {};
      // `topFunction` — служебная пометка для вывода Compose, в дамп не идёт.
      for (const [k, val] of Object.entries(obj)) if (k !== "topFunction") out[k] = walk(val);
      return out;
    }
    return v;
  };
  return walk(logic);
}

function priorOutputs(out: string): Set<string> {
  const file = join(out, "manifest.json");
  if (!existsSync(file)) {
    if (existsSync(out) && readdirSync(out).length) {
      throw new Error("Output directory is nonempty and has no Kiln manifest.");
    }
    return new Set();
  }
  const manifest = JSON.parse(readFileSync(file, "utf8")) as Manifest;
  if (manifest.version !== 1 || !Array.isArray(manifest.outputs) || !manifest.outputs.every(name =>
    typeof name === "string" && !isAbsolute(name) && !name.includes("\\")
    && name.split("/").every(segment => segment && segment !== "." && segment !== ".."))) {
    throw new Error("Invalid previous Kiln manifest.");
  }
  return new Set(manifest.outputs);
}

export function publish(out: string, outputs: ReadonlyMap<string, string | Uint8Array>): void {
  const parent = dirname(out);
  mkdirSync(parent, { recursive: true });
  const lock = join(parent, `.${basename(out)}.kiln-lock`);
  try {
    mkdirSync(lock);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error("Kiln output is locked by another build.");
    throw error;
  }
  try {
    if (lstatSync(out, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error("Kiln output must be a directory, not a symbolic link.");
    }
    const owned = priorOutputs(out);
    const staging = mkdtempSync(join(lock, "staging-"));
    const backup = join(lock, "previous");
    if (existsSync(out)) {
      for (const entry of readdirSync(out)) {
        cpSync(join(out, entry), join(staging, entry), {
          recursive: true,
          verbatimSymlinks: true,
          filter: source => !owned.has(relativePath(out, source)),
        });
      }
    }
    const oldDirectories = new Set<string>();
    for (const name of owned) {
      for (let directory = dirname(name); directory !== "."; directory = dirname(directory)) {
        oldDirectories.add(directory);
      }
    }
    for (const name of [...oldDirectories].sort((a, b) => b.length - a.length)) {
      const directory = join(staging, name);
      if (lstatSync(directory, { throwIfNoEntry: false })?.isDirectory() && readdirSync(directory).length === 0) {
        rmdirSync(directory);
      }
    }
    for (const [name, content] of outputs) {
      const path = join(staging, name);
      const segments = name.split("/");
      let directory = staging;
      for (const segment of segments.slice(0, -1)) {
        directory = join(directory, segment);
        if (!existsSync(directory)) mkdirSync(directory);
        if (!lstatSync(directory).isDirectory()) {
          throw new Error(`Generated directory conflicts with an existing entry: ${name}`);
        }
      }
      writeFileSync(path, content, { flag: "wx" });
    }

    if (existsSync(out)) renameSync(out, backup);
    try {
      renameSync(staging, out);
    } catch (error) {
      if (existsSync(backup)) renameSync(backup, out);
      throw error;
    }
    rmSync(backup, { recursive: true, force: true });
  } finally {
    // A failed rollback leaves the previous tree available for recovery.
    if (!existsSync(join(lock, "previous"))) rmSync(lock, { recursive: true, force: true });
  }
}

type Prepared = { diagnostics: Diagnostic[]; failed: true } | {
  diagnostics: Diagnostic[];
  failed: false;
  input: TargetInput;
  config: ReturnType<typeof readConfig>;
  inputFiles: string[];
  ir: ProjectIr;
  css?: CssIr;
  logic?: LogicProjectIr;
  routes?: RouteDefinition[];
};

/**
 * Ядро один раз для `check` и `build`: разбор, конфиг и TargetInput.
 * Проверку возможностей выполняет `checkTarget` (KTGT0001 + проверки самой цели) —
 * и `check`, и `build` обязаны давать одинаковые диагностики (KILN-18-R1 правка 2).
 * При ошибках разбора config не читается: `analyze` уже сообщил KFR0002.
 */
function prepare(configPath: string): Prepared {
  const { ir, diagnostics, inputFiles, css, cssSources, translations, routes, logic, logicSources, ui, cssChecks, sources, graph, fontAssets } =
    analyze(configPath, [...apiTypeUrls, ...cliTypeUrls]);
  if (diagnostics.some(diagnostic => diagnostic.level === "error")) return { diagnostics, failed: true };
  const config = readConfig(configPath);
  const input: TargetInput = {
    ir, css, cssSources, views: ui ?? [], logic, logicSources, translations, routes,
    contractsPackage: config.contractsPackage, cssChecks, sources, graph,
    ...(fontAssets ? { fontAssets } : {}),
  };
  return { diagnostics, failed: false, input, config, inputFiles, ir, css, logic, routes };
}

/**
 * `kiln check --config`: ядро один раз, затем `checkTarget` для каждой цели проекта.
 * Ничего не пишет. Цели — поле `targets` конфига, по умолчанию все из реестра.
 */
export function check(options: { config: string }): { diagnostics: Diagnostic[] } {
  const prepared = prepare(options.config);
  if (prepared.failed) return { diagnostics: prepared.diagnostics };
  const names = prepared.config.targets ?? Object.keys(targets);
  const merged = finalizeDiagnostics([
    ...prepared.diagnostics,
    ...names.flatMap(name => {
      const target = targets[name];
      if (!target) throw new Error(`Unknown target "${name}" in kiln.config.json.`);
      return target.platforms.flatMap(platform => checkTarget(target, prepared.input, platform));
    }),
  ]);
  return { diagnostics: merged };
}

function hashedInputs(directory: string, files: readonly string[]): Record<string, string> {
  return Object.fromEntries(files.map(file => [
    relativePath(directory, file), createHash("sha256").update(readFileSync(file)).digest("hex"),
  ]));
}

/**
 * `kiln inputs --config`: что читает сборка, и при ошибках разбора тоже. Файлы из внешних
 * папок известны только после разбора импортов — Gradle и Vite спрашивают их здесь (KILN-31).
 */
export function inputs(options: { config: string }): Record<string, string> {
  const { inputFiles } = analyze(options.config, [...apiTypeUrls, ...cliTypeUrls]);
  return inputFiles.length ? hashedInputs(dirname(resolve(options.config)), inputFiles) : {};
}

export function build(options: BuildOptions): { diagnostics: Diagnostic[]; manifest?: Manifest } {
  const prepared = prepare(options.config);
  if (prepared.failed) return { diagnostics: prepared.diagnostics };
  const out = resolve(options.out);
  if (prepared.inputFiles.some(file => contains(out, file)) ||
      [prepared.config.sourceRoot, prepared.config.routeRoot, prepared.config.translations].some(root => root && contains(root, out))) {
    throw new Error("Kiln output overlaps project inputs.");
  }

  const target = targets[options.target];
  if (!target) throw new Error(`Unknown target "${options.target}".`);
  const platform = options.platform ?? target.platforms[0];
  if (!target.platforms.includes(platform)) {
    throw new Error(`Unknown platform "${platform}" for target ${target.id}; expected one of: ${target.platforms.join(", ")}.`);
  }
  const merged = finalizeDiagnostics([...prepared.diagnostics, ...checkTarget(target, prepared.input, platform)]);
  if (merged.some(diagnostic => diagnostic.level === "error")) return { diagnostics: merged };
  const outputs = new Map<string, string | Uint8Array>([["ir.json", serialize(prepared.ir)]]);
  if (prepared.css) outputs.set("css-ir.json", serialize(prepared.css));
  if (prepared.routes?.length) outputs.set("routes.json", serialize(prepared.routes));
  if (prepared.logic?.modules.length) outputs.set("logic-ir.json", serialize(logicIrForDump(prepared.logic)));
  for (const [path, content] of target.emit(targetInput(target, prepared.input, platform))) outputs.set(path, content);

  const checkout = fileURLToPath(new URL("../../", import.meta.url));
  const manifest: Manifest = {
    version: 1,
    cliVersion: cliPackage.version,
    irVersion: prepared.ir.version,
    target: options.target,
    inputs: hashedInputs(prepared.config.directory, prepared.inputFiles),
    ...(prepared.css ? { cssIr: "css-ir.json" } : {}),
    compilerInputs: Object.fromEntries([...(prepared.css ? cssSpecUrls : []), ...apiTypeUrls, ...cliTypeUrls].map(url => [
      relativePath(checkout, fileURLToPath(url)), createHash("sha256").update(readFileSync(url)).digest("hex"),
    ])),
    outputs: [...outputs.keys(), "manifest.json"].sort(compareText),
  };
  outputs.set("manifest.json", serialize(manifest));
  publish(out, outputs);
  return { diagnostics: merged, manifest };
}