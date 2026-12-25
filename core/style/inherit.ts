/**
 * The one table of inherited CSS properties Kiln knows, after the CSS specifications
 * (CSS Text, Fonts, Color, Display, UI). Both targets and the diagnostics read it; `inherit.test.ts`
 * keeps it equal to the `inherits` flags of the catalog.
 */
export const inheritedProperties = [
  "caret-color", "color", "font-family", "font-size", "font-style", "font-variant-numeric", "font-weight",
  "letter-spacing", "line-height", "overflow-wrap", "pointer-events", "text-align",
  "text-transform", "visibility", "white-space", "word-break",
] as const;

const inherited = new Set<string>(inheritedProperties);
export const isInherited = (property: string) => inherited.has(property);
