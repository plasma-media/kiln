import type { KilnTarget, TargetInput } from "@plasma-media/kiln-core/target";
import { declareForward } from "@plasma-media/kiln-core/logic";
import cssSupportCatalog from "./css-support.json" with { type: "json" };
import { countNodes, outputName, safeIdentifier, serialize } from "@plasma-media/kiln-core/ir";
import { emitComposeUi, uiPackage } from "./emit/ui.ts";
import { emitKotlinModule, emitShapes, kotlinPackageForModule, SHAPES_PACKAGE } from "./emit/logic.ts";
import { checkCompose } from "./check.ts";
import { emitComposeRoutes } from "./emit/routes.ts";
import { emitComposeTranslations } from "./emit/translations.ts";

/** Экран без скомпилированного UI — заглушка с IR-размером. */
function screenStubs(input: TargetInput, outputs: Map<string, string>) {
  for (const module of input.ir.modules) {
    for (const component of module.components) {
      const compiled = input.views.find(view => view.file === module.file)?.components.find(item => item.name === component.name);
      if (compiled) continue;
      const name = `Screen_${safeIdentifier(component.name)}`;
      const namespace = outputName(module.file).split("/").map(segment => "m_" + safeIdentifier(segment));
      const text = JSON.stringify(`${component.name} (${countNodes(component.roots)} IR nodes)`);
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
    }
  }
}

export const compose: KilnTarget = {
  id: "compose",
  platforms: ["android"],
  capabilities: {
    Box: "implemented", Text: "implemented", Image: "implemented", Button: "implemented",
    Input: "implemented", Scroll: "implemented", Overlay: "implemented",
    Show: "implemented", Switch: "implemented", Match: "implemented", For: "implemented",
    Loading: "implemented", Errored: "implemented",
    useQuery: "implemented", useInfiniteQuery: "implemented", useTranslation: "implemented",
    useNavigate: "implemented", useGoBack: "implemented", useBackHandler: "implemented",
    useRouteParams: "implemented", useRouteContext: "implemented", logFrame: "implemented",
    routes: "implemented", translations: "implemented", timers: "implemented",
    virtualList: "implemented", focus: "implemented", inlineStyle: "implemented", placeholder: "implemented",
    usePlatform: "implemented", useTvMode: "implemented", useWindowClass: "implemented", setTvMode: "implemented",
    createContext: "implemented", useContext: "implemented", useQueryClient: "implemented",
  },
  cssSupport(property: string) {
    return property in cssSupportCatalog
      ? "implemented"
      : { unsupported: `property ${property} is not implemented by the compose target` };
  },
  check: (input) => checkCompose(input),
  emit(input) {
    const outputs = new Map<string, string>();
    // KILN-33: имена, которые используют раньше объявления.
    const views = input.views.map(view => declareForward(view, view.logic));
    for (const view of views) {
      // Модуль без компонентов с хуками печатается ниже как модуль логики.
      if (view.logic.reactive) continue;
      emitComposeUi(view, views, input.css,
        input.logic?.modules ?? [], outputs, input.contractsPackage);
    }
    screenStubs(input, outputs);
    for (const source of input.logic?.modules ?? []) {
      const mod = declareForward(source, source);
      // KILN-19a/1: компонент-лесс .tsx, импортируемый экраном, эмитится в пакет экрана
      // (uiPackage), чтобы кросс-.tsx импорт в Screen_*.kt ссылался на существующий пакет.
      const isTsx = mod.file.endsWith(".tsx");
      const kt = isTsx
        ? emitKotlinModule(mod, { contractsPackage: input.contractsPackage, packageName: uiPackage(mod.file), importPackage: file =>
            file.endsWith(".tsx") ? uiPackage(file) : kotlinPackageForModule(file) })
        : emitKotlinModule(mod, { contractsPackage: input.contractsPackage });
      const dir = isTsx
        ? `compose/${kt.packageName.slice("kiln.generated.".length).replaceAll(".", "/")}`
        : `compose/${kt.packageName.replaceAll(".", "/")}`;
      outputs.set(`${dir}/${kt.fileName}`, kt.code);
      outputs.set(`${dir}/${kt.fileName}.map.json`, serialize(kt.sourceMap));
    }
    const shapes = emitShapes([...views.map(view => view.logic), ...(input.logic?.modules ?? [])],
      [...outputs].filter(([path]) => path.endsWith(".kt")).map(([, code]) => code));
    if (shapes) {
      // A project with its own package for contracts is one of several in an application: its shapes go there too.
      const own = input.contractsPackage ? `${input.contractsPackage}.shapes` : SHAPES_PACKAGE;
      outputs.set(`compose/${own.replaceAll(".", "/")}/Shapes.kt`, shapes);
      for (const [path, code] of outputs) if (path.endsWith(".kt")) {
        outputs.set(path, code.replace(/^(package |import )kiln\.generated\.shapes\b/gm, `$1${own}`));
      }
    }
    if (input.translations?.locales.length) emitComposeTranslations(input.translations, outputs, input.contractsPackage);
    if (input.routes?.length) emitComposeRoutes(input.routes, outputs, component => {
      const module = input.ir.modules.find(module => module.file === component.file);
      const screen = module?.components.find(item => item.name === component.name);
      if (!module || !screen) return undefined;
      return `${uiPackage(module.file)}.Screen_${safeIdentifier(screen.name)}`;
    }, input.contractsPackage);
    return outputs;
  },
};