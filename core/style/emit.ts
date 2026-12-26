import { presenceState, statePriority, usedFontFaces, type CssIr, type CssValue, type StyleRule } from "./model.ts";
import { dialect, properties } from "./spec.ts";
import { display } from "./normalize.ts";
import { split, tokenize } from "./syntax.ts";

const base64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function vlq(value: number): string {
  let bits = Math.abs(value) * 2 + Number(value < 0);
  let result = "";
  do {
    const digit = bits % 32;
    bits = Math.floor(bits / 32);
    result += base64[digit + (bits ? 32 : 0)];
  } while (bits);
  return result;
}

export function emitCssWithMap(ir: CssIr, sourcesContent: Record<string, string> = {}) {
  const output: string[] = [];
  const mapping: string[] = [];
  let lastSource = 0;
  let lastLine = 0;
  let lastColumn = 0;
  function line(text: string, source?: number, value?: CssValue) {
    output.push(text);
    if (source === undefined || !value) {
      mapping.push("");
      return;
    }
    const { line, column } = value.position;
    mapping.push([text.search(/\S/), source - lastSource, line - 1 - lastLine, column - 1 - lastColumn].map(vlq).join(""));
    lastSource = source;
    lastLine = line - 1;
    lastColumn = column - 1;
  }

  const layer = (state: string, phase: StyleRule["phase"]) => `kiln-${phase}-${state}`;
  // `:focus-within` came later than the other states: its layer is declared only where it is used.
  const within = ir.modules.some(module => module.rules.some(rule =>
    rule.selectors.some(selector => selector.state === "focus-within")));
  const states = [...statePriority].reverse().filter(state => within || state !== "focus-within").concat(presenceState);
  line(`@layer ${(["normal", "starting"] as const).flatMap(phase => states.map(state => layer(state, phase))).join(", ")};`);
  /** `:root` has the themed tokens only: every other one is already written into the rules. */
  function themeBlock(selector: string, entries: [string, string][]) {
    if (!entries.length) return;
    line(`${selector} {`);
    for (const [name, value] of entries) line(`  ${name}: ${value};`);
    line("}");
  }
  themeBlock(":root", (ir.themes?.tokens ?? []).map(token => [token.name, token.color]));
  for (const [name, values] of Object.entries(ir.themes?.themes ?? {})) {
    themeBlock(`[data-theme=${JSON.stringify(name)}]`,
      Object.entries(values).map(([token, value]) => [token, "ref" in value ? `var(${value.ref})` : value.color]));
  }
  for (const face of usedFontFaces(ir)) {
    line("@font-face {");
    line(`  font-family: ${JSON.stringify(face.family)};`);
    line(`  src: url("./fonts/${face.assetName}") format("${face.format}");`);
    line(`  font-weight: ${face.weight};`);
    line(`  font-style: ${face.style};`);
    if (face.display) line(`  font-display: ${face.display};`);
    line("}");
  }

  ir.modules.forEach((module, source) => {
    const animationNames = new Map(module.keyframes.map(entry => [entry.name, entry.scoped]));
    function declarations(values: Record<string, CssValue>, indent: string) {
      for (const [name, value] of Object.entries(values)) {
        const initial = properties[name].initial as string;
        const normalized = value.css === "initial" || (value.css === "unset" && !properties[name].inherits)
          ? initial : value.css;
        const css = name === "animation-name" && !dialect.cascade.globalValues.includes(normalized)
          ? split(tokenize(normalized), ",").map(tokens => animationNames.get(tokens[0].text) ?? display(tokens, true)).join(", ")
          : normalized;
        line(`${indent}${name}: ${css};`, source, value);
        if (name === "mask-image") {
          line(`${indent}-webkit-mask-image: ${css};`, source, value);
        }
      }
    }
    for (const entry of module.keyframes) {
      line(`@keyframes ${entry.scoped} {`);
      for (const frame of entry.frames) {
        line(`  ${frame.offset}% {`);
        declarations(frame.declarations, "    ");
        line("  }");
      }
      line("}");
    }
    for (const rule of module.rules) {
      for (const selector of rule.selectors) {
        const managed = (state: string) => state === "focus-visible"
          ? `:is([data-kiln-${state}], :${state}:where(:not([data-kiln-focus-target])))` : `:${state}`;
        const present = (state: string) => `${managed(state)}:where(:not([data-kiln-leaving]))`;
        const suffix = selector.state === "base" ? "" : selector.state === presenceState
          ? "[data-kiln-leaving]" : present(selector.state);
        const ancestor = selector.ancestor ? `.${selector.ancestor.scoped}${present(selector.ancestor.state)} ` : "";
        const media = rule.media.map(({ feature, value }) => `(${feature}: ${value === "0" ? "0px" : value})`);
        // A touch leaves `:hover` on what it pressed: an ancestor is hovered by a pointer only.
        if (selector.ancestor?.state === "hover") media.push("(hover: hover)");
        const wrappers = [`@layer ${layer(selector.state, rule.phase)}`];
        if (media.length) wrappers.push(`@media ${media.join(" and ")}`);
        if (rule.phase === "starting") wrappers.push("@starting-style");
        const pseudo = selector.pseudoElement ? `::${selector.pseudoElement}` : "";
        wrappers.push(`${ancestor}.${selector.scoped}${suffix}${pseudo}`);
        wrappers.forEach((wrapper, depth) => line(`${"  ".repeat(depth)}${wrapper} {`));
        const indent = "  ".repeat(wrappers.length);
        declarations(rule.declarations, indent);
        if (selector.pseudoElement === "placeholder" && !rule.declarations.opacity) {
          line(`${indent}opacity: 1;`);
        }
        if (selector.state === presenceState) line(`${indent}pointer-events: none;`);
        if (rule.maxLines !== undefined) {
          line(`${indent}display: -webkit-box;`);
          line(`${indent}-webkit-box-orient: vertical;`);
          line(`${indent}-webkit-line-clamp: ${rule.maxLines};`);
          if (!rule.declarations.overflow) line(`${indent}overflow: hidden;`);
        }
        wrappers.forEach((_, depth) => line(`${"  ".repeat(wrappers.length - depth - 1)}}`));
      }
    }
  });
  return {
    css: output.join("\n") + "\n",
    map: {
      version: 3,
      file: "styles.css",
      sourceRoot: "kiln:///",
      sources: ir.modules.map(module => module.file),
      sourcesContent: ir.modules.map(module => sourcesContent[module.file] ?? null),
      names: [],
      mappings: mapping.join(";"),
    },
  };
}

export const emitCss = (ir: CssIr): string => emitCssWithMap(ir).css;
