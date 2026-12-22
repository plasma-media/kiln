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
  logicFiles: Set<string>, outputs: Map<string, string>, contractsPackage = "kiln.generated.contracts") {
  const first = module.components.find(component => component.exported) ?? module.components[0];
  const fileName = `Screen_${identifier(first.name)}.kt`;
  const packageName = uiPackage(module.file);
  const imports = ["app.kiln.runtime.*", "androidx.compose.runtime.*"];
  const usesTranslation = module.imports.some(entry => entry.specifier === "@plasma-media/kiln-primitives" &&
    entry.names.some(name => !name.typeOnly && name.imported === "useTranslation"));
  if (usesTranslation) imports.push(`${contractsPackage}.*`);
  for (const entry of module.imports) {
    if (!entry.file || !logicFiles.has(entry.file)) continue;
    const pkg = kotlinPackageForModule(entry.file);
    imports.push(`${pkg}.*`);
    for (const name of entry.names) if (!name.typeOnly && name.imported !== name.local) {
      imports.push(`${pkg}.${ktIdent(name.imported)} as ${ktIdent(name.local)}`);
    }
  }

  const ownStyles = new Set(module.imports.flatMap(item => item.css ? [item.css] : []));
  const ownSheets = (css?.modules ?? []).filter(sheet => ownStyles.has(sheet.file));
  const keyframes = ownSheets.flatMap(sheet => sheet.keyframes);
  const hasKeyframes = keyframes.length > 0;
  const hasLeaving = ownSheets.some(sheet => sheet.rules.some(rule => rule.selectors.some(s => s.state === "leaving")));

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

    function hasOnCleanup(stmts: UiModule["components"][number]["setup"]): boolean {
      return JSON.stringify(stmts).includes('"kilnUi_onCleanup"');
    }

    function setup(statements: UiModule["components"][number]["setup"], indent: string) {
      const needsOwner = hasOnCleanup(statements);
      const owner = needsOwner ? next() : undefined;
      const prevOwner = needsOwner ? next() : undefined;
      if (owner && prevOwner) {
        line(indent, `val ${owner} = kilnUiOwner()`);
        line(indent, `val ${prevOwner} = ${owner}.enter()`);
      }
      statements.forEach(stmt => writer.statement(stmt, indent));
      if (owner && prevOwner) line(indent, `${owner}.leave(${prevOwner})`);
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
          const pad = indent + "    ";
          if (node.name === "Show" && hasLeaving && !keyed) {
            line(indent, `val ${result} = kilnUiShowPresence(kilnUiTruthy(${when}), __kilnStyles, fallback = {`, node.span);
            line(pad, fallback(node.attributes.fallback, pad));
            line(indent, "}) {");
            const children = renderChild(node.children, [`{ requireNotNull(${when}) }`], pad);
            line(pad, children);
            line(indent, "}");
          } else {
            line(indent, `val ${result} = if (kilnUiTruthy(${when})) {`, node.span);
            if (keyed) line(pad, `key(kilnUiIdentity(${when})) {`);
            const childPad = keyed ? pad + "    " : pad;
            const children = renderChild(node.children, [keyed ? `requireNotNull(${when})` : `{ requireNotNull(${when}) }`], childPad);
            line(childPad, children);
            if (keyed) line(pad, "}");
            line(indent, "} else {");
            line(pad, fallback(node.attributes.fallback, pad));
            line(indent, "}");
          }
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
        } else if (node.name === "Loading") {
          const whenLoading = read("when", "false");
          const keepPrevious = read("keepPrevious", "true");
          line(indent, `val ${result} = kilnUiLoading(kilnUiTruthy(${whenLoading}), kilnUiTruthy(${keepPrevious}), fallback = {`, node.span);
          line(indent + "    ", fallback(node.attributes.fallback, indent + "    "));
          line(indent, "}) {");
          line(indent + "    ", fragment(node.children, indent + "    "));
          line(indent, "}");
        } else if (node.name === "Errored") {
          const errorProp = read("error", "null");
          const onReset = read("onReset", "null");
          const fbAttr = node.attributes.fallback;
          line(indent, `val ${result} = kilnUiErrored(${errorProp}, ${onReset}, fallback = { __err, __reset ->`, node.span);
          const pad = indent + "    ";
          if (fbAttr?.kind === "value" && fbAttr.expression.kind === "arrowFn") {
            // Arrow function fallback shouldn't happen as value if it returns JSX; handled via callback node below.
            line(pad, `kilnUiTextNodes(${expression(fbAttr.expression, pad)})`);
          } else if (fbAttr?.kind === "node" && fbAttr.node.kind === "callback") {
            const cb = fbAttr.node;
            cb.parameters.forEach((param, index) => line(pad, `val ${ktIdent(param.name)} = ${index === 0 ? "__err" : "__reset"}`, param.span));
            setup(cb.setup, pad);
            line(pad, tree(cb.body, pad));
          } else {
            line(pad, fallback(fbAttr, pad));
          }
          line(indent, "}) {");
          line(pad, fragment(node.children, pad));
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
      if (node.name === "VirtualList") {
        const itemsExpr = read("items", "emptyList<Nothing>()");
        const keyedExpr = read("keyed", "{ __item: Any? -> kilnUiIdentity(__item) }");
        const contentTypeExpr = read("contentType", "null");
        const directionExpr = read("direction", "null");
        const itemSizeExpr = read("itemSize", "null");
        const estimatedExpr = read("estimatedItemSize", "null");
        const overscanExpr = read("overscan", "null");
        const prefetchExpr = read("prefetch", "null");
        const anchorKeyExpr = read("anchorKey", "null");
        const onAnchorChangeExpr = read("onAnchorChange", "null");
        const onReachEndExpr = read("onReachEnd", "null");
        const onVisibleKeysExpr = read("onVisibleKeys", "null");
        const idExpr = read("id", "null");
        const fbAttr = node.attributes.fallback;
        const pad = indent + "    ";
        line(indent, `val ${result} = kilnUiVirtualList(`, node.span);
        line(pad, `items = ${itemsExpr},`);
        line(pad, `keyed = ${keyedExpr},`);
        line(pad, `contentType = ${contentTypeExpr},`);
        line(pad, `direction = ${directionExpr},`);
        line(pad, `itemSize = ${itemSizeExpr},`);
        line(pad, `estimatedItemSize = ${estimatedExpr},`);
        line(pad, `overscan = ${overscanExpr},`);
        line(pad, `prefetch = ${prefetchExpr},`);
        line(pad, `anchorKey = ${anchorKeyExpr},`);
        line(pad, `onAnchorChange = ${onAnchorChangeExpr},`);
        line(pad, `onReachEnd = ${onReachEndExpr},`);
        line(pad, `onVisibleKeys = ${onVisibleKeysExpr},`);
        line(pad, `rules = __kilnStyles,`);
        line(pad, `classes = listOfNotNull(${classNames.join(", ")}),`);
        line(pad, `id = ${idExpr},`);
        line(pad, `fallback = {`);
        if (fbAttr?.kind === "node") line(pad + "    ", tree(fbAttr.node, pad + "    "));
        else if (fbAttr?.kind === "value") line(pad + "    ", `kilnUiTextNodes(${expression(fbAttr.expression, pad + "    ")})`);
        else line(pad + "    ", "emptyList()");
        line(pad, `},`);
        line(indent, `) { __item, __index ->`);
        const cb = node.children.length === 1 && node.children[0].kind === "callback" ? node.children[0] : undefined;
        if (cb) {
          cb.parameters.forEach((param, index) => line(pad, `val ${ktIdent(param.name)} = ${index === 0 ? "__item" : "__index"}`, param.span));
          setup(cb.setup, pad);
          line(pad, tree(cb.body, pad));
        } else {
          line(pad, fragment(node.children, pad));
        }
        line(indent, "}");
        return result;
      }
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
      if (hasKeyframes) line(indent + "    ", `keyframes = __kilnKeyframes,`);
      line(indent + "    ", `children = ${children},`);
      line(indent, "))");
      return result;
    }

    const rules = ownSheets.flatMap(sheet => sheet.rules.flatMap(rule =>
      rule.selectors.map(selector => ({ rule, selector }))));
    const priority = [...(css?.statePriority ?? [])].reverse();
    rules.sort((a, b) => Number(a.rule.phase === "starting") - Number(b.rule.phase === "starting")
      || Number(a.selector.state === "leaving") - Number(b.selector.state === "leaving")
      || priority.indexOf(a.selector.state) - priority.indexOf(b.selector.state)
      || a.selector.specificity[1] - b.selector.specificity[1]);
    line("", "private val __kilnStyles = listOf<KilnUiRule>(");
    for (const { rule, selector } of rules) {
      const declarations = Object.entries(rule.declarations).map(([property, value]) => `${string(property)} to ${string(value.css)}`);
      if (rule.maxLines !== undefined) declarations.push(`"max-lines" to ${string(String(rule.maxLines))}`);
      const media = rule.media.map(item => `${string(item.feature)} to ${string(item.value)}`);
      const phaseArg = rule.phase === "starting" ? `, phase = "starting"` : "";
      line("    ", `KilnUiRule(${string(selector.scoped)}, ${string(selector.state)}, mapOf(${media.join(", ")}), mapOf(${declarations.join(", ")})${phaseArg}),`);
    }
    line("", ")");
    if (hasKeyframes) {
      line("", "private val __kilnKeyframes = mapOf<String, List<Pair<Double, Map<String, String>>>>(");
      for (const kf of keyframes) {
        const frames = kf.frames.map(f => {
          const decls = Object.entries(f.declarations).map(([k, v]) => `${string(k)} to ${string(v.css)}`);
          const normalized = f.offset > 1 ? f.offset / 100 : f.offset;
          return `${normalized.toFixed(4)} to mapOf(${decls.join(", ")})`;
        });
        line("    ", `${string(kf.scoped)} to listOf(${frames.join(", ")}),`);
        if (kf.name !== kf.scoped) line("    ", `${string(kf.name)} to listOf(${frames.join(", ")}),`);
      }
      line("", ")");
    }
    for (const component of module.components) {
      const name = identifier(component.name);
      function parameters(getters: boolean) {
        return component.props.map(prop => {
          if (prop.name === "children") return `${getters ? getter(prop.name) : "children"}: @Composable () -> List<LayoutNode> = { emptyList() }`;
          const type = writer.type(prop.type);
          const nullable = prop.optional && !type.endsWith("?") ? (type.includes("->") ? `(${type})?` : type + "?") : type;
          return getters
            ? `${getter(prop.name)}: () -> ${nullable}${prop.optional ? " = { null }" : ""}`
            : `${ktIdent(prop.name)}: ${nullable}${prop.optional ? " = null" : ""}`;
        }).join(", ");
      }
      if (component.exported) {
        line("", "@Composable");
        line("", `fun Screen_${name}(${parameters(false)}) {`);
        const args = component.props.map(prop => prop.name === "children" ? "children" : `{ ${ktIdent(prop.name)} }`);
        line("    ", `kilnUiMount { Ui_${name}(${args.join(", ")}) }`);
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
