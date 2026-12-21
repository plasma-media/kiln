import type { CssIr } from "@plasma-media/kiln-css-compiler";
import { emitKotlinModule, kotlinPackageForModule, ktIdent, type KotlinFragments, type LogicExpr } from "@plasma-media/kiln-logic";
import { serialize } from "@plasma-media/kiln-ir";
import type { UiModule, UiNode, UiValue } from "@plasma-media/kiln-frontend";
export function identifier(name: string): string {
  return Array.from(name, char => /^[A-Za-z0-9]$/.test(char)
    ? char : `_${char.codePointAt(0)!.toString(16)}_`).join("");
}

export const uiPackage = (file: string) => "kiln.generated." + file.split("/").map(segment => "m_" + identifier(segment)).join(".");
const string = (value: string) => JSON.stringify(value).replaceAll("$", "\\$");
const getter = (name: string) => ktIdent(`__kiln_prop_${name}`);

export function emitComposeUi(module: UiModule, modules: UiModule[], css: CssIr | undefined,
  logicFiles: Set<string>, outputs: Map<string, string>) {
  const first = module.components.find(component => component.exported) ?? module.components[0];
  const fileName = `Screen_${identifier(first.name)}.kt`;
  const packageName = uiPackage(module.file);
  const imports = ["app.kiln.runtime.*", "androidx.compose.runtime.*"];
  for (const entry of module.imports) {
    if (!entry.file || !logicFiles.has(entry.file)) continue;
    const pkg = kotlinPackageForModule(entry.file);
    imports.push(`${pkg}.*`);
    for (const name of entry.names) if (!name.typeOnly && name.imported !== name.local) {
      imports.push(`${pkg}.${ktIdent(name.imported)} as ${ktIdent(name.local)}`);
    }
  }

  const render: KotlinFragments["render"] = writer => {
    let temporary = 0;
    const next = () => `__kiln_value_${++temporary}`;
    const line = (indent: string, code: string, span?: UiNode["span"]) => writer.line(indent + code, span);
    const expression = (expr: LogicExpr, indent: string) => {
      const name = next();
      line(indent, `val ${name} = ${writer.expression(expr)}`, expr.span);
      return name;
    };
    const fragment = (children: UiNode[], indent: string): string => {
      if (!children.length) return "emptyList()";
      const result = next();
      line(indent, `val ${result} = buildList<LayoutNode> {`);
      for (const child of children) {
        const values = tree(child, indent + "    ");
        line(indent + "    ", `addAll(${values})`);
      }
      line(indent, "}");
      return result;
    };

    function setup(statements: UiModule["components"][number]["setup"], indent: string) {
      const cleanups = statements.map(stmt => stmt.kind === "expr" && stmt.expr.kind === "call"
        && stmt.expr.callee.kind === "ident" && stmt.expr.callee.name === "kilnUi_onCleanup" ? stmt.expr.args[0] : undefined);
      const owner = cleanups.some(Boolean) ? next() : undefined;
      if (owner) line(indent, `val ${owner} = kilnUiOwner()`);
      statements.forEach((stmt, index) => {
        const cleanup = cleanups[index];
        if (cleanup) line(indent, `${owner}.cleanup(${index}, ${writer.expression(cleanup)})`, stmt.span);
        else writer.statement(stmt, indent);
      });
    }

    function tree(node: UiNode, indent: string): string {
      if (node.kind === "fragment") return fragment(node.children, indent);
      if (node.kind === "slot") return `${getter(node.name)}()`;
      if (node.kind === "value") return `kilnUiTextNodes(${expression(node.expression, indent)})`;
      if (node.kind === "callback") return tree(node.body, indent);
      if (node.kind === "conditional") {
        const result = next();
        const test = expression(node.test, indent);
        const pad = indent + "    ";
        line(indent, `val ${result} = if (kilnUiTruthy(${test})) {`, node.span);
        line(pad, tree(node.yes, pad));
        line(indent, "} else {");
        line(pad, tree(node.no, pad));
        line(indent, "}");
        return result;
      }
      const read = (name: string, fallback: string): string => {
        const prop = node.attributes[name];
        return prop?.kind === "value" ? expression(prop.expression, indent) : fallback;
      };
      const result = next();
      if (node.category === "component") {
        const target = modules.find(item => item.file === node.componentFile)?.components.find(item => item.name === node.name);
        const pkg = node.componentFile && uiPackage(node.componentFile);
        const slot = target?.props.find(p => p.name === "children");
        const args = Object.entries(node.attributes).flatMap(([name, attr]) =>
          attr.kind === "value" ? [`${getter(name)} = { ${writer.expression(attr.expression)} }`] : []);
        line(indent, `val ${result} = ${pkg}.Ui_${identifier(node.name)}(`, node.span);
        for (const arg of args) line(indent + "    ", arg + ",");
        if (slot && node.children.length) {
          line(indent + "    ", `${getter("children")} = {`);
          const children = fragment(node.children, indent + "        ");
          line(indent + "        ", children);
          line(indent + "    ", "},");
        }
        line(indent, ")");
        return result;
      }
      if (node.category === "flow") {
        const fallback = (attr: UiValue | undefined, pad: string) => {
          if (attr?.kind === "node") return tree(attr.node, pad);
          if (attr?.kind === "value") return `kilnUiTextNodes(${expression(attr.expression, pad)})`;
          return "emptyList()";
        };
        const renderChild = (children: UiNode[], values: string[], pad: string) => {
          const cb = children.length === 1 && children[0].kind === "callback" ? children[0] : undefined;
          if (!cb) return fragment(children, pad);
          cb.parameters.forEach((param, index) => line(pad, `val ${ktIdent(param.name)} = ${values[index] ?? "null"}`, param.span));
          setup(cb.setup, pad);
          return tree(cb.body, pad);
        };

        if (node.name === "Show" || node.name === "Match") {
          const when = read("when", "false");
          const keyed = node.attributes.keyed?.kind === "value" && node.attributes.keyed.expression.kind === "booleanLiteral" &&
            node.attributes.keyed.expression.value;
          line(indent, `val ${result} = if (kilnUiTruthy(${when})) {`, node.span);
          const pad = indent + "    ";
          if (keyed) line(pad, `key(kilnUiIdentity(${when})) {`);
          const childPad = keyed ? pad + "    " : pad;
          const children = renderChild(node.children, [keyed ? `requireNotNull(${when})` : `{ requireNotNull(${when}) }`], childPad);
          line(childPad, children);
          if (keyed) line(pad, "}");
          line(indent, "} else {");
          line(pad, fallback(node.attributes.fallback, pad));
          line(indent, "}");
        } else if (node.name === "Switch") {
          const matches = node.children.filter((match): match is Extract<UiNode, { kind: "tag" }> =>
            match.kind === "tag" && match.name === "Match");
          line(indent, `val ${result} = run {`, node.span);
          for (const [index, match] of matches.entries()) {
            const condition = match.attributes.when;
            if (condition?.kind !== "value") continue;
            const pad = indent + "    ";
            const when = expression(condition.expression, pad);
            line(pad, `if (kilnUiTruthy(${when})) return@run key(${index}) {`);
            line(pad + "    ", renderChild(match.children, [], pad + "    "));
            line(pad, "}");
          }
          line(indent + "    ", fallback(node.attributes.fallback, indent + "    "));
          line(indent, "}");
        } else {
          const each = read("each", "emptyList<Nothing>()");
          const keyAttr = node.attributes.keyed;
          const mode = keyAttr?.kind === "value" ? keyAttr.expression : undefined;
          const positional = mode?.kind === "booleanLiteral" && mode.value === false;
          const selector = mode?.kind === "arrowFn" ? expression(mode, indent) : undefined;
          const keyExpression = positional ? "__index" : selector ? `${selector}(__item)` : "kilnUiIdentity(__item)";
          line(indent, `val ${result} = if (${each}.isNullOrEmpty()) {`, node.span);
          line(indent + "    ", fallback(node.attributes.fallback, indent + "    "));
          line(indent, "} else {");
          line(indent + "    ", `kilnUiFor(${each}, { __item, __index -> ${keyExpression} }, fallback = {`);
          line(indent + "        ", fallback(node.attributes.fallback, indent + "        "));
          line(indent + "    ", "}) { __item, __index ->");
          const pad = indent + "        ";
          const children = renderChild(node.children,
            [positional || selector ? "__item" : "__item()", positional ? "__index()" : "__index"], pad);
          line(pad, children);
          line(indent + "    ", "}");
          line(indent, "}");
        }
        return result;
      }

      const classValue = node.attributes.class;
      const classNames = classValue?.kind === "classes" ? classValue.entries.map(entry => {
        const name = css?.modules.find(sheet => sheet.file === entry.module)?.classes[entry.name];
        const condition = entry.test && expression(entry.test, indent);
        return condition ? `${string(name ?? "")}.takeIf { kilnUiTruthy(${condition}) }` : string(name ?? "");
      }) : classValue?.kind === "value" ? [expression(classValue.expression, indent)] : [];
      const props = Object.keys(node.attributes).filter(name => name !== "class").map(name => {
        const attr = node.attributes[name];
        const expr = attr.kind === "value" ? attr.expression : undefined;
        if (name === "onClick" && expr?.type.kind === "function" && expr.type.async) {
          const callback = next();
          const functionExpr = writer.expression(expr);
          const handler = expr.kind === "arrowFn" ? functionExpr
            : `{ signal -> ${functionExpr}(${expr.type.params.length ? "signal" : ""}) }`;
          const body = expr.type.params.length ? handler : `{ _ -> val invoke: suspend () -> Unit = ${handler}; invoke() }`;
          line(indent, `val ${callback} = kilnUiAsyncHandler(${body})`, expr.span);
          return [name, callback];
        }
        return [name, read(name, "null")];
      });
      const children = fragment(node.children, indent);
      line(indent, `val ${result} = listOf(kilnUiNode(${string(node.name)}, __kilnStyles, listOfNotNull(${classNames.join(", ")}),`, node.span);
      for (const [name, expr] of props) line(indent + "    ", `${ktIdent(name)} = ${expr},`);
      line(indent + "    ", `children = ${children},`);
      line(indent, "))");
      return result;
    }

    const ownStyles = new Set(module.imports.flatMap(item => item.css ? [item.css] : []));
    const rules = (css?.modules ?? []).filter(sheet => ownStyles.has(sheet.file)).flatMap(sheet => sheet.rules.filter(rule => rule.phase === "normal").flatMap(rule =>
      rule.selectors.map(selector => ({ rule, selector }))));
    const priority = [...(css?.statePriority ?? [])].reverse();
    rules.sort((a, b) => priority.indexOf(a.selector.state) - priority.indexOf(b.selector.state)
      || a.selector.specificity[1] - b.selector.specificity[1]);
    line("", "private val __kilnStyles = listOf<KilnUiRule>(");
    for (const { rule, selector } of rules) {
      const declarations = Object.entries(rule.declarations).map(([property, value]) => `${string(property)} to ${string(value.css)}`);
      const media = rule.media.map(item => `${string(item.feature)} to ${string(item.value)}`);
      line("    ", `KilnUiRule(${string(selector.scoped)}, ${string(selector.state)}, mapOf(${media.join(", ")}), mapOf(${declarations.join(", ")})),`);
    }
    line("", ")");
    for (const component of module.components) {
      const name = identifier(component.name);
      function parameters(getters: boolean) {
        return component.props.map(prop => {
          if (prop.name === "children") return `${getters ? getter(prop.name) : "children"}: @Composable () -> List<LayoutNode> = { emptyList() }`;
          const type = writer.type(prop.type);
          const nullable = prop.optional && !type.endsWith("?") ? type + "?" : type;
          return getters
            ? `${getter(prop.name)}: () -> ${nullable}${prop.optional ? " = { null }" : ""}`
            : `${ktIdent(prop.name)}: ${nullable}${prop.optional ? " = null" : ""}`;
        }).join(", ");
      }
      if (component.exported) {
        line("", "@Composable");
        line("", `fun Screen_${name}(${parameters(false)}) {`);
        const args = component.props.map(prop => prop.name === "children" ? "children" : `{ ${ktIdent(prop.name)} }`);
        line("    ", `kilnUiMount(Ui_${name}(${args.join(", ")}))`);
        line("", "}");
      }
      line("", "@Composable");
      line("", `internal fun Ui_${name}(${parameters(true)}): List<LayoutNode> {`, component.span);
      setup(component.setup, "    ");
      const result = tree(component.body, "    ");
      line("    ", `return ${result}`);
      line("", "}");
    }
  };

  const kt = emitKotlinModule(module.logic, { packageName, fileName, fragments: { imports, render } });
  const path = `compose/${packageName.slice("kiln.generated.".length).replaceAll(".", "/")}/${fileName}`;
  outputs.set(path, kt.code);
  outputs.set(`${path}.map.json`, serialize(kt.sourceMap));
}
