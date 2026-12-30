import keyTable from "@plasma-media/kiln-core/api/keys" with { type: "json" };
import { basename, dirname, posix } from "node:path";
import { flowTags, reactiveNames, showExitDurationMs, uiHookNames, type UiEdit, type UiModule, type UiNode } from "@plasma-media/kiln-core/parse";
import type { CssIr } from "@plasma-media/kiln-core/style";
import { buildSourceMapV3, type LineMapping } from "@plasma-media/kiln-core/logic";
import { elementKinds, isExternalModule, outputName, primitives, serialize } from "@plasma-media/kiln-core/ir";
import { copiedSourceEdits, jsFileNameForModule } from "./logic.ts";

export const domUiPath = (source: string) => `dom/ui/${outputName(source)}`;
function relativeImport(from: string, to: string) {
  const path = posix.relative(dirname(from), to);
  return path.startsWith(".") ? path : `./${path}`;
}

export function emitDomUi(module: UiModule, css: CssIr | undefined, outputs: Map<string, string>, platform = "web",
    reactive: ReadonlySet<string> = new Set(), keyHooks = false) {
  const file = domUiPath(module.file);
  const edits: UiEdit[] = [...module.edits];
  for (const entry of module.imports) {
    let text = "";
    const names = entry.names.filter(name => !name.typeOnly);
    if (entry.css) {
      const classes = css?.modules.find(item => item.file === entry.css)?.classes;
      text = `const ${entry.names[0].local} = ${JSON.stringify(classes ?? {})};`;
    } else if (entry.specifier === "@plasma-media/kiln") {
      const hooks = names.filter(name => reactiveNames.includes(name.imported));
      const uiHooks = names.filter(name => uiHookNames.includes(name.imported) && !["useTranslation", "useQueryClient", "useKeyHandler"].includes(name.imported));
      const queryClient = names.find(name => name.imported === "useQueryClient");
      const trHook = names.filter(name => name.imported === "useTranslation");
      const logicNames = names.filter(name =>
        !reactiveNames.includes(name.imported) &&
        !uiHookNames.includes(name.imported) &&
        !(primitives as readonly string[]).includes(name.imported) &&
        !(flowTags as readonly string[]).includes(name.imported) &&
        name.imported !== "createFileRoute",
      );
      const lines: string[] = [];
      if (hooks.length) lines.push(`import { ${hooks.map(name => `${name.imported} as ${name.local}`).join(", ")} } from "solid-js";`);
      if (uiHooks.length) lines.push(`import { ${uiHooks.map(name => `${name.imported} as ${name.local}`).join(", ")} } from ${JSON.stringify(relativeImport(file, "dom/ui-primitives.tsx"))};`);
      const keyHooks = names.filter(name => name.imported === "useKeyHandler");
      if (keyHooks.length) {
        const path = JSON.stringify(relativeImport(file, "dom/ui-keys.tsx"));
        lines.push(`import { ${keyHooks.map(name => `useKeyHandler as ${name.local}`).join(", ")} } from ${path};`);
      }
      if (trHook.length) lines.push(`import { ${trHook.map(name => `${name.imported} as ${name.local}`).join(", ")} } from ${JSON.stringify(relativeImport(file, "translations.mjs"))};`);
      if (logicNames.length) lines.push(`import { ${logicNames.map(name => `${name.imported} as ${name.local}`).join(", ")} } from "@plasma-media/kiln-runtime-web";`);
      if (queryClient) lines.push(`import { getKilnQueryClient as ${queryClient.local} } from "@plasma-media/kiln-runtime-web";`);
      text = lines.join("\n");
    } else if (entry.file && names.length) {
      const path = entry.file.endsWith(".tsx") || reactive.has(entry.file)
        ? domUiPath(entry.file) : `dom/logic/${jsFileNameForModule(entry.file)}`;
      const named = names.filter(name => name.imported !== "default").map(name => `${name.imported} as ${name.local}`);
      const bindings = names.filter(name => name.imported === "default").map(name => name.local);
      if (named.length) bindings.push(`{ ${named.join(", ")} }`);
      text = `import ${bindings.join(", ")} from ${JSON.stringify(relativeImport(file, path))};`;
    }
    edits.push({ start: entry.start, end: entry.end, text });
  }
  // `export … from` модуля с хуками ведёт туда же, куда импорт.
  if (module.logic.reactive) {
    edits.push(...copiedSourceEdits({ ...module.logic, imports: [], sourceEdits: [] }, module.source, reactive));
  }
  if (platform === "tizen") for (const { at, names, needsDepth } of module.keyCalls ?? []) {
    if (names.length) edits.push({ start: at, end: at, text: `, ${needsDepth ? "0, " : ""}${JSON.stringify(names)}` });
  }
  const presence = presenceEdits(module, css, edits);
  tagEdits(module, edits, keyHooks, platform);
  const svgIds = svgIdEdits(module, edits);
  const used = new Set(edits.map(edit => edit.text));
  const customFlow = ["For", "Loading", "Errored"];
  const bindings = [...elementKinds, ...customFlow].filter(name => edits.some(edit => edit.text === `__kiln${name}` || edit.text.startsWith(`__kiln${name} `)));
  const focusGroups = bindings.includes("FocusGroup");
  const keyButton = edits.some(edit => edit.text.startsWith("__kilnKeyButton"));
  const keyDialog = used.has("__kilnKeyDialog");
  const contextMenu = used.has("__kilnContextButton");
  const primitiveBindings = bindings.filter(name => name !== "FocusGroup");
  const flow = flowTags.filter(name => !customFlow.includes(name) && used.has(`__kiln${name}`));
  // Свёртка могла убрать все вызовы, а объявление `__kiln_timers` остаётся.
  const usesTimers = module.edits.some(edit => edit.text.includes("__kiln_timers"));
  const imports = [
    primitiveBindings.length ? `import { ${primitiveBindings.map(name => `${name} as __kiln${name}`).join(", ")} } from ${JSON.stringify(relativeImport(file, "dom/ui-primitives.tsx"))};` : "",
    keyButton || keyDialog ? `import { ${[keyButton && "KeyButton as __kilnKeyButton", keyDialog && "KeyDialog as __kilnKeyDialog"].filter(Boolean).join(", ")} } from ${JSON.stringify(relativeImport(file, "dom/ui-keys.tsx"))};` : "",
    contextMenu ? `import { ContextButton as __kilnContextButton } from ${JSON.stringify(relativeImport(file, "dom/ui-context-menu.tsx"))};` : "",
    focusGroups ? `import { FocusGroup as __kilnFocusGroup } from ${JSON.stringify(relativeImport(file, "dom/ui-focus.tsx"))};` : "",
    flow.length ? `import { ${flow.map(name => `${name} as __kiln${name}`).join(", ")} } from "solid-js";` : "",
    presence ? `import { Presence as __kilnPresence } from ${JSON.stringify(relativeImport(file, "dom/ui-presence.tsx"))};` : "",
    usesTimers ? `import { createKilnTimers as __kiln_createKilnTimers } from "@plasma-media/kiln-runtime-web";\nimport { onCleanup as __kiln_onCleanup } from "solid-js";` : "",
    svgIds ? `import { createUniqueId as __kilnUniqueId } from "solid-js";\nconst __kilnSvgIds = props => props.children(__kilnUniqueId());` : "",
  ].filter(Boolean);
  const { code, mappings, lines } = mappedEdits(module.source, edits, imports.length ? imports.join("\n") + "\n" : "");
  // Keep source path relative to the emitted map's directory so Rollup/Vite doesn't duplicate directory segments (F9).
  const map = buildSourceMapV3(basename(file), [isExternalModule(module.file) ? module.file : basename(module.file)], mappings, lines, [module.source]);
  outputs.set(file, code + `\n//# sourceMappingURL=${basename(file)}.map\n`);
  outputs.set(`${file}.map`, serialize(map));
  const usesUiHooks = module.imports.some(entry => entry.specifier === "@plasma-media/kiln" &&
    entry.names.some(name => !name.typeOnly && uiHookNames.includes(name.imported) && !["useTranslation", "useQueryClient", "useKeyHandler"].includes(name.imported)));
  if (presence) outputs.set("dom/ui-presence.tsx", keyHooks ? domKeyPresence : domPresence);
  if (keyHooks || keyButton) outputs.set("dom/ui-keys.tsx", domKeys(platform));
  if (contextMenu) outputs.set("dom/ui-context-menu.tsx", domContextButton);
  if (primitiveBindings.length || usesUiHooks || contextMenu || keyHooks || keyButton) {
    // One file for the whole build: a later screen without a field keeps the controlled one.
    const input = bindings.includes("Input") || String(outputs.get("dom/ui-primitives.tsx")).includes(domControlledInput);
    outputs.set("dom/ui-primitives.tsx", domPrimitives(platform, input));
    outputs.set("dom/ui-page.mjs", domPage);
  }
  if (focusGroups) outputs.set("dom/ui-focus.tsx", domFocusGroup);
  if (bindings.length || usesUiHooks || module.components.length) outputs.set("dom/ui-defaults.css", uiDefaults);
}

/**
 * An `id` belongs to the whole document: every `<svg>` which names a gradient gets ids of its own,
 * whether it is another component, another instance or another item of a list. With a shared one,
 * a `url(#id)` takes the gradient of the first element, with its colour, and loses it under
 * `display: none`. Returns whether the module has such an element.
 */
function svgIdEdits(module: UiModule, edits: UiEdit[]) {
  let found = false;
  function visit(node: UiNode) {
    if (node.kind === "fragment") node.children.forEach(visit);
    else if (node.kind === "conditional") { visit(node.yes); visit(node.no); }
    else if (node.kind === "callback") visit(node.body);
    else if (node.kind === "tag") {
      const svg = node.attributes.__svg;
      if (svg?.kind === "svg" && svg.spec.ids) {
        found = true;
        // As a JSX child, an element is wrapped as it is; elsewhere the component is an expression too.
        edits.push({ start: node.span.start, end: node.span.start, text: "<__kilnSvgIds>{__kilnSvgId => " });
        edits.push({ start: node.span.end, end: node.span.end, text: "}</__kilnSvgIds>" });
        for (const { start, end, id, url } of svg.spec.ids) {
          const name = module.source.slice(start, end).split("=")[0].trim();
          edits.push({ start, end, text: url ? `${name}={\`url(#${id}-\${__kilnSvgId})\`}` : `${name}={\`${id}-\${__kilnSvgId}\`}` });
        }
      }
      node.children.forEach(visit);
      for (const value of Object.values(node.attributes)) if (value.kind === "node") visit(value.node);
    }
  }
  for (const component of module.components) visit(component.body);
  return found;
}

/**
 * HTML tags are printed as written, with the mark of the reset. `button`, `input` and a scrolling
 * element are components of the runtime: they carry behaviour a tag has not.
 */
function tagEdits(module: UiModule, edits: UiEdit[], keyHooks: boolean, platform: string) {
  const wrapped: Record<string, string> = { Button: "__kilnButton", Input: "__kilnInput", Scroll: "__kilnScroll" };
  function visit(node: UiNode) {
    if (node.kind === "fragment") node.children.forEach(visit);
    else if (node.kind === "conditional") { visit(node.yes); visit(node.no); }
    else if (node.kind === "callback") visit(node.body);
    else if (node.kind === "tag") {
      if (node.tag) {
        // `<tag` opens at the start of the node; `</tag>` ends it.
        const open = node.span.start + 1;
        const after = open + node.tag.length;
        const keyed = node.name === "Button" && (node.attributes.onKeyDown || node.attributes.onKeyUp);
        const component = keyed ? "__kilnKeyButton" : node.tag === "dialog" && keyHooks ? "__kilnKeyDialog"
          : node.name === "Button" && node.attributes.onContextMenu ? "__kilnContextButton" : wrapped[node.name];
        const closed = module.source.slice(node.span.end - node.tag.length - 1, node.span.end) === `${node.tag}>`;
        const direction = node.name === "Scroll" && node.attributes.direction?.kind === "value" &&
          node.attributes.direction.expression.kind === "stringLiteral" ? node.attributes.direction.expression.value : undefined;
        const added = component
          ? keyed && platform === "tizen" ? ` keys={${JSON.stringify(module.keyButtons?.find(button => button.at === node.span.start)?.names ?? [])}}`
            : node.name === "Scroll" ? ` tag="${node.tag}" direction="${direction === "horizontal" ? "x" : "y"}"` : ""
          : ` data-kiln-ui=""` + (node.tag === "dialog" ? ` open aria-modal="true"` : "") +
            (node.tag === "img" && !node.attributes.alt ? ` alt=""` : "");
        if (component) {
          edits.push({ start: open, end: after, text: component + added });
          if (closed) edits.push({ start: node.span.end - node.tag.length - 1, end: node.span.end - 1, text: component });
        } else edits.push({ start: after, end: after, text: added });
      }
      const inlineStyle = node.attributes.style;
      if (inlineStyle?.kind === "style") {
        for (const entry of [inlineStyle.style.width, inlineStyle.style.height]) {
          if (!entry) continue;
          if (entry.literal) {
            const num = entry.expression.kind === "numberLiteral" ? entry.expression.value : NaN;
            if (!Number.isFinite(num) || num < 0) {
              edits.push({ start: entry.span.start, end: entry.span.end, text: "undefined" });
            }
          } else {
            edits.push(
              { start: entry.span.start, end: entry.authored!.start,
                // An author's own `Number` would hide the global one.
                text: `((__v) => ${module.logic.symbols.some(symbol => symbol.name === "Number") ? "globalThis." : ""}Number.isFinite(__v) && __v >= 0 ? \`\${__v}${entry.unit}\` : undefined)(` },
              { start: entry.authored!.end, end: entry.span.end, text: ")" },
            );
          }
        }
      }
      // Solid builds an element from a template, which has no place for a fragment.
      if (node.tag && !wrapped[node.name]) node.children.forEach(unwrap);
      node.children.forEach(visit);
      for (const value of Object.values(node.attributes)) if (value.kind === "node") visit(value.node);
    }
  }
  function unwrap(node: UiNode) {
    if (node.kind !== "fragment" || module.source.slice(node.span.start, node.span.start + 2) !== "<>") return;
    // Only one written between tags: a fragment inside `{…}` is an expression and stays.
    if (!/(?<!=)[>}]\s*$/.test(module.source.slice(0, node.span.start))) return;
    edits.push({ start: node.span.start, end: node.span.start + 2, text: "" },
      { start: node.span.end - 3, end: node.span.end, text: "" });
    node.children.forEach(unwrap);
  }
  for (const component of module.components) visit(component.body);
}

// Retain authored UTF-16 columns through replacements, including CRLF.
/**
 * KILN-24: `<Show>` whose content has a `:leaving` style becomes `Presence`, which keeps the content
 * for that time; every other `<Show>` stays the one of Solid. Returns whether there is such a tag.
 */
function presenceEdits(module: UiModule, css: CssIr | undefined, edits: UiEdit[]) {
  const own = new Set(module.imports.map(entry => entry.css));
  const sheets = css && { ...css, modules: css.modules.filter(sheet => own.has(sheet.file)) };
  let found = false;
  function visit(node: UiNode) {
    if (node.kind === "fragment") node.children.forEach(visit);
    else if (node.kind === "conditional") { visit(node.yes); visit(node.no); }
    else if (node.kind === "callback") visit(node.body);
    else if (node.kind === "tag") {
      const exit = showExitDurationMs(node, sheets);
      if (exit > 0) {
        // The renames of this tag: the opening name comes first, the closing one (if any) last.
        const names = edits.filter(edit => edit.text === "__kilnShow" && edit.start >= node.span.start && edit.end <= node.span.end)
          .sort((a, b) => a.start - b.start);
        const opening = names[0], closing = names.at(-1)!;
        const nested = node.children.length > 0;
        for (const name of new Set(nested ? [opening, closing] : [opening])) edits[edits.indexOf(name)] = { ...name, text: "__kilnPresence" };
        edits.push({ start: opening.end, end: opening.end, text: ` exit={${exit}}` });
        found = true;
      }
      node.children.forEach(visit);
      for (const value of Object.values(node.attributes)) if (value.kind === "node") visit(value.node);
    }
  }
  for (const component of module.components) visit(component.body);
  return found;
}

const domPresence = `import { children, createEffect, createMemo, createSignal, untrack } from "solid-js";

/**
 * <Show> with a :leaving style. The content outlives \`when\` by \`exit\` ms: it keeps its state, gets
 * data-kiln-leaving and takes no focus and no clicks. When \`when\` comes back the marks are removed.
 */
export function Presence(props) {
  const visible = createMemo(() => !!props.when);
  // What the content reads while it leaves: the last value which showed it.
  const value = createMemo(previous => props.when || previous);
  const [present, setPresent] = createSignal(untrack(visible));
  createEffect(visible, now => {
    if (now) { setPresent(true); return; }
    const timer = setTimeout(() => setPresent(false), untrack(() => props.exit));
    return () => clearTimeout(timer);
  });
  const shown = createMemo(() => visible() || present());
  const content = createMemo(() => {
    if (!shown()) return undefined;
    const child = props.children;
    return typeof child === "function" && child.length ? untrack(() => child(() => value())) : child;
  });
  const nodes = children(content);
  createEffect(() => !visible() && present() ? nodes.toArray().filter(node => node instanceof Element) : undefined, roots => {
    if (!roots) return;
    const inert = roots.filter(root => !root.inert);
    const marked = roots.flatMap(root => [root, ...root.querySelectorAll("*")]);
    for (const root of inert) root.inert = true;
    for (const element of marked) element.setAttribute("data-kiln-leaving", "");
    return () => {
      for (const root of inert) root.inert = false;
      for (const element of marked) element.removeAttribute("data-kiln-leaving");
    };
  });
  return createMemo(() => shown() ? nodes() : props.fallback);
}
`;

function mappedEdits(source: string, edits: UiEdit[], prefix: string) {
  const chunks = [prefix];
  const mappings: LineMapping[] = [];
  let genLine = prefix.split("\n").length - 1;
  let genCol = 0;
  let srcLine = 0;
  let srcCol = 0;
  let cursor = 0;
  function advanceSrc(char: string) {
    if (char === "\n") { srcLine++; srcCol = 0; } else srcCol++;
  }
  function write(text: string, authored: boolean) {
    chunks.push(text);
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (char === "\n") { genLine++; genCol = 0; }
      else {
        if (authored || i === 0) mappings.push({ genLine, genCol, sourceIndex: 0, srcLine, srcCol });
        genCol++;
      }
      if (authored) advanceSrc(char);
    }
  }
  // Вставка в точке начала замены идёт перед ней.
  for (const edit of edits.sort((a, b) => a.start - b.start || a.end - b.end)) {
    if (edit.start < cursor) throw new Error("Overlapping UI source edits.");
    write(source.slice(cursor, edit.start), true);
    write(edit.text, false);
    for (let i = edit.start; i < edit.end; i++) advanceSrc(source[i]);
    cursor = edit.end;
  }
  write(source.slice(cursor), true);
  return { code: chunks.join(""), mappings, lines: genLine + 1 };
}

const uiDefaults = `@layer kiln-ui-defaults {
  html, body { height: 100%; margin: 0; padding: 0; color: #f4f3f8; font-family: "Inter", sans-serif; font-size: 16px; font-weight: 400; font-synthesis: style; }
  :where([data-kiln-ui]) { box-sizing: border-box; margin: 0; padding: 0; outline: none; }
  :where(button[data-kiln-ui], input[data-kiln-ui]) { font: inherit; color: inherit; letter-spacing: inherit; text-transform: inherit; border: none; }
  :where(button[data-kiln-ui]) { display: flex; background: none; padding: 0; margin: 0; text-align: left; appearance: none; }
  :where(p[data-kiln-ui], h1[data-kiln-ui], h2[data-kiln-ui], h3[data-kiln-ui], h4[data-kiln-ui], h5[data-kiln-ui], h6[data-kiln-ui]) { margin: 0; font-size: inherit; font-weight: inherit; }
  :where(dialog[data-kiln-ui]) { position: absolute; inset: 0; width: auto; height: auto; max-width: none; max-height: none; margin: 0; border: none; padding: 0; background: transparent; color: inherit; overflow: visible; }
  :where([data-kiln-ui="focus"]) { display: flex; }
}
`;

const domContextButton = `import { omit, onCleanup, untrack } from "solid-js";
import { installKilnContextMenu } from "@plasma-media/kiln-runtime-web";
import { Button } from "./ui-primitives.tsx";

export function ContextButton(props) {
  let dispose;
  onCleanup(() => dispose?.());
  return <Button {...omit(props, "onContextMenu", "ref")} ref={element => {
    dispose = installKilnContextMenu(element, () => props.onContextMenu);
    untrack(() => props.ref?.(element));
  }} />;
}
`;

const domKeys = (platform: string) => `import { createContext, useContext, omit, onCleanup, untrack } from "solid-js";
import { createKilnKeyBindings, getKilnActiveRouter, installKilnContextMenu } from "@plasma-media/kiln-runtime-web";
import { Button } from "./ui-primitives.tsx";

const bindings = createKilnKeyBindings(${JSON.stringify(keyTable)}, ${JSON.stringify(platform)});
export const KeyScope = createContext({ dialog: () => undefined, live: () => true });

export function useKeyHandler(handler, depth = 0, names = []) {
  const scope = useContext(KeyScope);
  const router = getKilnActiveRouter();
  const route = router?.current;
  const live = () => scope.live() && (!route || router.current.id === route.id);
  onCleanup(bindings.hook(handler, depth, { dialog: scope.dialog, live }, names));
}

export function KeyDialog(props) {
  let element;
  const parent = useContext(KeyScope);
  const scope = { ...parent, dialog: () => element };
  return <dialog data-kiln-ui="" open aria-modal="true" {...omit(props, "ref", "children")} ref={node => {
    element = node;
    untrack(() => props.ref?.(node));
  }}><KeyScope value={scope}>{props.children}</KeyScope></dialog>;
}

export function KeyButton(props) {
  let disposeKeys, disposeMenu;
  onCleanup(() => { disposeKeys?.(); disposeMenu?.(); });
  return <Button {...omit(props, "onKeyDown", "onKeyUp", "onContextMenu", "keys", "ref")} ref={element => {
    disposeKeys = bindings.button(element, { down: () => props.onKeyDown, up: () => props.onKeyUp }, props.keys ?? []);
    if (props.onContextMenu) disposeMenu = installKilnContextMenu(element, () => props.onContextMenu);
    untrack(() => props.ref?.(element));
  }} />;
}
`;

const domKeyPresence = `import { useContext } from "solid-js";
import { KeyScope } from "./ui-keys.tsx";
` + domPresence.replace("  const content = createMemo", `  const parent = useContext(KeyScope);
  const scope = { ...parent, live: () => parent.live() && visible() };
  const content = createMemo`).replace(
    "    const child = props.children;\n    return typeof child === \"function\" && child.length ? untrack(() => child(() => value())) : child;",
    `    return <KeyScope value={scope}>{(() => {
      const child = props.children;
      return typeof child === "function" && child.length ? untrack(() => child(() => value())) : child;
    })()}</KeyScope>;`,
  );

const domFocusGroup = `import { createEffect, omit, onCleanup } from "solid-js";
import { registerKilnFocusGroup } from "@plasma-media/kiln-runtime-web";

export function FocusGroup(props) {
  let group;
  onCleanup(() => group?.dispose());
  // Applied after the element is made. Every prop is read here, so the group stays as the screen has it now.
  createEffect(() => ({
    id: props.id, kind: props.kind, targets: props.targets && [...props.targets],
    left: props.left, right: props.right, up: props.up, down: props.down, entry: props.entry,
    initialFocus: props.initialFocus, listId: props.listId, outerListId: props.outerListId, outerKey: props.outerKey,
  }), data => group?.set(data));
  return <div data-kiln-ui="focus" role="group"
    data-kiln-focus-zone={props.id}
    data-kiln-focus-kind={props.kind}
    {...omit(props, "kind", "targets", "left", "right", "up", "down", "entry", "initialFocus", "listId", "outerListId", "outerKey")}
    ref={element => { group = registerKilnFocusGroup(element); }} />;
}
`;

// A project without `<input>` keeps this one, which nothing calls.
const domPlainInput = `export function Input(props) {
  return <input data-kiln-ui="" {...omit(props, "onInput", "onSubmit")}
    onInput={event => props.onInput?.(event.currentTarget.value)}
    onKeyDown={event => {
      if (event.key === "Enter" && !event.isComposing) props.onSubmit?.(event.currentTarget.value);
    }} />;
}`;

const domControlledInput = `import { flush } from "solid-js";
export function Input(props) {
  // A controlled field shows \`value\`, also in the middle of a composed word; an accepted text is not
  // touched. The caret stays when the text before it is unchanged, otherwise as many characters
  // stay after it. \`KilnInput\` on Compose does the same.
  function showValue(element, typed, caret) {
    const value = untrack(() => props.value);
    if (value == null) return;
    if (element.value !== value) element.value = value;
    if (value === typed) return;
    const at = value.startsWith(typed.slice(0, caret)) ? caret : Math.max(0, value.length - (typed.length - caret));
    element.setSelectionRange(at, at);
  }
  return <input data-kiln-ui="" {...omit(props, "onInput", "onSubmit")}
    onInput={event => {
      const handler = props.onInput;
      if (!handler) return;
      const element = event.currentTarget;
      const typed = element.value;
      const caret = element.selectionEnd;
      try {
        handler(typed);
      } finally {
        // Solid applies writes later: the answer is read after them.
        flush();
        showValue(element, typed, caret);
      }
    }}
    onKeyDown={event => {
      if (event.key === "Enter" && !event.isComposing) props.onSubmit?.(event.currentTarget.value);
    }} />;
}`;

/** The entry of the history of the page around: a page which is left keeps reading its own. */
export const domPage = `import { createContext } from "solid-js";
export const KilnPage = createContext(null);
`;

const domPrimitives = (platform: string, input: boolean) => `import "./ui-defaults.css";
import { Errored as SolidErrored, For as SolidFor, Show, createEffect, createMemo, createSignal, omit, onCleanup, untrack, useContext as usePageContext } from "solid-js";
import { KilnPage } from "./ui-page.mjs";
import { Dynamic } from "@solidjs/web";
import {
  VirtualListEngine,
  createKilnInfiniteQuerySubscription,
  createKilnQuerySubscription,
  getDomNestedFocus,
  getKilnActiveRouter,
  installKilnScroll,
  kilnAtFocusedSnap,
  kilnDefersScrollOffset,
  kilnInstantly,
  kilnOwnsScrollOffset,
  recordDomNestedFocus,
  registerDomVirtualList,
  registerKilnBackHandler,
} from "@plasma-media/kiln-runtime-web";

export function Button(props) {
  const active = new Set();
  onCleanup(() => { for (const controller of active) controller.abort(); active.clear(); });
  function activate() {
    if (!props.onClick) return;
    const controller = new AbortController();
    active.add(controller);
    try {
      Promise.resolve(props.onClick(controller.signal)).catch(error => {
        if (!controller.signal.aborted) throw error;
      }).finally(() => active.delete(controller));
    } catch (error) {
      active.delete(controller);
      throw error;
    }
  }
  let mounted;
  onCleanup(() => mounted?.removeEventListener("kiln-activate", activate));
  function mount(element) {
    mounted = element;
    element.addEventListener("kiln-activate", activate);
    untrack(() => props.ref?.(element));
  }
  return <button data-kiln-ui="" type="button" {...omit(props, "onClick", "ref")} ref={mount}
    onClick={event => { if (!event.defaultPrevented) activate(); }}>
    {props.children}
  </button>;
}
${input ? domControlledInput : domPlainInput}
export function Scroll(props) {
  const horizontal = untrack(() => props.direction === "x");
  return <Dynamic data-kiln-ui="" data-kiln-scroll={props.direction} component={untrack(() => props.tag)}
    {...omit(props, "tag", "direction", "ref", "style")} ref={element => {
      // Not element.ownerDocument: a cloned template still belongs to the inert document here.
      installKilnScroll(document);
      untrack(() => props.ref?.(element));
    }} style={{ ...(props.style ?? {}), "overflow-x": horizontal ? "auto" : "hidden", "overflow-y": horizontal ? "hidden" : "auto" }} />;
}
export function For(props) {
  const each = createMemo(() => {
    const items = props.each;
    if (!items || props.keyed === false) return items;
    const keys = new Set();
    for (const item of items) {
      const key = typeof props.keyed === "function" ? props.keyed(item) : item;
      if (keys.has(key)) {
        console.error("K201: duplicate list key");
        return [];
      }
      keys.add(key);
    }
    return items;
  });
  const keyed = untrack(() => props.keyed);
  const children = untrack(() => props.children);
  return <SolidFor each={each()} keyed={keyed} fallback={props.fallback}>{children}</SolidFor>;
}
export function Loading(props) {
  let hasLoaded = false;
  const showContent = createMemo(() => {
    if (!props.when) {
      hasLoaded = true;
      return true;
    }
    return props.keepPrevious !== false && hasLoaded;
  });
  onCleanup(() => { hasLoaded = false; });
  return <Show when={showContent()} fallback={props.fallback}>{props.children}</Show>;
}
export function Errored(props) {
  const [dismissed, setDismissed] = createSignal(null);
  const [epoch, setEpoch] = createSignal(0);
  const renderFallback = (message, reset) =>
    typeof props.fallback === "function" ? props.fallback(message, reset) : props.fallback;
  createEffect(() => props.error, err => {
    if (!err) setDismissed(null);
  });
  const activePropError = createMemo(() => {
    const err = props.error;
    if (!err) return null;
    return err === dismissed() ? null : err;
  });
  return <Show when={activePropError()} fallback={
    <Show when={epoch() >= 0} keyed={false}>
      <SolidErrored fallback={(caught, solidReset) => {
        // Solid 2 gives the error as an accessor.
        const err = typeof caught === "function" ? untrack(caught) : caught;
        return renderFallback(err instanceof Error ? err.message : String(err), () => {
          setEpoch(n => n + 1);
          props.onReset?.();
          solidReset();
        });
      }}>{props.children}</SolidErrored>
    </Show>
  }>{err => {
    const message = untrack(err);
    return renderFallback(message, () => {
      setDismissed(message);
      setEpoch(n => n + 1);
      props.onReset?.();
    });
  }}</Show>;
}
// The same keys in the same order.
const sameKeys = (a, b) => a.length === b.length && a.every((key, i) => key === b[i]);
// What places a card in the list, apart from what it shows.
const sameBox = (a, b) => a.type === b.type && a.retained === b.retained && a.offset === b.offset;
export function VirtualList(props) {
  const horizontal = untrack(() => props.direction === "horizontal");
  const fixedItemSize = untrack(() => props.itemSize && props.itemSize > 0 ? props.itemSize : undefined);
  const engine = new VirtualListEngine({
    items: untrack(() => props.items ?? []),
    keyed: untrack(() => props.keyed),
    contentType: untrack(() => props.contentType),
    direction: untrack(() => props.direction),
    itemSize: fixedItemSize,
    estimatedItemSize: untrack(() => props.estimatedItemSize),
    overscan: untrack(() => props.overscan),
    viewportSize: 600,
  });
  const [version, setVersion] = createSignal(0);
  let container;
  let reachEndForSize = -1;
  // Until the box is measured the window is guessed: what is in view in it is not known.
  let boxMeasured = false;
  let detachContainer;
  let unregisterList;
  let restoredRouteId = null;
  let pendingScrollOffset = null;
  const itemObservers = new Set();
  onCleanup(() => {
    detachContainer?.();
    unregisterList?.();
    for (const ro of itemObservers) ro.disconnect();
    itemObservers.clear();
  });
  const bump = () => setVersion(v => v + 1);
  // Instant whatever \`scroll-behavior\` says: these writes keep a place, they are not a movement.
  const applyScrollOffset = offset => {
    if (!container) return;
    container.scrollTo({ [horizontal ? "left" : "top"]: offset, behavior: "instant" });
  };
  const scheduleScrollOffset = offset => {
    pendingScrollOffset = offset;
  };
  // The list writes only what it changed itself: a position read back would cut a smooth scroll.
  const keepingPlace = change => {
    const before = engine.snapshot().scrollOffset;
    change();
    const after = engine.snapshot().scrollOffset;
    if (after !== before && !(container && kilnOwnsScrollOffset(container))) scheduleScrollOffset(after);
  };
  let pendingShift = 0;
  // The position as the last scroll event had it: what it was before the layout changed.
  let seen = 0;
  const tryFocusElement = el => {
    if (!el || typeof el.focus !== "function") return false;
    // The page must not scroll: the Kiln containers place the element (scroll-snap.ts).
    el.focus({ preventScroll: true });
    return document.activeElement === el || el.contains(document.activeElement);
  };
  const focusExactKey = key => {
    if (!container) return null;
    const snapNow = engine.snapshot();
    if (!snapNow.mountedKeys.includes(key)) return null;
    const direct = document.getElementById(key);
    if (direct && container.contains(direct) && tryFocusElement(direct)) return key;
    const wrapper = container.querySelector(\`[data-kiln-item-key="\${CSS.escape(key)}"]\`);
    if (!wrapper) return null;
    const candidates = wrapper.querySelectorAll("button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])");
    for (const candidate of candidates) {
      if (tryFocusElement(candidate)) return key;
    }
    return tryFocusElement(wrapper) ? key : null;
  };
  const focusItemOrNeighbor = targetKey => {
    const exact = focusExactKey(targetKey);
    if (exact !== null) return exact;
    const keys = engine.snapshot().mountedKeys;
    for (const key of keys) {
      if (key === targetKey) continue;
      const focused = focusExactKey(key);
      if (focused !== null) return focused;
    }
    return null;
  };
  const tryRestoreFocus = () => {
    const router = getKilnActiveRouter();
    const entry = router?.current;
    if (!entry || !container) return;
    if (getDomNestedFocus(entry.id)) return;
    const targetFocus = entry.context.focusKey;
    if (!targetFocus || restoredRouteId === entry.id) return;
    const anchor = untrack(() => props.anchorKey) ?? targetFocus;
    const offset = engine.scrollToKey(String(anchor));
    if (offset !== null) {
      scheduleScrollOffset(offset);
      bump();
    }
    if (engine.snapshot().mountedKeys.length === 0) return;
    restoredRouteId = entry.id;
    queueMicrotask(() => {
      if (!container?.isConnected) return;
      if (document.activeElement && container.contains(document.activeElement)) return;
      kilnInstantly(() => focusItemOrNeighbor(String(targetFocus)));
    });
  };
  createEffect(() => props.items, items => {
    keepingPlace(() => engine.setItems(items ?? []));
    bump();
    tryRestoreFocus();
  });
  const snap = createMemo(() => { version(); return engine.snapshot(); });
  // Every event of the list makes a new snapshot; each part of the page follows only its piece of it.
  const byKey = createMemo(() => new Map(snap().items.map(entry => [entry.key, entry])));
  const keys = createMemo(() => snap().mountedKeys, { equals: sameKeys });
  const filled = createMemo(() => !snap().duplicateKey && snap().items.length > 0);
  const beforeSpacer = createMemo(() => snap().beforeSpacer);
  const afterSpacer = createMemo(() => snap().afterSpacer);
  // What the screen was told last: a scroll which changes neither is not news.
  let toldKeys, toldAnchor, toldOffset;
  createEffect(
    () => ({
      current: snap(),
      total: (props.items ?? []).length,
      prefetch: Math.max(1, props.prefetch ?? props.overscan ?? 2),
    }),
    ({ current, total, prefetch }) => {
      untrack(() => {
        if (pendingScrollOffset !== null) {
          const target = pendingScrollOffset;
          pendingScrollOffset = null;
          queueMicrotask(() => applyScrollOffset(target));
        }
        if (pendingShift !== 0) {
          const shift = pendingShift;
          pendingShift = 0;
          queueMicrotask(() => {
            if (!container || kilnOwnsScrollOffset(container)) return;
            const read = () => horizontal ? container.scrollLeft : container.scrollTop;
            if (kilnAtFocusedSnap(container, horizontal)) {
              seen = read();
              engine.setScrollOffset(seen);
              bump();
              return;
            }
            // A snapping browser may already have moved with the element it is snapped to.
            const goal = read() !== seen && Math.abs(read() - seen - shift) < 1 ? read() : read() + shift;
            applyScrollOffset(goal);
            seen = read();
            // The browser rounds the position: what it dropped goes with the next shift. More than
            // a pixel means the end of the content, which is not a debt.
            const rest = goal - read();
            if (Math.abs(rest) < 1) pendingShift += rest;
          });
        }
        if (current.anchorKey !== null && props.onAnchorChange &&
            (current.anchorKey !== toldAnchor || current.anchorOffset !== toldOffset)) {
          toldAnchor = current.anchorKey;
          toldOffset = current.anchorOffset;
          props.onAnchorChange(current.anchorKey, current.anchorOffset);
        }
        if (props.onVisibleKeys && !(toldKeys && sameKeys(toldKeys, current.mountedKeys))) {
          toldKeys = current.mountedKeys;
          props.onVisibleKeys(current.mountedKeys);
        }
        if (boxMeasured && total > 0 && current.lastVisible >= total - 1 - prefetch && reachEndForSize !== total) {
          reachEndForSize = total;
          props.onReachEnd?.();
        }
      });
    },
  );
  const mount = el => {
    detachContainer?.();
    unregisterList?.();
    container = el;
    installKilnScroll(document);
    const listId = untrack(() => props.id);
    if (listId) {
      unregisterList = registerDomVirtualList(listId, {
        scrollToKey(key) {
          const offset = engine.scrollToKey(String(key));
          if (offset === null) return false;
          engine.setFocusRetention(String(key), String(key));
          scheduleScrollOffset(offset);
          bump();
          return true;
        },
        revealKey(key) {
          if (engine.snapshot().mountedKeys.includes(String(key))) return true;
          if (engine.scrollToKey(String(key)) === null) return false;
          engine.setFocusRetention(String(key), String(key));
          bump();
          return true;
        },
        settle() {
          engine.setScrollOffset(horizontal ? el.scrollLeft : el.scrollTop);
          bump();
        },
        focusKey(key) {
          return focusExactKey(String(key));
        },
        getKeys() {
          return engine.snapshot().mountedKeys;
        },
      });
    }
    const readGap = () => {
      const style = getComputedStyle(el);
      const gap = horizontal ? style.columnGap : style.rowGap;
      const value = parseFloat(gap) || 0;
      if (!gap.endsWith("%")) return value;
      const padding = horizontal
        ? parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
        : parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      return value / 100 * ((horizontal ? el.clientWidth : el.clientHeight) - padding);
    };
    const updateViewport = () => {
      const size = horizontal ? el.clientWidth : el.clientHeight;
      if (size > 0) {
        boxMeasured = true;
        const font = getComputedStyle(el).fontSize || "16px";
        keepingPlace(() => {
          engine.setGap(readGap());
          engine.setViewport(size, \`\${el.clientWidth}x\${el.clientHeight}@\${font}\`);
          const anchor = untrack(() => props.anchorKey);
          if (anchor !== undefined) engine.scrollToKey(String(anchor));
        });
        const at = engine.snapshot().scrollOffset;
        if (at !== 0 && (horizontal ? el.scrollLeft : el.scrollTop) === 0 && !kilnOwnsScrollOffset(el)) scheduleScrollOffset(at);
        bump();
        tryRestoreFocus();
      }
    };
    const onScroll = () => {
      seen = horizontal ? el.scrollLeft : el.scrollTop;
      if (kilnDefersScrollOffset(el)) return;
      engine.setScrollOffset(seen);
      bump();
    };
    const onFocusIn = event => {
      const target = event.target?.closest?.("[data-kiln-item-key]");
      if (target && el.contains(target)) {
        const itemKey = target.dataset.kilnItemKey ?? null;
        engine.setFocusRetention(itemKey);
        if (listId && itemKey !== null) {
          const parentItem = el.parentElement?.closest?.("[data-kiln-item-key]");
          const parentList = parentItem?.closest?.('[data-kiln-ui="virtual-list"]');
          const router = getKilnActiveRouter();
          if (router && parentList?.id && parentItem?.dataset?.kilnItemKey) {
            recordDomNestedFocus(router.current.id, {
              outerListId: parentList.id,
              rowKey: parentItem.dataset.kilnItemKey,
              innerListId: listId,
              itemKey,
            });
          }
        }
      }
    };
    const onFocusOut = event => {
      if (event.relatedTarget && !el.contains(event.relatedTarget)) {
        engine.setFocusRetention(null, null);
        bump();
      }
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("focusin", onFocusIn);
    el.addEventListener("focusout", onFocusOut);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateViewport) : null;
    ro?.observe(el);
    updateViewport();
    detachContainer = () => {
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("focusin", onFocusIn);
      el.removeEventListener("focusout", onFocusOut);
      ro?.disconnect();
    };
  };
  const slot = untrack(() => props.children);
  return <div data-kiln-ui="virtual-list" data-kiln-scroll={horizontal ? "x" : "y"} id={props.id} class={props.class} ref={mount}
    style={{
      "position": "relative",
      "overflow-x": horizontal ? "auto" : "hidden",
      "overflow-y": horizontal ? "hidden" : "auto",
      "display": "flex",
      "flex-direction": horizontal ? "row" : "column",
      // The list itself keeps the place of its anchor.
      "overflow-anchor": "none",
    }}>
    <Show when={filled()} fallback={props.fallback}>
      <div data-kiln-spacer="before" style={horizontal
        ? { "display": beforeSpacer() > 0 ? "block" : "none", "min-width": beforeSpacer() + "px", "flex-shrink": "0" }
        : { "display": beforeSpacer() > 0 ? "block" : "none", "min-height": beforeSpacer() + "px", "flex-shrink": "0" }} />
      <SolidFor each={keys()}>{key => {
        // The card's own sources: its readers run when its value changes, not when the window does.
        // A card on its way out may still be asked and keeps what it had.
        const item = createMemo(previous => { const entry = byKey().get(key); return entry ? entry.item : previous; });
        const index = createMemo(previous => byKey().get(key)?.index ?? previous ?? 0);
        const box = createMemo(previous => {
          const entry = byKey().get(key);
          if (!entry) return previous ?? { type: "default", retained: false, offset: 0 };
          return { type: entry.contentType, retained: entry.retained, offset: entry.retained ? entry.offset : 0 };
        }, { equals: sameBox });
        let itemRo;
        onCleanup(() => { if (itemRo) { itemRo.disconnect(); itemObservers.delete(itemRo); } });
        const itemStyle = () => {
          const current = box();
          const base = fixedItemSize !== undefined
            ? (horizontal
              ? { "width": fixedItemSize + "px", "min-width": fixedItemSize + "px", "flex-shrink": "0" }
              : { "height": fixedItemSize + "px", "min-height": fixedItemSize + "px", "flex-shrink": "0" })
            : { "flex-shrink": "0" };
          if (!current.retained) return base;
          return horizontal
            ? { ...base, "position": "absolute", "left": current.offset + "px", "top": "0px" }
            : { ...base, "position": "absolute", "top": current.offset + "px", "left": "0px" };
        };
        return <div data-kiln-item-key={key} data-kiln-content-type={box().type}
          data-kiln-retained={box().retained ? "true" : undefined}
          style={itemStyle()}
          onFocusIn={() => engine.setFocusRetention(key)}
          ref={node => {
            if (fixedItemSize !== undefined) return;
            itemRo = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
              const rect = node.getBoundingClientRect();
              const measured = horizontal ? rect.width : rect.height;
              if (engine.measure(key, measured)) {
                if (container && kilnOwnsScrollOffset(container)) {
                  engine.setScrollOffset(horizontal ? container.scrollLeft : container.scrollTop);
                } else {
                  pendingShift += engine.anchorShift();
                }
                bump();
              }
            }) : null;
            if (itemRo) { itemObservers.add(itemRo); itemRo.observe(node); }
          }}>{slot(item, index)}</div>;
      }}</SolidFor>
      <div data-kiln-spacer="after" style={horizontal
        ? { "display": afterSpacer() > 0 ? "block" : "none", "min-width": afterSpacer() + "px", "flex-shrink": "0" }
        : { "display": afterSpacer() > 0 ? "block" : "none", "min-height": afterSpacer() + "px", "flex-shrink": "0" }} />
    </Show>
  </div>;
}
export function useQuery(options) {
  const readOptions = () => ({
    queryKey: [...options.queryKey],
    queryFn: options.queryFn,
    staleTime: options.staleTime,
    gcTime: options.gcTime,
    enabled: options.enabled,
    retry: options.retry,
    retryDelay: options.retryDelay,
  });
  let setState;
  const initialOpts = untrack(readOptions);
  let prevSig = JSON.stringify([initialOpts.queryKey, initialOpts.enabled ?? true]);
  let sub = untrack(() => createKilnQuerySubscription(initialOpts, next => setState?.(next)));
  const [state, set] = createSignal(sub.initial);
  setState = set;
  createEffect(readOptions, next => {
    const nextSig = JSON.stringify([next.queryKey, next.enabled ?? true]);
    if (nextSig === prevSig) return;
    prevSig = nextSig;
    untrack(() => {
      sub.unsubscribe();
      sub = createKilnQuerySubscription(next, val => set(val));
      set(sub.initial);
    });
  });
  onCleanup(() => sub.unsubscribe());
  return state;
}
export function useInfiniteQuery(options) {
  const readOptions = () => ({
    queryKey: [...options.queryKey],
    initialPageParam: options.initialPageParam,
    queryFn: options.queryFn,
    getNextPageParam: options.getNextPageParam,
    staleTime: options.staleTime,
    gcTime: options.gcTime,
    enabled: options.enabled,
    retry: options.retry,
    retryDelay: options.retryDelay,
  });
  let setState;
  const initialOpts = untrack(readOptions);
  let prevSig = JSON.stringify([initialOpts.queryKey, initialOpts.enabled ?? true]);
  let sub = untrack(() => createKilnInfiniteQuerySubscription(initialOpts, next => setState?.(next)));
  const [state, set] = createSignal(sub.initial);
  setState = set;
  createEffect(readOptions, next => {
    const nextSig = JSON.stringify([next.queryKey, next.enabled ?? true]);
    if (nextSig === prevSig) return;
    prevSig = nextSig;
    untrack(() => {
      sub.unsubscribe();
      sub = createKilnInfiniteQuerySubscription(next, val => set(val));
      set(sub.initial);
    });
  });
  onCleanup(() => sub.unsubscribe());
  return state;
}
export function useNavigate() {
  return destination => {
    const router = getKilnActiveRouter();
    router?.navigate(destination);
  };
}
export function useGoBack() {
  return () => getKilnActiveRouter()?.back() ?? false;
}
export function useBackHandler(handler, depth = 0) {
  const router = getKilnActiveRouter();
  const dispose = router ? router.useBackHandler(handler, depth) : registerKilnBackHandler(handler, depth);
  if (typeof dispose === "function") onCleanup(dispose);
}
// A page reads its own entry, which never changes; what is outside a page follows the current one.
function routeValue(read) {
  const page = usePageContext(KilnPage);
  if (page) {
    const value = read(page);
    return () => value;
  }
  const router = getKilnActiveRouter();
  const [value, setValue] = createSignal(read(router?.current));
  if (router) onCleanup(router.subscribe(entry => setValue(read(entry))));
  return value;
}
export function useRouteParams() {
  return routeValue(entry => entry?.destination.params ?? {});
}
// \`fields\` are those of the type of the call, written by the build: name, kind, whether it is required.
export function useSearch(fields = []) {
  return routeValue(entry => {
    const given = entry?.destination.search ?? {};
    const search = Object.create(null);
    for (const [name, kind, required] of fields) {
      if (Object.hasOwn(given, name) && typeof given[name] === kind) search[name] = given[name];
      else if (required) search[name] = kind === "string" ? "" : kind === "number" ? 0 : false;
    }
    return search;
  });
}
export function useRouteContext() {
  const router = getKilnActiveRouter();
  return {
    scrollAnchor: () => router?.current.context.scrollAnchor ?? null,
    focusKey: () => router?.current.context.focusKey ?? null,
    save(scrollAnchor, focusKey) {
      router?.saveContext({
        ...(scrollAnchor !== null ? { scrollAnchor } : {}),
        ...(focusKey !== null ? { focusKey } : {}),
      });
    },
  };
}
// Остаётся только в мёртвом коде: живые вызовы заменены постоянной до печати.
export function usePlatform() { return ${JSON.stringify(platform)}; }
// Значение \`setTvMode\` — одно на приложение и между запусками не хранится.
const [tvOverride, setTvOverride] = createSignal(null, { ownedWrite: true });
export function setTvMode(value) { setTvOverride(value ?? null); }
export function useTvMode() { return () => tvOverride() ?? ${platform !== "web"}; }
// Те же правила, что у \`@media (min-width: …)\`: 599.5px — ещё \`compact\`.
export function useWindowClass() {
  const medium = window.matchMedia("(min-width: 600px)");
  const expanded = window.matchMedia("(min-width: 840px)");
  const read = () => expanded.matches ? "expanded" : medium.matches ? "medium" : "compact";
  const [windowClass, setWindowClass] = createSignal(read(), { ownedWrite: true });
  const update = () => setWindowClass(read());
  medium.addEventListener("change", update);
  expanded.addEventListener("change", update);
  onCleanup(() => {
    medium.removeEventListener("change", update);
    expanded.removeEventListener("change", update);
  });
  return windowClass;
}
export function logFrame(tag, message) {
  const emit = () => console.info(\`[\${tag}] \${message}\`);
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(emit);
  else emit();
}
`;
