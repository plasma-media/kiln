/**
 * Prints the modules of a project which have UI. A call of a transparent component may ask for one more
 * function of a module already printed (KILN-47), so this goes round until nothing a module was printed
 * from has changed; only such modules are printed again (KILN-55).
 */
import type { UiModule } from "@plasma-media/kiln-core/parse";
import { declareForward } from "@plasma-media/kiln-core/logic";
import type { TargetInput } from "@plasma-media/kiln-core/target";
import { componentCalls, emitComposeUi, type RootPlacements } from "./ui.ts";

export interface PrintedProject {
  views: UiModule[];
  /** In the order of the first print of each file. */
  outputs: Map<string, string>;
}

/** Counts module prints: a test bounds them without a clock. */
export const printStats = { modules: 0 };

export function printProject(
  input: TargetInput,
  themePackage: string | undefined,
  /** Called with what a module throws; without it the first error ends the print. */
  failed?: (error: unknown, view: UiModule, views: UiModule[]) => void,
): PrintedProject {
  // KILN-33: names which are used before they are declared.
  const views = input.views.map(view => declareForward(view, view.logic));
  const logicModules = (input.logic?.modules ?? []).filter(module => !isEmptyLogic(module));
  const outputs = new Map<string, string>();
  const placements: RootPlacements = new Map();
  // A module without components with hooks is printed as a logic module.
  const printed = views.filter(view => !view.logic.reactive).map(view => ({
    view,
    // What a print reads of `placements`: the functions of its components, and the names of those it calls.
    keys: new Set([...view.components.map(component => `${view.file}::${component.name}`), ...componentCalls(view)]),
    seen: -1,
  }));
  for (let again = true; again;) {
    again = false;
    for (const module of printed) {
      let found = 0;
      for (const key of module.keys) found += placements.get(key)?.size ?? 0;
      if (found === module.seen) continue;
      // Taken before the print: what it finds itself has no name in it yet.
      module.seen = found;
      again = true;
      printStats.modules++;
      try {
        emitComposeUi(module.view, views, input.css, logicModules, outputs, input.contractsPackage, themePackage, placements);
      } catch (error) {
        if (!failed) throw error;
        failed(error, module.view, views);
      }
    }
  }
  return { views, outputs };
}

type LogicModule = NonNullable<TargetInput["logic"]>["modules"][number];

export const isEmptyLogic = (module: LogicModule) =>
  !module.records.length && !module.unions.length && !module.vars.length && !module.functions.length &&
  !module.exports.some(entry => entry.names.some(name => !name.isTypeOnly));

/** The print which the check of a build made, for the emit of the same input to take once. */
export const checkedPrints = new WeakMap<TargetInput, PrintedProject>();
