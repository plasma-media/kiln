import { presenceState, statePriority, type CssIr, type CssValue, type StyleRule } from "./model.ts";
import { dialect } from "./spec.ts";
import { display } from "./normalize.ts";
import { split, tokenize } from "./syntax.ts";

export function emitCss(ir: CssIr): string {
  const output: string[] = [];
  const layer = (state: string, phase: StyleRule["phase"]) => `kiln-${phase}-${state}`;
  const states = [...statePriority].reverse().concat(presenceState);
  output.push(`@layer ${(["normal", "starting"] as const).flatMap(phase => states.map(state => layer(state, phase))).join(", ")};`);
  for (const module of ir.modules) {
    const animationNames = new Map(module.keyframes.map(entry => [entry.name, entry.scoped]));
    function declarations(values: Record<string, CssValue>): string {
      return Object.entries(values).map(([name, { css }]) => {
        const value = name === "animation-name" && !dialect.cascade.globalValues.includes(css)
          ? split(tokenize(css), ",").map(tokens => animationNames.get(tokens[0].text) ?? display(tokens, true)).join(", ")
          : css;
        return `  ${name}: ${value};`;
      }).join("\n");
    }
    for (const entry of module.keyframes) {
      output.push(`@keyframes ${entry.scoped} {\n${entry.frames.map(frame =>
        `  ${frame.offset}% {\n${declarations(frame.declarations)}\n  }`).join("\n")}\n}`);
    }
    for (const rule of module.rules) {
      let body = declarations(rule.declarations);
      if (rule.maxLines !== undefined) {
        body += `\n  display: -webkit-box;\n  -webkit-box-orient: vertical;\n  -webkit-line-clamp: ${rule.maxLines};`;
        if (!rule.declarations.overflow) body += "\n  overflow: hidden;";
      }
      for (const selector of rule.selectors) {
        const suffix = selector.state === "base" ? "" : selector.state === presenceState
          ? "[data-kiln-leaving]" : `:${selector.state}:where(:not([data-kiln-leaving]))`;
        let css = `.${selector.scoped}${suffix} {\n${body}\n}`;
        if (rule.phase === "starting") css = `@starting-style {\n${css}\n}`;
        if (rule.media.length) {
          css = `@media ${rule.media.map(({ feature, value }) => `(${feature}: ${value === "0" ? "0px" : value})`).join(" and ")} {\n${css}\n}`;
        }
        output.push(`@layer ${layer(selector.state, rule.phase)} {\n${css}\n}`);
      }
    }
  }
  return output.join("\n\n") + "\n";
}
