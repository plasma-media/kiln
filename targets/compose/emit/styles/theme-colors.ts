/**
 * The themed tokens of the project being emitted, as the Kotlin which reads them. A token whose value
 * no theme in use changes is a constant here, as if it had never been themed.
 */
import type { CssThemes } from "@plasma-media/kiln-core/style";
import { declaredValues, outputThemes } from "@plasma-media/kiln-core/style";
import { usedThemeNames } from "@plasma-media/kiln-core/parse";
import type { TargetInput } from "@plasma-media/kiln-core/target";

export const THEME_SET = "KilnAppThemes";

interface Entry { index: number; alpha: number }
let table: ReadonlyMap<string, Entry | { constant: string }> = new Map();

/** Indices of the tokens which differ under some theme in use, in the order of `KilnAppThemes`. */
export function themedTokens(themes: CssThemes | undefined): { name: string; color: string }[] {
  if (!themes) return [];
  const values = Object.values(themes.themes);
  const root = new Map(themes.tokens.map(token => [token.name, token.color]));
  const differs = new Set<string>();
  for (let grew = true; grew;) {
    grew = false;
    for (const theme of values) for (const [name, value] of Object.entries(theme)) {
      if (differs.has(name)) continue;
      if ("ref" in value ? differs.has(value.ref) || root.get(value.ref) !== root.get(name) : value.color !== root.get(name)) {
        differs.add(name);
        grew = true;
      }
    }
  }
  return themes.tokens.filter(token => differs.has(token.name));
}

/** `alphaOf` reads one authored colour. */
export function setThemeColors(themes: CssThemes | undefined, alphaOf: (color: string) => number): void {
  const themed = themedTokens(themes);
  const index = new Map(themed.map((token, at) => [token.name, at]));
  table = new Map((themes?.tokens ?? []).map((token): [string, Entry | { constant: string }] => {
    const at = index.get(token.name);
    if (at === undefined) return [token.name, { constant: token.color }];
    const alphas = [token.color, ...Object.values(themes!.themes)
      .flatMap(theme => Object.hasOwn(theme, token.name) && "color" in theme[token.name]
        ? [(theme[token.name] as { color: string }).color] : [])].map(alphaOf);
    // Opaque only when opaque in every theme; painted when painted in any. A reference takes the
    // value of another token, so it says nothing certain about either.
    const referred = Object.values(themes!.themes).some(theme => theme[token.name] && "ref" in theme[token.name]);
    const alpha = !referred && alphas.every(value => value === 1) ? 1 : !referred && alphas.every(value => value === 0) ? 0 : 0.5;
    return [token.name, { index: at, alpha }];
  }));
}

/** The table itself: a new one for every `setThemeColors`, so what was computed under it can be kept by it. */
export const themeTable = (): object => table;

export const themeColor = (name: string) => table.get(name);

const read = new RegExp(`kilnColor\\(${THEME_SET}, (\\d+)\\)`, "g");
const whole = new RegExp(`^kilnColor\\(${THEME_SET}, (\\d+)\\)$`);

/** Whether the Kotlin reads a themed colour: it cannot be a constant of the file. */
export const readsTheme = (kt: string) => /\bkiln(?:Color|ColorRef|Theme)\(/.test(kt);
/** The producer of an expression which is one themed colour; null for every other. */
export function themeRef(kt: string | null | undefined): string | null {
  const match = kt ? whole.exec(kt) : null;
  return match ? `kilnColorRef(${THEME_SET}, ${match[1]})` : null;
}

/** Sets up the module-level themed colour table for `input`, runs `fn`, and clears the table in `finally`. */
export function withComposeThemes<T>(
  input: TargetInput,
  alphaOf: (color: string) => number,
  fn: (ctx: { themes: CssThemes | undefined; themed: { name: string; color: string }[]; themePackage: string | undefined }) => T,
): T {
  const themes = input.css && outputThemes(input.css.themes, usedThemeNames(input.views), declaredValues(input.css));
  const themed = themedTokens(themes);
  const themePackage = themed.length
    ? input.contractsPackage ? `${input.contractsPackage}.themes` : "kiln.generated.themes" : undefined;
  setThemeColors(themes, alphaOf);
  try {
    return fn({ themes, themed, themePackage });
  } finally {
    setThemeColors(undefined, () => 1);
  }
}
/** The same expression for a draw phase, which has the theme of the element as `__kilnT`. */
export const inDraw = (kt: string) => kt.replace(read, "__kilnT.color($1)");
