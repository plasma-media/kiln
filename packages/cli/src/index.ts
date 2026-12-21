import { createHash } from "node:crypto";
import {
  cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmdirSync, rmSync, writeFileSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { analyze, contains, primitiveTypeUrls, readConfig, relativePath, type Diagnostic, type FrontendResult } from "@plasma-media/kiln-frontend";
import { compareText, serialize, type JsxNode, type ProjectIr } from "@plasma-media/kiln-ir";
import { cssSpecUrls, emitCssWithMap } from "@plasma-media/kiln-css-compiler";
import { emitJsModule, emitKotlinModule } from "@plasma-media/kiln-logic";
import { emitComposeUi, identifier, uiPackage } from "./ui-compose.ts";
import { domUiPath, emitDomUi } from "./ui-dom.ts";
import { emitRoutes } from "./routes.ts";
import { emitTranslations } from "./translations.ts";
import cliPackage from "../package.json" with { type: "json" };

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

interface BuildOptions {
  config: string;
  target: Target;
  out: string;
}

export function formatDiagnostic(diagnostic: Diagnostic): string {
  const { file, line, column, level, code, message } = diagnostic;
  return `${file}:${line}:${column}: ${level} ${code}: ${message}`;
}

function countNodes(roots: JsxNode[]): number {
  return roots.reduce((count, node) => count + 1 + countNodes(node.children), 0);
}

function generate(ir: ProjectIr, target: Target, css?: FrontendResult["css"], sources?: FrontendResult["cssSources"],
  views: NonNullable<FrontendResult["ui"]> = [], logicFiles = new Set<string>(), contractsPackage = "kiln.generated.contracts"): Map<string, string> {
  const outputs = new Map<string, string>([["ir.json", serialize(ir)]]);
  const imports: string[] = [];
  if (css) {
    outputs.set("css-ir.json", serialize(css));
    if (target === "dom") {
      const emitted = emitCssWithMap(css, sources);
      outputs.set("styles.css", emitted.css + "/*# sourceMappingURL=styles.css.map */\n");
      outputs.set("styles.css.map", serialize(emitted.map));
      imports.push('import "./styles.css";');
    }
  }
  const entries: string[] = [];
  for (const view of views) {
    if (target === "compose") emitComposeUi(view, views, css, logicFiles, outputs, contractsPackage);
    else emitDomUi(view, css, outputs);
  }
  for (const module of ir.modules) {
    for (const component of module.components) {
      const compiled = views.find(view => view.file === module.file)?.components.find(item => item.name === component.name);
      if (compiled) {
        if (target === "dom") {
          const binding = `screen${entries.length}`;
          imports.push(`import { ${compiled.exportName ?? compiled.name} as ${binding} } from "./${domUiPath(module.file)}";`);
          entries.push(`  ${JSON.stringify(`${module.file}#${component.name}`)}: ${binding},`);
        }
        continue;
      }
      const name = `Screen_${identifier(component.name)}`;
      const namespace = module.file.split("/").map(segment => "m_" + identifier(segment));
      const text = JSON.stringify(`${component.name} (${countNodes(component.roots)} IR nodes)`);
      if (target === "compose") {
        outputs.set(`compose/${namespace.join("/")}/${name}.kt`, [
          `package kiln.generated.${namespace.join(".")}`,
          "",
          "import androidx.compose.material3.Text",
          "import androidx.compose.runtime.Composable",
          "",
          "@Composable",
          `fun ${name}() {`,
          `    Text(${text.replaceAll("$", "\\$")})`,
          "}",
          "",
        ].join("\n"));
      } else {
        const file = `dom/${namespace.join("/")}/${name}.tsx`;
        outputs.set(file, `export default function ${name}() {\n  return <span>{${text}}</span>;\n}\n`);
        const binding = `screen${entries.length}`;
        imports.push(`import ${binding} from "./${file}";`);
        entries.push(`  ${JSON.stringify(`${module.file}#${component.name}`)}: ${binding},`);
      }
    }
  }
  if (target === "dom") {
    if (outputs.has("dom/ui-defaults.css")) imports.unshift('import "./dom/ui-defaults.css";');
    outputs.set("index.tsx", [...imports, "", "export const screens = {", ...entries, "};", ""].join("\n"));
  }
  return outputs;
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

export function publish(out: string, outputs: ReadonlyMap<string, string>): void {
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

export function build(options: BuildOptions): { diagnostics: Diagnostic[]; manifest?: Manifest } {
  const { ir, diagnostics, inputFiles, css, cssSources, translations, routes, logic, logicSources, ui } = analyze(options.config);
  if (diagnostics.some(diagnostic => diagnostic.level === "error")) return { diagnostics };
  const config = readConfig(options.config);
  const out = resolve(options.out);
  if (inputFiles.some(file => contains(out, file)) ||
      [config.sourceRoot, config.routeRoot, config.translations].some(root => root && contains(root, out))) {
    throw new Error("Kiln output overlaps project inputs.");
  }

  const outputs = generate(ir, options.target, css, cssSources, ui, new Set(logic?.modules.map(module => module.file)), config.contractsPackage);
  if (logic?.modules.length) {
    outputs.set("logic-ir.json", serialize(logic));
    for (const mod of logic.modules) {
      if (options.target === "compose") {
        const kt = emitKotlinModule(mod);
        const dir = `compose/${kt.packageName.replaceAll(".", "/")}`;
        outputs.set(`${dir}/${kt.fileName}`, kt.code);
        outputs.set(`${dir}/${kt.fileName}.map.json`, serialize(kt.sourceMap));
      } else {
        const js = emitJsModule(mod, {
          sourcePath: mod.file,
          sourceContent: logicSources?.[mod.file],
        });
        const outPath = `dom/logic/${js.fileName}`;
        outputs.set(outPath, js.code + `//# sourceMappingURL=${basename(js.fileName)}.map\n`);
        outputs.set(`${outPath}.map`, serialize(js.sourceMap));
      }
    }
  }
  if (translations?.locales.length) emitTranslations(translations, options.target, outputs, config.contractsPackage);
  if (routes?.length) emitRoutes(routes, options.target, outputs, component => {
    const module = ir.modules.find(module => module.file === component.file);
    const screen = module?.components.find(item => item.name === component.name);
    if (!module || !screen) return undefined;
    return `${uiPackage(module.file)}.Screen_${identifier(screen.name)}`;
  }, config.contractsPackage);
  if (options.target === "dom") {
    if (translations?.locales.length) outputs.set("index.tsx", outputs.get("index.tsx")! + 'export * from "./translations.mjs";\n');
    if (routes?.length) outputs.set("index.tsx", outputs.get("index.tsx")! + 'export * from "./routes.mjs";\nexport { RouteLink, RouteOutlet } from "./route-components.tsx";\n');
  }
  const checkout = fileURLToPath(new URL("../../../", import.meta.url));
  const manifest: Manifest = {
    version: 1,
    cliVersion: cliPackage.version,
    irVersion: ir.version,
    target: options.target,
    inputs: Object.fromEntries(inputFiles.map(file => [
      relativePath(config.directory, file), createHash("sha256").update(readFileSync(file)).digest("hex"),
    ])),
    ...(css ? { cssIr: "css-ir.json" } : {}),
    compilerInputs: Object.fromEntries([...(css ? cssSpecUrls : []), ...primitiveTypeUrls].map(url => [
      relativePath(checkout, fileURLToPath(url)), createHash("sha256").update(readFileSync(url)).digest("hex"),
    ])),
    outputs: [...outputs.keys(), "manifest.json"].sort(compareText),
  };
  outputs.set("manifest.json", serialize(manifest));
  publish(out, outputs);
  return { diagnostics, manifest };
}
