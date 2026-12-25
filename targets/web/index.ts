import { basename } from "node:path";
import type { KilnTarget, TargetInput } from "@plasma-media/kiln-core/target";
import catalogData from "../../spec/css/catalog.json" with { type: "json" };
import { countNodes, isExternalModule, outputName, safeIdentifier, serialize } from "@plasma-media/kiln-core/ir";
import { emitCssWithMap } from "@plasma-media/kiln-core/style";
import { copiedSourceEdits, emitJsModule } from "./emit/logic.ts";
import { domUiPath, emitDomUi } from "./emit/ui.ts";
import { emitDomRoutes } from "./emit/routes.ts";
import { emitDomTranslations } from "./emit/translations.ts";

/** Ключи каталога CSS: свойство есть — цель его поддерживает. */
const catalogKeys = new Set<string>([
  ...Object.keys(catalogData.properties),
  ...Object.keys(catalogData.internalLonghands),
  ...Object.keys(catalogData.vendorRules),
]);

export const dom: KilnTarget = {
  id: "dom",
  platforms: ["web", "tizen", "webos"],
  tvMode: { tizen: true, webos: true },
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
    return catalogKeys.has(property)
      ? "implemented"
      : { unsupported: `property ${property} is not in the CSS catalog` };
  },
  check: () => [],
  emit(input) {
    const outputs = new Map<string, string>();
    const imports: string[] = [];
    if (input.css) {
      const emitted = emitCssWithMap(input.css, input.cssSources);
      outputs.set("styles.css", emitted.css + "/*# sourceMappingURL=styles.css.map */\n");
      outputs.set("styles.css.map", serialize(emitted.map));
      imports.push('import "./styles.css";');
    }
    const entries: string[] = [];
    const reactive = new Set((input.logic?.modules ?? []).filter(mod => mod.reactive).map(mod => mod.file));
    for (const view of input.views) emitDomUi(view, input.css, outputs, input.platform, reactive);
    // KILN-31: внешний компонент — не самостоятельный экран; в `screens` он попадает,
    // только если на него ссылается маршрут.
    const routed = new Set((input.routes ?? []).map(route => `${route.component.file}#${route.component.name}`));
    for (const module of input.ir.modules) {
      for (const component of module.components) {
        if (isExternalModule(module.file) && !routed.has(`${module.file}#${component.name}`)) continue;
        const compiled = input.views.find(view => view.file === module.file)?.components.find(item => item.name === component.name);
        if (compiled) {
          const binding = `screen${entries.length}`;
          imports.push(`import { ${compiled.exportName ?? compiled.name} as ${binding} } from "./${domUiPath(module.file)}";`);
          entries.push(`  ${JSON.stringify(`${module.file}#${component.name}`)}: ${binding},`);
          continue;
        }
        const name = `Screen_${safeIdentifier(component.name)}`;
        const namespace = outputName(module.file).split("/").map(segment => "m_" + safeIdentifier(segment));
        const text = JSON.stringify(`${component.name} (${countNodes(component.roots)} IR nodes)`);
        const file = `dom/${namespace.join("/")}/${name}.tsx`;
        outputs.set(file, `export default function ${name}() {\n  return <span>{${text}}</span>;\n}\n`);
        const binding = `screen${entries.length}`;
        imports.push(`import ${binding} from "./${file}";`);
        entries.push(`  ${JSON.stringify(`${module.file}#${component.name}`)}: ${binding},`);
      }
    }
    if (outputs.has("dom/ui-defaults.css")) imports.unshift('import "./dom/ui-defaults.css";');
    outputs.set("index.tsx", [...imports, "", "export const screens = {", ...entries, "};", ""].join("\n"));
    for (const mod of input.logic?.modules ?? []) {
      // Модуль с хуками уже напечатан из исходника вместе с интерфейсом.
      if (mod.reactive) continue;
      // KILN-19a/1: компонент-лесс .tsx, импортируемый экраном, эмитится как исходный код
      // в dom/ui/<file> — там, где кросс-.tsx импорт в Main.tsx ожидает его (domUiPath).
      if (mod.file.endsWith(".tsx")) {
        // Файл, уже напечатанный парсером UI (с правками исходника), не перетираем.
        let source = input.logicSources?.[mod.file];
        const edits = copiedSourceEdits(mod, source ?? "", reactive);
        for (const edit of edits.sort((a, b) => b.start - a.start)) {
          source = source?.slice(0, edit.start) + edit.text + source?.slice(edit.end);
        }
        if (source !== undefined) outputs.set(domUiPath(mod.file), source);
        continue;
      }
      const js = emitJsModule(mod, { sourcePath: mod.file, sourceContent: input.logicSources?.[mod.file], reactive });
      const outPath = `dom/logic/${js.fileName}`;
      outputs.set(outPath, js.code + `//# sourceMappingURL=${basename(js.fileName)}.map\n`);
      outputs.set(`${outPath}.map`, serialize(js.sourceMap));
    }
    if (input.translations?.locales.length) emitDomTranslations(input.translations, outputs);
    if (input.routes?.length) emitDomRoutes(input.routes, outputs);
    if (input.translations?.locales.length) {
      outputs.set("index.tsx", outputs.get("index.tsx")! + 'export * from "./translations.mjs";\n');
    }
    if (input.routes?.length) {
      outputs.set("index.tsx", outputs.get("index.tsx")! + 'export * from "./routes.mjs";\nexport { RouteLink, RouteOutlet } from "./route-components.tsx";\n');
    }
    return outputs;
  },
};