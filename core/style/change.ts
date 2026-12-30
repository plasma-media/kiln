import type { CssValue } from "./model.ts";

/**
 * What a change of one CSS property asks a renderer to do again. `paint` draws again, `layer` moves or
 * fades what is already drawn, `place` moves or reorders boxes without measuring one, `size` measures,
 * `text` shapes the text anew, `tree` changes which nodes exist or take input, `motion` changes how
 * values or the scroll move and nothing on the screen at once. A property which only sometimes keeps the
 * sizes is `size`: `position` takes a box out of the flow, `left` with `right` give a width.
 */
export type ChangeKind = "paint" | "layer" | "place" | "size" | "text" | "tree" | "motion";

const of = (kind: ChangeKind, names: string) => names.split(" ").map(name => [name, kind] as const);

/** Every property of the catalog, and the longhands the normaliser adds: `change.test.ts` keeps it whole. */
export const changeKinds: Readonly<Record<string, ChangeKind>> = Object.fromEntries([
  ...of("paint", "background background-color background-image background-position background-repeat background-size " +
    "border-color border-top-color border-right-color border-bottom-color border-left-color " +
    "border-radius border-top-left-radius border-top-right-radius border-bottom-right-radius border-bottom-left-radius " +
    "box-shadow caret-color clip-path color filter mask-image object-fit outline stop-color stop-opacity " +
    "text-decoration text-overflow"),
  ...of("layer", "opacity transform transform-origin"),
  ...of("place", "justify-content z-index"),
  ...of("size", "align-content align-items align-self aspect-ratio bottom left position right top border border-top border-bottom border-left border-style " +
    "border-top-style border-right-style border-bottom-style border-left-style border-width border-top-width " +
    "border-right-width border-bottom-width border-left-width box-sizing column-gap flex flex-basis flex-direction " +
    "flex-grow flex-shrink flex-wrap gap height inset margin margin-block margin-bottom margin-left margin-right " +
    "margin-top max-height max-width min-height min-width overflow overflow-x overflow-y padding padding-bottom " +
    "padding-left padding-right padding-top row-gap width"),
  ...of("text", "font font-family font-size font-style font-variant-numeric font-weight letter-spacing line-height " +
    "overflow-wrap text-align text-transform white-space word-break -kiln-max-lines"),
  ...of("tree", "display pointer-events visibility"),
  ...of("motion", "animation animation-delay animation-direction animation-duration animation-fill-mode " +
    "animation-iteration-count animation-name animation-play-state animation-timing-function transition " +
    "transition-delay transition-duration transition-property transition-timing-function " +
    "scroll-behavior scroll-padding scroll-padding-top scroll-padding-right scroll-padding-bottom " +
    "scroll-padding-left scroll-snap-align scroll-snap-type"),
]);

/** A world is one assignment of the conditions of an element: the ids of those which hold. */
export interface ChangeWorld { bits: ReadonlySet<string> }

/**
 * What switching one condition of an element changes: the kinds of the properties whose values differ
 * between two worlds which differ in this condition alone. Empty: nothing changes. `worlds` are all the
 * worlds which can happen. Each of `declarations` is the cascade of one box of the element (its own, a
 * pseudo-element), with the rules which ask about an ancestor's state among the conditions; an inherited
 * property counts by its own kind, and a `var()` by the text of the value, since a theme changes what
 * the name stands for and not which name is written.
 */
export function conditionChanges<W extends ChangeWorld>(
  worlds: readonly W[],
  id: string,
  ...declarations: ((world: W) => Readonly<Record<string, CssValue>>)[]
): { kinds: Set<ChangeKind>; properties: Set<string> } {
  const key = (bits: ReadonlySet<string>) => [...bits].filter(bit => bit !== id).sort().join("\n");
  const without = new Map(worlds.filter(world => !world.bits.has(id)).map(world => [key(world.bits), world]));
  const properties = new Set<string>();
  for (const world of worlds) {
    if (!world.bits.has(id)) continue;
    const other = without.get(key(world.bits));
    // Only this condition can give the world: compare with the closest one which lacks it.
    const base = other ?? [...without.values()].sort((a, b) => distance(a, world) - distance(b, world))[0];
    if (!base) continue;
    for (const read of declarations) {
      const on = read(world), off = read(base);
      for (const name of new Set([...Object.keys(on), ...Object.keys(off)])) {
        if (on[name]?.css !== off[name]?.css) properties.add(name);
      }
    }
  }
  return { properties, kinds: new Set([...properties].map(name => changeKinds[name] ?? "tree")) };
}

function distance(a: ChangeWorld, b: ChangeWorld): number {
  return [...a.bits].filter(bit => !b.bits.has(bit)).length + [...b.bits].filter(bit => !a.bits.has(bit)).length;
}
