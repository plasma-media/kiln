import { basename, dirname, posix } from "node:path";
import { flowTags, primitiveTags, reactiveNames, uiHookNames, type UiEdit, type UiModule } from "@plasma-media/kiln-frontend";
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
      const uiHooks = names.filter(name => uiHookNames.includes(name.imported) && name.imported !== "useTranslation");
      const trHook = names.filter(name => name.imported === "useTranslation");
      const lines: string[] = [];
      if (hooks.length) lines.push(`import { ${hooks.map(name => `${name.imported} as ${name.local}`).join(", ")} } from "solid-js";`);
      if (uiHooks.length) lines.push(`import { ${uiHooks.map(name => `${name.imported} as ${name.local}`).join(", ")} } from ${JSON.stringify(relativeImport(file, "dom/ui-primitives.tsx"))};`);
      if (trHook.length) lines.push(`import { ${trHook.map(name => `${name.imported} as ${name.local}`).join(", ")} } from ${JSON.stringify(relativeImport(file, "translations.mjs"))};`);
      text = lines.join("\n");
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
  const customFlow = ["For", "Loading", "Errored"];
  const bindings = [...primitives, ...customFlow].filter(name => used.has(`__kiln${name}`));
  const flow = flowTags.filter(name => !customFlow.includes(name) && used.has(`__kiln${name}`));
  const imports = [
    bindings.length ? `import { ${bindings.map(name => `${name} as __kiln${name}`).join(", ")} } from ${JSON.stringify(relativeImport(file, "dom/ui-primitives.tsx"))};` : "",
    flow.length ? `import { ${flow.map(name => `${name} as __kiln${name}`).join(", ")} } from "solid-js";` : "",
  ].filter(Boolean);
  const { code, mappings, lines } = mappedEdits(module.source, edits, imports.length ? imports.join("\n") + "\n" : "");
  // Keep source path relative to the emitted map's directory so Rollup/Vite doesn't duplicate directory segments (F9).
  const map = buildSourceMapV3(basename(file), [basename(module.file)], mappings, lines, [module.source]);
  outputs.set(file, code + `\n//# sourceMappingURL=${basename(file)}.map\n`);
  outputs.set(`${file}.map`, serialize(map));
  const usesUiHooks = module.imports.some(entry => entry.specifier === "@plasma-media/kiln-primitives" &&
    entry.names.some(name => !name.typeOnly && uiHookNames.includes(name.imported) && name.imported !== "useTranslation"));
  if (bindings.length || usesUiHooks) {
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
import { Errored as SolidErrored, For as SolidFor, Show, createEffect, createMemo, createSignal, omit, onCleanup, untrack } from "solid-js";
import { Dynamic } from "@solidjs/web";
import {
  VirtualListEngine,
  createKilnInfiniteQuerySubscription,
  createKilnQuerySubscription,
  getKilnActiveRouter,
} from "@plasma-media/kiln-runtime-web";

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
export function Loading(props) {
  let hasLoaded = false;
  let lastView = null;
  onCleanup(() => { hasLoaded = false; lastView = null; });
  return <Show when={!props.when} fallback={
    props.keepPrevious !== false && hasLoaded ? lastView : props.fallback
  }>{() => {
    hasLoaded = true;
    lastView = props.children;
    return lastView;
  }}</Show>;
}
export function Errored(props) {
  const [dismissed, setDismissed] = createSignal(null);
  const [epoch, setEpoch] = createSignal(0);
  const renderFallback = (message, reset) =>
    typeof props.fallback === "function" ? props.fallback(message, reset) : props.fallback;
  const activePropError = createMemo(() => {
    const err = props.error;
    if (!err) return null;
    return err === dismissed() ? null : err;
  });
  return <Show when={activePropError()} fallback={
    <Show when={epoch() >= 0} keyed={false}>
      <SolidErrored fallback={(err, solidReset) => renderFallback(err instanceof Error ? err.message : String(err), () => {
        setEpoch(n => n + 1);
        props.onReset?.();
        solidReset();
      })}>{props.children}</SolidErrored>
    </Show>
  }>{err => renderFallback(err(), () => {
    setDismissed(err());
    setEpoch(n => n + 1);
    props.onReset?.();
  })}</Show>;
}
export function VirtualList(props) {
  const horizontal = untrack(() => props.direction === "horizontal");
  const engine = new VirtualListEngine({
    items: untrack(() => props.items ?? []),
    keyed: untrack(() => props.keyed),
    contentType: untrack(() => props.contentType),
    direction: untrack(() => props.direction),
    itemSize: untrack(() => props.itemSize),
    estimatedItemSize: untrack(() => props.estimatedItemSize),
    overscan: untrack(() => props.overscan),
    viewportSize: 600,
  });
  const [version, setVersion] = createSignal(0);
  let container;
  let reachEndForSize = -1;
  let detachContainer;
  const itemObservers = new Set();
  onCleanup(() => {
    detachContainer?.();
    for (const ro of itemObservers) ro.disconnect();
    itemObservers.clear();
  });
  const bump = () => setVersion(v => v + 1);
  createEffect(() => props.items, items => {
    engine.setItems(items ?? []);
    if (container) {
      const snap = engine.snapshot();
      if (horizontal) container.scrollLeft = snap.scrollOffset;
      else container.scrollTop = snap.scrollOffset;
    }
    bump();
  });
  const snap = createMemo(() => { version(); return engine.snapshot(); });
  createEffect(() => snap(), current => {
    if (current.anchorKey !== null) props.onAnchorChange?.(current.anchorKey, current.anchorOffset);
    props.onVisibleKeys?.(current.mountedKeys);
    const total = (props.items ?? []).length;
    const prefetch = Math.max(1, props.prefetch ?? props.overscan ?? 2);
    if (total > 0 && current.endIndex >= total - 1 - prefetch && reachEndForSize !== total) {
      reachEndForSize = total;
      props.onReachEnd?.();
    }
  });
  const mount = el => {
    detachContainer?.();
    container = el;
    const updateViewport = () => {
      const size = horizontal ? el.clientWidth : el.clientHeight;
      if (size > 0) {
        const font = getComputedStyle(el).fontSize || "16px";
        engine.setViewport(size, \`\${el.clientWidth}x\${el.clientHeight}@\${font}\`);
        if (props.anchorKey !== undefined) {
          const offset = engine.scrollToKey(String(props.anchorKey));
          if (offset !== null) {
            if (horizontal) el.scrollLeft = offset;
            else el.scrollTop = offset;
          }
        }
        bump();
      }
    };
    const onScroll = () => {
      engine.setScrollOffset(horizontal ? el.scrollLeft : el.scrollTop);
      bump();
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateViewport) : null;
    ro?.observe(el);
    updateViewport();
    detachContainer = () => {
      el.removeEventListener("scroll", onScroll);
      ro?.disconnect();
    };
  };
  const slot = untrack(() => props.children);
  return <div data-kiln-ui="virtual-list" id={props.id} class={props.class} ref={mount}
    style={{ overflowX: horizontal ? "auto" : "hidden", overflowY: horizontal ? "hidden" : "auto",
      display: "flex", flexDirection: horizontal ? "row" : "column" }}>
    <Show when={!snap().duplicateKey && snap().items.length > 0} fallback={props.fallback}>
      <div data-kiln-spacer="before" style={horizontal ? { minWidth: snap().beforeSpacer + "px", flexShrink: 0 } : { minHeight: snap().beforeSpacer + "px", flexShrink: 0 }} />
      <SolidFor each={snap().items} keyed={entry => entry.key}>{entry => {
        const item = () => entry().item;
        const index = () => entry().index;
        let itemRo;
        onCleanup(() => { if (itemRo) { itemRo.disconnect(); itemObservers.delete(itemRo); } });
        return <div data-kiln-item-key={entry().key} data-kiln-content-type={entry().contentType}
          onFocusIn={() => engine.setFocusRetention(entry().key)}
          ref={node => {
            if (props.itemSize) return;
            itemRo = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
              const rect = node.getBoundingClientRect();
              const measured = horizontal ? rect.width : rect.height;
              if (engine.measure(entry().key, measured)) bump();
            }) : null;
            if (itemRo) { itemObservers.add(itemRo); itemRo.observe(node); }
          }}>{slot(item, index)}</div>;
      }}</SolidFor>
      <div data-kiln-spacer="after" style={horizontal ? { minWidth: snap().afterSpacer + "px", flexShrink: 0 } : { minHeight: snap().afterSpacer + "px", flexShrink: 0 }} />
    </Show>
  </div>;
}
export function useQuery(options) {
  let setState;
  const sub = createKilnQuerySubscription(options, next => setState?.(next));
  const [state, set] = createSignal(sub.initial);
  setState = set;
  onCleanup(sub.unsubscribe);
  return state;
}
export function useInfiniteQuery(options) {
  let setState;
  const sub = createKilnInfiniteQuerySubscription(options, next => setState?.(next));
  const [state, set] = createSignal(sub.initial);
  setState = set;
  onCleanup(sub.unsubscribe);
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
  if (!router) return;
  const dispose = router.useBackHandler(handler, depth);
  if (typeof dispose === "function") onCleanup(dispose);
}
export function useRouteParams() {
  const router = getKilnActiveRouter();
  const [params, setParams] = createSignal(router?.current.destination.params ?? {});
  if (router) {
    const unsub = router.subscribe(entry => setParams(entry.destination.params ?? {}));
    onCleanup(unsub);
  }
  return params;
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
`;
