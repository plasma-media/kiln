// oxlint settings of Kiln screens: built-in rules only, the lists come from the catalogs of the
// compiler. In the application, `oxlint.config.ts`:
//   import kiln from "@plasma-media/kiln/oxlint";
//   export default { extends: [kiln] };
import {
  attributeHints, deprecatedImports, htmlAttributes, htmlTags, removedPrimitives, svgPaintTags, svgShapeTags, tagAttributes,
} from "@plasma-media/kiln-core/ir";
import { JS_CATALOG } from "@plasma-media/kiln-core/logic/catalog";

// The two lists below are not bans but the worlds which the catalogs are subtracted from: the elements
// of the HTML and SVG standards, and the globals of browsers and Node.
const elements = ("a abbr address area article aside audio b base bdi bdo blockquote body br button canvas " +
  "caption cite code col colgroup data datalist dd del details dfn dialog div dl dt em embed fieldset " +
  "figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe img input ins kbd " +
  "label legend li link main map mark menu meta meter nav noscript object ol optgroup option output p " +
  "picture pre progress q rp rt ruby s samp script search section select slot small source span strong " +
  "style sub summary sup table tbody td template textarea tfoot th thead time title tr track u ul var " +
  "video wbr svg path circle rect g line polygon polyline ellipse text defs use").split(" ");
const hostGlobals = ("window document navigator localStorage sessionStorage location history alert confirm " +
  "prompt open close XMLHttpRequest WebSocket EventSource Worker Notification globalThis self frames parent " +
  "top screen innerWidth innerHeight devicePixelRatio scroll scrollTo scrollBy matchMedia getComputedStyle " +
  "requestAnimationFrame cancelAnimationFrame queueMicrotask IntersectionObserver ResizeObserver " +
  "MutationObserver indexedDB caches Image Audio FormData Blob FileReader URL Event atob btoa crypto " +
  "performance process require eval Function Proxy Reflect Symbol WeakMap WeakSet RegExp Intl isNaN " +
  "isFinite").split(" ");

/** Names which the logic profile lowers: `global.fetch` gives `fetch`, `Date.now` gives `Date`. */
const builtins = new Set(Object.keys(JS_CATALOG).map(key => key.startsWith("global.") ? key.slice(7) : key.split(".")[0]));

const tags = Object.keys(htmlTags);
const allowedTags = tags.join(", ");
const withAttribute = name => tags.filter(tag => tagAttributes[tag]?.includes(name));
const perTag = [...new Set(Object.values(tagAttributes).flat())].map(propName => ({
  propName,
  disallowedFor: tags.filter(tag => !withAttribute(propName).includes(tag)),
  message: attributeHints[propName] ?? `${propName} is an attribute of <${withAttribute(propName).join(">, <")}> only (K126).`,
}));
const nowhere = Object.entries(attributeHints)
  .filter(([name]) => !withAttribute(name).length && !htmlAttributes.includes(name))
  .map(([propName, message]) => ({ propName, message: `${message} (K126)` }));

const foreign = ["solid-js", "@solidjs/*", "react", "react-dom", "react-native", "preact", "vue", "svelte",
  "@angular/*", "@tanstack/*"];

// The plugin `react` is here for the two `forbid` rules and `no-unknown-property`. Its other checks
// describe the run time of React: a Kiln component runs once, as in Solid.
const reactOnly = ("error-boundaries exhaustive-deps forward-ref-uses-ref globals immutability incompatible-library " +
  "jsx-key jsx-no-undef jsx-props-no-spread-multi no-children-prop no-danger-with-children no-did-mount-set-state " +
  "no-did-update-set-state no-direct-mutation-state no-find-dom-node no-is-mounted no-render-return-value " +
  "no-string-refs no-this-in-sfc no-unsafe no-will-update-set-state preserve-manual-memoization purity refs " +
  "set-state-in-effect set-state-in-render static-components use-memo void-dom-elements-no-children " +
  "void-use-memo").split(" ");

export default {
  plugins: ["react"],
  rules: {
    ...Object.fromEntries(reactOnly.map(name => [`react/${name}`, "off"])),
    "react/forbid-elements": ["error", {
      forbid: elements.filter(element => !(element in htmlTags) && !svgShapeTags.includes(element) && !svgPaintTags.includes(element)).map(element => ({
        element, message: `Kiln has no <${element}>; the tags are ${allowedTags} (K126).`,
      })),
    }],
    "react/forbid-dom-props": ["error", { forbid: [...perTag, ...nowhere] }],
    "react/no-unknown-property": ["error", { ignore: ["class", "fill-rule", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "fill-opacity", "stroke-opacity", "stop-color", "stop-opacity"] }],
    "no-restricted-imports": ["error", {
      paths: [
        ...Object.entries(removedPrimitives).map(([name, replacement]) => ({
          name: "@plasma-media/kiln", importNames: [name], message: `${name} is gone: write ${replacement} (KFR0006).`,
        })),
        ...[...deprecatedImports].map(name => ({ name, message: 'Import from "@plasma-media/kiln" (KFR0006).' })),
      ],
      patterns: [{ group: foreign.flatMap(name => name.endsWith("*") ? [name] : [name, `${name}/*`]),
        message: "Screens import Kiln and the modules of the project only." }],
    }],
    "no-restricted-globals": ["error", ...hostGlobals.filter(name => !builtins.has(name)).map(name => ({
      name, message: "The Kiln logic profile has no host globals (KLOG0023).",
    }))],
  },
};
