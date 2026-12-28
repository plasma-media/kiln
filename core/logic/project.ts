import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { API, DiagnosticCategory } from "tsrs/sync";
import { compareText } from "../ir/index.ts";
import { analyzeLogicProject, reservedNames, type LogicAnalysisResult, type LogicSourceInput } from "./analyzer.ts";
import { KILN_LOGIC_DTS } from "./kiln-logic-dts.ts";

export interface AnalyzeSourcesOptions {
  /** Include TS diagnostics as KLOG0018/errors? Default: false (return them separately) */
  strictTs?: boolean;
}

export interface StandaloneLogicResult extends LogicAnalysisResult {
  tsDiagnostics: { file: string; line: number; column: number; code: number; message: string }[];
}

export function analyzeLogicSources(
  files: Record<string, string>,
  _options: AnalyzeSourcesOptions = {},
): StandaloneLogicResult {
  const root = mkdtempSync(join(tmpdir(), "kiln-logic-"));
  try {
    const srcDir = join(root, "src");
    mkdirSync(srcDir, { recursive: true });
    writeFileSync(join(root, "kiln-logic.d.ts"), KILN_LOGIC_DTS, "utf8");
    writeFileSync(
      join(root, "tsconfig.json"),
      JSON.stringify(
        {
          compilerOptions: {
            target: "es2022",
            module: "esnext",
            moduleResolution: "bundler",
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            lib: ["es2023", "dom"],
          },
          include: ["kiln-logic.d.ts", "src/**/*.ts"],
        },
        null,
        2,
      ),
      "utf8",
    );

    const relToAbs = new Map<string, string>();
    for (const [relPath, content] of Object.entries(files)) {
      const abs = join(srcDir, relPath);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, content, "utf8");
      relToAbs.set(relPath, abs);
    }

    const tsconfigPath = join(root, "tsconfig.json");
    const api = new API({ cwd: root });
    try {
      const snapshot = api.createSnapshot({ openProjects: [tsconfigPath] });
      try {
        const project = snapshot.getConfiguredProject(tsconfigPath);
        if (!project) throw new Error("Failed to open temporary tsrs project.");
        const { program, checker } = project;

        const tsDiagnostics: StandaloneLogicResult["tsDiagnostics"] = [];
        const inputs: LogicSourceInput[] = [];
        for (const [rel, abs] of [...relToAbs.entries()].sort(([a], [b]) => compareText(a, b))) {
          const sf = program.getSourceFile(abs);
          if (!sf) continue;
          for (const d of [...program.getSyntacticDiagnostics(abs), ...program.getSemanticDiagnostics(abs)]) {
            if (d.category !== DiagnosticCategory.Error) continue;
            tsDiagnostics.push({
              file: rel,
              line: (d.startPosition?.line ?? 0) + 1,
              column: (d.startPosition?.character ?? 0) + 1,
              code: d.code,
              message: d.text,
            });
          }
          inputs.push({ file: rel, absoluteFile: abs, source: sf });
        }

        const analysis = analyzeLogicProject(program, checker, inputs, absPath =>
          relative(srcDir, absPath).split(sep).join("/"),
        );
        analysis.diagnostics.push(...inputs.flatMap(input => reservedNames(input.source, input.file)));
        return { ...analysis, tsDiagnostics };
      } finally {
        snapshot.dispose();
      }
    } finally {
      api.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
