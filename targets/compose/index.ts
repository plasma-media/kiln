import { capabilities, type Capability, type KilnTarget, type SupportStatus, type TargetInput } from "@plasma-media/kiln-core/target";
import { countNodes, safeIdentifier, serialize } from "@plasma-media/kiln-core/ir";
import { emitComposeUi, uiPackage } from "./emit/ui.ts";
import { emitKotlinModule } from "./emit/logic.ts";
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
      const namespace = module.file.split("/").map(segment => "m_" + safeIdentifier(segment));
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
  capabilities: Object.fromEntries(capabilities.map(capability => [capability, "implemented"])) as Record<Capability, SupportStatus>,
  cssSupport: () => "implemented",
  check: (input) => checkCompose(input),
  emit(input) {
    const outputs = new Map<string, string>();
    for (const view of input.views) {
      emitComposeUi(view, input.views, input.css,
        new Set((input.logic?.modules ?? []).map(module => module.file)), outputs, input.contractsPackage);
    }
    screenStubs(input, outputs);
    for (const mod of input.logic?.modules ?? []) {
      const kt = emitKotlinModule(mod);
      const dir = `compose/${kt.packageName.replaceAll(".", "/")}`;
      outputs.set(`${dir}/${kt.fileName}`, kt.code);
      outputs.set(`${dir}/${kt.fileName}.map.json`, serialize(kt.sourceMap));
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