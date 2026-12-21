import { basename, dirname, posix } from "node:path";
import { flowTags, primitiveTags, reactiveNames, type UiEdit, type UiModule } from "@plasma-media/kiln-frontend";
import type { CssIr } from "@plasma-media/kiln-css-compiler";
import { buildSourceMapV3, jsFileNameForModule, type LineMapping } from "@plasma-media/kiln-logic";
import { serialize } from "@plasma-media/kiln-ir";

const primitives = Object.keys(primitiveTags);
export const domUiPath = (source: string) => `dom/ui/${source}`;
function relativeImport(from: string, to: string) {
  const path = posix.relative(dirname(from), to);
  return path.startsWith(".") ? path : `./${path}`;
}

export function emitDomUi(module: UiModule, css: CssIr | undefined, outputs: Map<string, string>) {
  const file = domUiPath(module.file);
  const edits: UiEdit[] = [...module.edits];
  for (const entry of module.imports) {
    let text = "";
    const names = entry.names.filter(name => !name.typeOnly);
    if (entry.css) {
      const classes = css?.modules.find(item => item.file === entry.css)?.classes;
      text = `const ${entry.names[0].local} = ${JSON.stringify(classes ?? {})};`;
    } else if (entry.specifier === "@plasma-media/kiln-primitives") {
      const hooks = names.filter(name => reactiveNames.includes(name.imported));
      if (hooks.length) text = `import { ${hooks.map(name => `${name.imported} as ${name.local}`).join(", ")} } from "solid-js";`;
    } else if (entry.file && names.length) {
      const path = entry.file.endsWith(".tsx") ? domUiPath(entry.file) : `dom/logic/${jsFileNameForModule(entry.file)}`;
      const named = names.filter(name => name.imported !== "default").map(name => `${name.imported} as ${name.local}`);
      const bindings = names.filter(name => name.imported === "default").map(name => name.local);
      if (named.length) bindings.push(`{ ${named.join(", ")} }`);
      text = `import ${bindings.join(", ")} from ${JSON.stringify(relativeImport(file, path))};`;
    }
    edits.push({ start: entry.start, end: entry.end, text });
  }
  const used = new Set(module.edits.map(edit => edit.text));
  const bindings = [...primitives, "For"].filter(name => used.has(`__kiln${name}`));
  const flow = flowTags.filter(name => name !== "For" && used.has(`__kiln${name}`));
  const imports = [
    bindings.length ? `import { ${bindings.map(name => `${name} as __kiln${name}`).join(", ")} } from ${JSON.stringify(relativeImport(file, "dom/ui-primitives.tsx"))};` : "",
    flow.length ? `import { ${flow.map(name => `${name} as __kiln${name}`).join(", ")} } from "solid-js";` : "",
  ].filter(Boolean);
  const { code, mappings, lines } = mappedEdits(module.source, edits, imports.length ? imports.join("\n") + "\n" : "");
  const map = buildSourceMapV3(basename(file), [module.file], mappings, lines, [module.source]);
  outputs.set(file, code + `\n//# sourceMappingURL=${basename(file)}.map\n`);
  outputs.set(`${file}.map`, serialize(map));
  if (bindings.length) {
    outputs.set("dom/ui-primitives.tsx", domPrimitives);
    outputs.set("dom/ui-defaults.css", uiDefaults);
  }
}

// Retain authored UTF-16 columns through replacements, including CRLF.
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
  for (const edit of edits.sort((a, b) => a.start - b.start)) {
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
  :where([data-kiln-ui]) { box-sizing: border-box; }
  :where([data-kiln-ui="box"], [data-kiln-ui="focus"]) { display: flex; }
}
`;

const domPrimitives = `import "./ui-defaults.css";
import { For as SolidFor, createMemo, omit, onCleanup, untrack } from "solid-js";
import { Dynamic } from "@solidjs/web";

export function Box(props) { return <div data-kiln-ui="box" {...props} />; }
export function Text(props) {
  return <Dynamic data-kiln-ui="" component={props.heading ? "h" + props.heading : "span"} {...omit(props, "heading")} />;
}
export function Image(props) { return <img data-kiln-ui="" alt="" {...props} />; }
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
    {props.children ?? props.title}
  </button>;
}
export function Input(props) {
  return <input data-kiln-ui="" {...omit(props, "onInput", "onSubmit")}
    onInput={event => props.onInput?.(event.currentTarget.value)}
    onKeyDown={event => {
      if (event.key === "Enter" && !event.isComposing) props.onSubmit?.(event.currentTarget.value);
    }} />;
}
export function Scroll(props) {
  return <div data-kiln-ui="" {...omit(props, "direction")} style={{ overflowX: props.direction === "horizontal" ? "auto" : "hidden",
    overflowY: props.direction === "horizontal" ? "hidden" : "auto" }} />;
}
export function Overlay(props) {
  return <div data-kiln-ui="" {...omit(props, "modal")} role={props.modal ? "dialog" : undefined} aria-modal={props.modal || undefined}
    style={{ position: "absolute", inset: 0 }} />;
}
export function FocusGroup(props) { return <div data-kiln-ui="focus" role="group" {...props} />; }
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
`;
