import type { KilnTarget, TargetInput, TargetOutput } from "@plasma-media/kiln-core/target";
import { declareForward } from "@plasma-media/kiln-core/logic";
import { usedFontFaces } from "@plasma-media/kiln-core/style";
import { parseColor } from "./emit/styles/styles.ts";
import { THEME_SET, withComposeThemes } from "./emit/styles/theme-colors.ts";
import cssSupportCatalog from "./css-support.json" with { type: "json" };
import { countNodes, outputName, safeIdentifier, serialize } from "@plasma-media/kiln-core/ir";
import { emitComposeUi, placementCount, uiPackage, type RootPlacements } from "./emit/ui.ts";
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
    Box: "implemented", Text: "implemented", Image: "implemented", Svg: "implemented", Button: "implemented",
    Input: "implemented", Scroll: "implemented", Overlay: "implemented",
    Show: "implemented", Switch: "implemented", Match: "implemented", For: "implemented",
    Loading: "implemented", Errored: "implemented",
    useQuery: "implemented", useInfiniteQuery: "implemented", useTranslation: "implemented",
    useNavigate: "implemented", useGoBack: "implemented", useBackHandler: "implemented",
    useRouteParams: "implemented", useRouteContext: "implemented", logFrame: "implemented",
    routes: "implemented", translations: "implemented", timers: "implemented",
    virtualList: "implemented", focus: "implemented", inlineStyle: "implemented", placeholder: "implemented", fontFace: "implemented",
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
    return withComposeThemes(input, color => parseColor(color)?.alpha ?? 1, ({ themes, themed, themePackage }) => {
    const outputs = new Map<string, TargetOutput>();
    const textOutputs = new Map<string, string>();
    // KILN-33: имена, которые используют раньше объявления.
    const views = input.views.map(view => declareForward(view, view.logic));
    const emptyLogicFiles = new Set(
      (input.logic?.modules ?? [])
        .filter(m =>
          !m.records.length && !m.unions.length && !m.vars.length && !m.functions.length &&
          !m.exports.some(e => e.names.some(n => !n.isTypeOnly)))
        .map(m => m.file),
    );
    const emittedLogicModules = (input.logic?.modules ?? []).filter(m => !emptyLogicFiles.has(m.file));
    // KILN-47: a call may ask for one more function of a module already printed, so until none does.
    const placements: RootPlacements = new Map();
    for (let count = -1; count !== placementCount(placements);) {
      count = placementCount(placements);
      for (const view of views) {
        // Модуль без компонентов с хуками печатается ниже как модуль логики.
        if (view.logic.reactive) continue;
        emitComposeUi(view, views, input.css,
          emittedLogicModules, textOutputs, input.contractsPackage, themePackage, placements);
      }
    }
    screenStubs(input, textOutputs);
    for (const source of emittedLogicModules) {
      const mod = declareForward(source, source);
      // KILN-19a/1: компонент-лесс .tsx, импортируемый экраном, эмитится в пакет экрана
      // (uiPackage), чтобы кросс-.tsx импорт в Screen_*.kt ссылался на существующий пакет.
      const isTsx = mod.file.endsWith(".tsx");
      const importPackage = (file: string) => file.endsWith(".tsx") ? uiPackage(file) : kotlinPackageForModule(file);
      const kt = emitKotlinModule(mod, { contractsPackage: input.contractsPackage, importPackage, skipImportFiles: emptyLogicFiles,
        ...(isTsx ? { packageName: uiPackage(mod.file) } : {}) });
      const dir = isTsx
        ? `compose/${kt.packageName.slice("kiln.generated.".length).replaceAll(".", "/")}`
        : `compose/${kt.packageName.replaceAll(".", "/")}`;
      textOutputs.set(`${dir}/${kt.fileName}`, kt.code);
      textOutputs.set(`${dir}/${kt.fileName}.map.json`, serialize(kt.sourceMap));
    }
    const shapes = emitShapes([...views.map(view => view.logic), ...(input.logic?.modules ?? [])],
      [...textOutputs].filter(([path]) => path.endsWith(".kt")).map(([, code]) => code));
    if (shapes) {
      // A project with its own package for contracts is one of several in an application: its shapes go there too.
      const own = input.contractsPackage ? `${input.contractsPackage}.shapes` : SHAPES_PACKAGE;
      textOutputs.set(`compose/${own.replaceAll(".", "/")}/Shapes.kt`, shapes);
      for (const [path, code] of textOutputs) if (path.endsWith(".kt")) {
        textOutputs.set(path, code.replace(/^(package |import )kiln\.generated\.shapes\b/gm, `$1${own}`));
      }
    }
    if (input.translations?.locales.length) emitComposeTranslations(input.translations, textOutputs, input.contractsPackage);
    if (input.routes?.length) emitComposeRoutes(input.routes, textOutputs, component => {
      const module = input.ir.modules.find(module => module.file === component.file);
      const screen = module?.components.find(item => item.name === component.name);
      if (!module || !screen) return undefined;
      return `${uiPackage(module.file)}.Screen_${safeIdentifier(screen.name)}`;
    }, input.contractsPackage);
    if (themePackage) {
      const kt = (color: string) => parseColor(color)!.kt;
      const index = new Map(themed.map((token, at) => [token.name, at]));
      const blocks = Object.entries(themes!.themes).map(([name, values]) => {
        const entries = Object.entries(values).flatMap(([token, value]) => {
          const at = index.get(token);
          if (at === undefined) return [];
          // A token which no theme changes is its value under no theme wherever it is referred to.
          const given = "color" in value ? kt(value.color) : index.has(value.ref)
            ? String(index.get(value.ref)) : kt(themes!.tokens.find(item => item.name === value.ref)!.color);
          return [`        ${at} to ${given},`];
        });
        return `    ${JSON.stringify(name).replaceAll("$", "\\$")} to mapOf<Int, Any>(\n${entries.join("\n")}\n    ),`;
      });
      textOutputs.set(`compose/${themePackage.replaceAll(".", "/")}/KilnThemes.kt`, [
        `package ${themePackage}`,
        "",
        "import androidx.compose.ui.graphics.Color",
        "import app.kiln.runtime.KilnThemeSet",
        "",
        `// ${themed.map((token, at) => `${at} ${token.name}`).join(", ")}`,
        `val ${THEME_SET} = KilnThemeSet(`,
        `    listOf(${themed.map(token => kt(token.color)).join(", ")}),`,
        "    mapOf(",
        ...blocks.map(block => block.replace(/^/gm, "    ")),
        "    ),",
        ")",
        "",
      ].join("\n"));
    }
    const usedFaces = input.css ? usedFontFaces(input.css) : [];
    if (usedFaces.length) {
      const byFamily = new Map<string, typeof usedFaces>();
      for (const face of usedFaces) {
        const key = face.family.toLowerCase();
        byFamily.set(key, [...(byFamily.get(key) ?? []), face]);
        const bytes = input.fontAssets?.[face.assetName];
        if (bytes) outputs.set(`assets/kiln-fonts/${face.assetName}`, bytes);
      }
      const fontsPkg = input.contractsPackage ? `${input.contractsPackage}.fonts` : "kiln.generated.fonts";
      const entries = [...byFamily.entries()].map(([key, faces]) => {
        const list = faces.map(f =>
          `        KilnFontAsset(${JSON.stringify(`kiln-fonts/${f.assetName}`)}, ${f.weight}, ${f.style === "italic"}${f.contentHeight ? `, ${f.contentHeight}f` : ""})`,
        ).join(",\n");
        return `    ${JSON.stringify(key)} to listOf(\n${list},\n    )`;
      }).join(",\n");
      textOutputs.set(`compose/${fontsPkg.replaceAll(".", "/")}/KilnFonts.kt`, [
        `package ${fontsPkg}`,
        "",
        "import app.kiln.runtime.KilnFontAsset",
        "",
        "val KilnAppFonts: Map<String, List<KilnFontAsset>> = mapOf(",
        entries,
        ")",
        "",
      ].join("\n"));
    }
    for (const [k, v] of textOutputs) outputs.set(k, v);
    return outputs;
    });
  },
};