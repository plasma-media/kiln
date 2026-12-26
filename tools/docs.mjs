#!/usr/bin/env node
// Tables of docs/guide are built from the compiler's catalogs and `core/api`.
//   node tools/docs.mjs          rewrite the marked regions
//   node tools/docs.mjs --check  fail when a region differs from its catalog
// A region is `<!-- gen:NAME -->` … `<!-- /gen -->`. cli/test/docs.test.ts checks the rest.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { htmlAttributes, htmlTags, removedPrimitives, tagAttributes } from "../core/ir/index.ts";
import { JS_CATALOG, JS_HINTS } from "../core/logic/js-catalog.ts";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = file => readFileSync(join(root, file), "utf8");
const json = file => JSON.parse(read(file));

export const api = read("core/api/index.d.ts");
const jsxApi = read("core/api/jsx-runtime.d.ts");
export const cssCatalog = json("spec/css/catalog.json");
export const diagnostics = json("spec/diagnostics.json").diagnostics;
const dialect = json("spec/css/dialect.json");
const cssSupport = json("targets/compose/css-support.json");

const code = text => `\`${text}\``;
const cell = text => text.replaceAll("|", "\\|");
const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${head.map(() => " --- ").join("|")}|`,
  ...rows.map(row => `| ${row.map(cell).join(" | ")} |`)].join("\n");

/** Text between the braces which follow `header` in `source`. */
function braces(source, header) {
  const start = source.indexOf(header);
  if (start < 0) throw new Error(`core/api: no ${header}`);
  const open = source.indexOf("{", start + header.length - 1);
  let depth = 0;
  for (let at = open; at < source.length; at++) {
    if (source[at] === "{") depth++;
    else if (source[at] === "}" && --depth === 0) return source.slice(open + 1, at);
  }
  throw new Error(`core/api: unbalanced ${header}`);
}

/** Members of an object type: `name?: type;`, one per statement at the top level. */
function members(body) {
  const out = [];
  let depth = 0, from = 0;
  const text = body.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  for (let at = 0; at <= text.length; at++) {
    const char = text[at];
    if ("{([<".includes(char)) depth++;
    else if ("})]".includes(char) || char === ">" && text[at - 1] !== "=") depth--;
    if (at === text.length || char === ";" && depth === 0) {
      const statement = text.slice(from, at).trim().replace(/\s+/g, " ");
      from = at + 1;
      const match = /^(?:readonly )?("[^"]+"|[\w]+)(\?)?(\(.*\))?: (.*)$/.exec(statement);
      const method = /^([\w]+)(<[^>]*>)?(\(.*\)): (.*)$/.exec(statement);
      if (match && !match[3]) out.push({ name: match[1].replaceAll('"', ""), optional: !!match[2], type: match[4] });
      else if (method) out.push({ name: method[1], optional: false, type: `${method[3]} => ${method[4]}` });
      else if (statement) throw new Error(`core/api: cannot read "${statement}"`);
    }
  }
  return out;
}

/** Members of every overload of a component, merged by name. */
function componentProps(name) {
  const merged = new Map();
  let at = 0;
  const pattern = new RegExp(`export function ${name}(<[^(]*>)?\\(props: \\{`, "g");
  for (let match; (match = pattern.exec(api)); at++) {
    for (const item of members(braces(api.slice(match.index), "props: {"))) {
      const found = merged.get(item.name);
      if (!found) merged.set(item.name, { ...item, types: [item.type] });
      else {
        found.optional ||= item.optional;
        if (!found.types.includes(item.type)) found.types.push(item.type);
      }
    }
  }
  if (!at) throw new Error(`core/api: no component ${name}`);
  return [...merged.values()].map(item => ({ ...item, type: item.types.join(" or ") }));
}

const interfaceProps = name => {
  const header = new RegExp(`export interface ${name}\\b[^{]*\\{`).exec(api);
  if (!header) throw new Error(`core/api: no interface ${name}`);
  return members(braces(api.slice(header.index), "{"));
};

/**
 * Words which the types cannot say: default and meaning. An attribute of the catalog without an
 * entry here fails the test, so a new attribute cannot stay undocumented.
 */
const notes = {
  VirtualList: {
    id: ["—", "name of the list; needed by `listId` of a `FocusGroup` and to restore position"],
    class: ["—", "size and paint of the viewport; `row-gap`/`column-gap` = space between items"],
    items: ["—", "data; `null`, `undefined` or empty shows `fallback`"],
    keyed: ["—", "stable unique key of an item; a duplicate shows `fallback` (`K201` in the log)"],
    contentType: ["—", "items of one type reuse each other's views"],
    direction: ["`\"vertical\"`", "write it as a string literal"],
    itemSize: ["—", "fixed size along the list, dp / CSS px; fastest"],
    estimatedItemSize: ["web 100, Android 150", "guess for measured items"],
    overscan: ["web 2; Android 2 ahead, 1 behind", "items kept composed outside the viewport"],
    prefetch: ["`overscan`, else 2", "items prepared ahead; also how early `onReachEnd` fires"],
    anchorKey: ["—", "key to keep in view, to restore a position"],
    onAnchorChange: ["—", "first visible key and its offset"],
    onReachEnd: ["—", "called once per list length when the end is near"],
    onVisibleKeys: ["—", "keys of mounted items"],
    fallback: ["nothing", "shown when there are no items"],
    children: ["—", "`(item, index) => …`; both are functions: `item()`, `index()`"],
  },
  FocusGroup: {
    id: ["—", "name of the group; other groups point to it"],
    class: ["—", "layout of the group, as for `div`"],
    "aria-label": ["—", "label for screen readers"],
    ref: ["—", "`{ focus() }` of the element"],
    children: ["—", "content; may be empty (a group is only a declaration)"],
    onFocus: ["—", "not for groups: put it on the control"],
    onBlur: ["—", "not for groups: put it on the control"],
    kind: ["`\"shelf\"`", "rules of movement, table below"],
    targets: ["—", "`id`s of the controls of the group, in order; without `id` and `targets` the group does nothing"],
    left: ["—", "`id` of the group to go to at the left edge"],
    right: ["—", "the same, right edge"],
    up: ["—", "the same, top edge"],
    down: ["—", "the same, bottom edge"],
    entry: ["first usable target", "target of the first entry"],
    initialFocus: ["—", "target which takes focus when the screen opens"],
    listId: ["—", "`VirtualList` which holds the targets; focus scrolls it first"],
    outerListId: ["—", "outer list which holds that list"],
    outerKey: ["—", "key of the row in the outer list"],
  },
  For: {
    each: ["—", "items"],
    keyed: ["`true`", "function: key of an item; `true`: the item itself; `false`: by position"],
    fallback: ["nothing", "shown when `each` is empty"],
    children: ["—", "`(item, index)`; which one is a function depends on `keyed`, see above"],
  },
  Show: {
    when: ["—", "condition"],
    fallback: ["nothing", "shown when `when` is falsy"],
    keyed: ["`false`", "`true`: content is rebuilt when the value changes and gets the value itself"],
    children: ["—", "content, or `(value) => …`; without `keyed` the value is a function"],
  },
  Switch: { fallback: ["nothing", "shown when no `Match` is true"], children: ["—", "`Match` elements"] },
  Match: { when: ["—", "condition; the first true `Match` wins"], children: ["—", "content"] },
  Loading: {
    when: ["`false`", "`true` shows `fallback`"],
    keepPrevious: ["`true`", "after the first content, keep it during the next load"],
    fallback: ["nothing", "skeleton or spinner"],
    children: ["—", "content"],
  },
  Errored: {
    error: ["—", "message of a data error; `null` hides it"],
    onReset: ["—", "called by `reset`: retry here"],
    fallback: ["—", "markup, or `(message, reset) => …`"],
    children: ["—", "content; errors thrown inside are caught too"],
  },
  UiQueryOptions: {
    queryKey: ["—", "cache key; include everything the answer depends on"],
    queryFn: ["—", "loads the data"],
    staleTime: ["0", "ms during which data is fresh"],
    gcTime: ["300000", "ms an unused entry stays in the cache"],
    enabled: ["`true`", "`false`: do not load"],
    retry: ["0", "number of retries"],
    retryDelay: ["library default", "ms between retries"],
  },
  UiInfiniteQueryOptions: {
    initialPageParam: ["—", "parameter of the first page"],
    getNextPageParam: ["—", "next parameter, or `null` at the end"],
  },
  UiQueryResult: {
    status: ["", "`\"pending\"`, `\"error\"` or `\"success\"`"],
    data: ["", "last answer or `null`"],
    error: ["", "message or `null`"],
    isLoading: ["", "first load is running"],
    isFetching: ["", "any load is running"],
    refetch: ["", "load again"],
  },
  UiInfiniteQueryResult: {
    pages: ["", "answers, one per page"],
    pageParams: ["", "parameters of those pages"],
    isFetchingNextPage: ["", "the next page is loading"],
    hasNextPage: ["", "`getNextPageParam` did not return `null`"],
    fetchNextPage: ["", "load the next page"],
  },
  FileRouteConfig: {
    component: ["—", "the screen component"],
    search: ["none", "query parameters and their types; `?` marks optional ones"],
    history: ["`true`", "`false`: a temporary screen which Back and Forward skip"],
  },
  RouteDestinationInput: {
    to: ["—", "path of the route, a string literal"],
    params: ["—", "values of `$name` segments"],
    search: ["—", "query parameters"],
    replace: ["`false`", "replace the current history entry"],
  },
  RouteContextHandle: {
    scrollAnchor: ["", "saved scroll key of this history entry"],
    focusKey: ["", "saved focus target of this entry"],
    save: ["", "store both"],
  },
};

function propsTable(name, items) {
  const own = notes[name] ?? {};
  const inherited = name === "UiInfiniteQueryOptions" ? notes.UiQueryOptions
    : name === "UiInfiniteQueryResult" ? notes.UiQueryResult : {};
  return table(["name", "type", "default", "meaning"], items.map(item => {
    const note = own[item.name] ?? inherited[item.name];
    if (!note) throw new Error(`tools/docs.mjs: no note for ${name}.${item.name}`);
    return [code(item.name) + (item.optional ? "" : " *"), code(item.type), note[0] || "—", note[1]];
  }));
}

/** Attributes of the tags: types come from jsx-runtime.d.ts, the lists from core/ir. */
function elementAttributes() {
  const typed = name => {
    const header = new RegExp(`export interface ${name}\\b[^{]*\\{`).exec(jsxApi);
    return members(braces(jsxApi.slice(header.index), "{"));
  };
  const focusable = typed("Focusable");
  const interfaces = { Common: typed("Common"), img: typed("ImgAttributes"),
    svg: [...typed("SvgAttributes"), ...typed("SvgPresentationAttributes")],
    button: [...typed("ButtonAttributes"), ...focusable], input: [...typed("InputAttributes"), ...focusable] };
  const rows = [];
  const add = (tags, names, source) => {
    for (const name of names) {
      const found = source.find(item => item.name === name);
      if (!found) throw new Error(`jsx-runtime.d.ts: no ${name} for ${tags}`);
      rows.push([tags, code(name) + (found.optional ? "" : " *"), code(found.type)]);
    }
  };
  add("every tag", htmlAttributes, interfaces.Common);
  for (const [tag, names] of Object.entries(tagAttributes)) add(code(`<${tag}>`), names, interfaces[tag]);
  return table(["tags", "attribute", "type"], rows);
}

function tags() {
  const meaning = {
    Box: "block container (flex when `display: flex`; scrolls with `overflow-x/y: auto`)",
    Text: "text", Image: "image", Svg: "static vector icon", Button: "button", Input: "text field", Overlay: "modal dialog",
  };
  const byKind = new Map();
  for (const [tag, kind] of Object.entries(htmlTags)) byKind.set(kind, [...byKind.get(kind) ?? [], tag]);
  return table(["tags", "what it is"], [...byKind].map(([kind, list]) => [list.map(code).join(", "), meaning[kind]]));
}

const removed = () => table(["not a tag", "write"],
  Object.entries(removedPrimitives).map(([name, hint]) => [code(name), hint.replace(/<[^>]+>/g, tag => code(tag))]));

const groupTitles = {
  "flex-Layout": "Layout", draw: "Paint", "text style": "Text", "text overflow": "Text", animation: "Animation",
  transition: "Transition", graphicsLayer: "Effects", scroll: "Scrolling", input: "Interaction",
};

function css() {
  const groups = new Map();
  for (const [name, spec] of Object.entries(cssCatalog.properties)) {
    const support = cssSupport[name];
    if (!support) throw new Error(`css-support.json: no ${name}`);
    const title = groupTitles[support] ?? "Other";
    groups.set(title, [...groups.get(title) ?? [], `- ${code(name)}: ${code(spec.grammar)}`
      + (spec.cost === "expensive" ? " (expensive on TV)" : "")]);
  }
  return [...groups].map(([title, lines]) => `### ${title}\n\n${lines.join("\n")}`).join("\n\n");
}

function cssNo() {
  const rows = [];
  for (const [list, reasons] of [["postponed", cssCatalog.deferredEn], ["rejected", cssCatalog.rejectedEn]]) {
    const byReason = new Map();
    for (const [name, reason] of Object.entries(reasons)) byReason.set(reason, [...byReason.get(reason) ?? [], name]);
    for (const [reason, names] of byReason) rows.push([names.map(code).join(", "), list, reason]);
  }
  return table(["CSS", "state", "instead"], rows);
}

function cssFrame() {
  const units = [...new Set(Object.values(cssCatalog.properties).flatMap(spec => spec.units))].filter(Boolean);
  return [
    `- Selectors: ${code(dialect.selectors.grammar)}. States: ${[...dialect.selectors.states,
      dialect.selectors.presenceState].map(state => code(`:${state}`)).join(", ")}. No combinators but the one space of \`.class:state .class\`, no \`!important\`.`,
    `- \`@media\` features: ${Object.keys(dialect.media.features).map(code).join(", ")}; join with \`${dialect.media.join}\`.`,
    `- At-rules: \`@media\`, \`@keyframes\`, \`@starting-style\`.`,
    `- Units: ${units.map(code).join(", ")}. \`px\` is dp on Android; font sizes are sp.`,
    `- Tokens: \`var(--name)\` from the theme file or \`:root\`.`,
  ].join("\n");
}

function js() {
  const owners = new Map();
  for (const [key, spec] of Object.entries(JS_CATALOG)) {
    const dot = key.indexOf(".");
    const owner = dot < 0 ? "new" : key.slice(0, dot);
    const name = dot < 0 ? key : key.slice(dot + 1);
    const callback = spec.callbackParams && spec.callbackParams < 2 ? "" : "";
    owners.set(owner, [...owners.get(owner) ?? [], name + callback]);
  }
  const lines = [...owners].map(([owner, names]) =>
    `- ${owner === "global" ? "Global" : owner === "new" ? "`new`" : code(owner)}: ${names.map(code).join(" ")}`);
  const hints = Object.entries(JS_HINTS).map(([name, hint]) => [code(name), hint.startsWith("copy") || hint.startsWith("use")
    ? hint : code(hint)]);
  return `${lines.join("\n")}\n\n${table(["not supported", "write"], hints)}`;
}

/** What to do about a code. A new code of the catalog has no entry and fails the test. */
export const fixes = json("tools/docs-fixes.json");

function codes(prefix) {
  const match = new RegExp(`^(?:${prefix})\\d`);
  return table(["code", "message", "do this"], Object.entries(diagnostics).filter(([name]) => match.test(name))
    .map(([name, entry]) => {
      if (!fixes[name]) throw new Error(`tools/docs-fixes.json: no entry for ${name}`);
      return [code(name) + (entry.level === "warning" ? " (warning)" : ""), entry.message.en.replaceAll("<", "&lt;"), fixes[name]];
    }));
}

export const generators = {
  tags, removed, css, "css-frame": cssFrame, "css-no": cssNo, js,
  attributes: elementAttributes,
  ...Object.fromEntries(["VirtualList", "FocusGroup", "For", "Show", "Switch", "Match", "Loading", "Errored"]
    .map(name => [`props-${name}`, () => propsTable(name, componentProps(name))])),
  ...Object.fromEntries(["UiQueryOptions", "UiInfiniteQueryOptions", "UiQueryResult", "UiInfiniteQueryResult",
    "FileRouteConfig", "RouteDestinationInput", "RouteContextHandle"]
    .map(name => [`type-${name}`, () => propsTable(name, interfaceProps(name))])),
  ...Object.fromEntries(["KCSS", "KLOG", "K|KTGT|KFR", "KI18N|KROUTE", "KFOC"]
    .map(prefix => [`codes-${prefix.replaceAll("|", "-")}`, () => codes(prefix)])),
};

export const region = /<!-- gen:([\w-]+) -->\n([\s\S]*?)<!-- \/gen -->/g;

export function render(text, file) {
  return text.replace(region, (_, name) => {
    if (!generators[name]) throw new Error(`${file}: unknown generator ${name}`);
    return `<!-- gen:${name} -->\n${generators[name]()}\n<!-- /gen -->`;
  });
}

/** Every document whose tables and examples are checked. */
export function documents() {
  const guide = readdirSync(join(root, "docs/guide"), { recursive: true }).filter(name => name.endsWith(".md"))
    .map(name => join("docs/guide", name));
  return ["README.md", "llms.txt", ...guide.sort()];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes("--check");
  let stale = 0;
  for (const file of documents()) {
    let text;
    try { text = read(file); } catch { continue; }
    const next = render(text, file);
    if (next === text) continue;
    stale++;
    if (check) console.error(`${file}: tables differ from the catalogs; run node tools/docs.mjs`);
    else writeFileSync(join(root, file), next);
  }
  if (check && stale) process.exit(1);
}
