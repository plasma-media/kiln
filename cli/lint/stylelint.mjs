// Stylelint settings of Kiln CSS modules: built-in rules only, the lists come from the CSS catalog,
// the dialect and the targets of the compiler. In the application, `stylelint.config.mjs`:
//   export default { extends: ["@plasma-media/kiln/stylelint"] };
// or, for an application which builds fewer targets:
//   import { kilnStylelint } from "@plasma-media/kiln/stylelint";
//   export default kilnStylelint({ targets: ["compose"] });
import { catalog, catalogFile, dialect } from "@plasma-media/kiln-core/style";
import { compose } from "@plasma-media/kiln-target-compose";
import { dom } from "@plasma-media/kiln-target-web";

const allTargets = { compose, dom };
/** Words of `rejected` and `deferred` of the catalog, for the hint of a message. */
const reasons = { ...catalogFile.rejectedEn, ...catalogFile.deferredEn };
const hintOf = name => typeof reasons[name] === "string" ? ` ${reasons[name]}` : "";
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A grammar which is a list of words only; other grammars are checked by the build. */
const keywords = grammar => /^[a-z0-9 |-]+$/.test(grammar) ? grammar.split("|").map(word => word.trim()) : undefined;

export function kilnStylelint({ targets = Object.keys(allTargets) } = {}) {
  const chosen = targets.map(id => {
    if (!allTargets[id]) throw new Error(`Unknown Kiln target ${id}; the targets are ${Object.keys(allTargets).join(", ")}.`);
    return allTargets[id];
  });
  const everywhere = name => chosen.every(target => target.cssSupport(name) === "implemented");
  // A vendor property is supported with the rule of the catalog which it belongs to.
  const supported = [...Object.keys(catalog).filter(everywhere),
    ...Object.entries(catalogFile.vendorRules).flatMap(([name, rule]) => everywhere(name) ? rule.properties : [])];
  const values = Object.fromEntries(Object.entries(catalog).flatMap(([property, spec]) => {
    const words = keywords(spec.grammar);
    if (!words) return [];
    const extra = property === "display" ? ["-webkit-box"] : [];
    const list = [...words, ...dialect.cascade.globalValues, ...extra].map(escape);
    return [[property, [new RegExp(`^(?:${list.join("|")})$`, "i"), /var\(/]]];
  }));
  const units = [...new Set(Object.values(catalog).flatMap(spec => spec.units))];
  const rule = (value, message) => [value, { message }];
  const flat = "Kiln selectors are .class[:state] and .class:state .class (KCSS0004).";
  return {
    rules: {
      "property-allowed-list": rule([...supported.map(name => new RegExp(`^${escape(name)}$`, "i")), /^--/, /^src$/i, /^font-display$/i],
        property => `${property} is not in the Kiln CSS catalog of these targets (KCSS0001).${hintOf(property)}`),
      "declaration-property-value-allowed-list": rule(values,
        (property, value) => `${value} is not a value of ${property} (${catalog[property]?.grammar}) (KCSS0002).`),
      "unit-allowed-list": rule(units, unit => `Kiln has no unit ${unit}; units are ${units.join(", ")} (KCSS0003).`),
      "declaration-no-important": rule(true, "!important is not supported (KCSS0005)."),
      // One space, of `.a:state .b`; what the built-in limits can not say is in the list of patterns.
      "selector-max-combinators": rule(1, flat),
      "selector-combinator-allowed-list": rule([" "], flat),
      "selector-max-compound-selectors": rule(2, flat),
      "selector-max-class": rule(2, flat),
      "selector-disallowed-list": rule([
        // Two classes of one element.
        /\.[\w-]+(?::[\w-]+)?\.[A-Za-z_-]/,
        // An ancestor without a state, or in `:leaving`; a state or a pseudo-element of the element below.
        /(?:^|,)\s*\.[\w-]+\s+\./,
        /:leaving\s+\./,
        /:[\w-]+\s+\.[\w-]+:/,
      ], flat),
      "selector-max-pseudo-class": rule(1, flat),
      "selector-max-type": rule(0, flat),
      "selector-max-id": rule(0, flat),
      "selector-max-universal": rule(0, flat),
      // `[data-theme="x"]` is a theme block; where it is combined with something, only the build says so.
      "selector-max-attribute": [0, { ignoreAttributes: ["data-theme"], message: flat }],
      "selector-pseudo-class-allowed-list": rule([...dialect.selectors.states, dialect.selectors.presenceState, "root"],
        flat),
      "selector-pseudo-element-allowed-list": rule(["placeholder"], flat),
      "at-rule-allowed-list": rule(["media", "keyframes", "starting-style", "font-face"],
        name => `@${name} is not supported (KCSS0007).`),
      "media-feature-name-allowed-list": rule(Object.keys(dialect.media.features),
        name => `@media supports ${Object.keys(dialect.media.features).join(", ")}, not ${name} (KCSS0007).`),
    },
  };
}

export default kilnStylelint();
