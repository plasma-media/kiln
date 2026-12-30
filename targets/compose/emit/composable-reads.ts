/**
 * KILN-50: no composable read inside a condition of an expression. A call which Compose composes —
 * a `@ReadOnlyComposable` one too, `LocalX.current` included — inside an `if` nested in another `if`
 * unbalances the groups: the content of the node which takes the value is disposed and composed
 * anew when the branch changes, and a focused field loses the focus. The read moves to a `val`
 * in front of the statement which uses it, and the condition chooses among plain values.
 */
import { THEME_SET } from "./styles/theme-colors.ts";

/**
 * KILN-49: code which Compose does not compose, for a choice the author writes: nothing in it is
 * memoized, and the lambda itself is not either.
 */
export const plainKt = (code: string) => `kilnPlain(@androidx.compose.runtime.DontMemoize { ${code} })`;

interface Read {
  pattern: RegExp;
  /** The variable which holds what was read. */
  prefix: string;
  declaration: string;
  use: (name: string, match: string[]) => string;
}

const theme: Omit<Read, "pattern" | "use"> = { prefix: "__kiln_theme_", declaration: `kilnTheme(${THEME_SET})` };
const themed: Read[] = [
  { ...theme, pattern: new RegExp(`\\bkilnColor\\(${THEME_SET}, (\\d+)\\)`, "g"), use: (name, [, index]) => `${name}.color(${index})` },
  { ...theme, pattern: new RegExp(`\\bkilnColorRef\\(${THEME_SET}, (\\d+)\\)`, "g"), use: (name, [, index]) => `${name}.ref(${index})` },
  { ...theme, pattern: new RegExp(`\\bkilnTheme\\(${THEME_SET}\\)`, "g"), use: name => name },
];
const locals: Read[] = [["LocalKilnTextStyle", "__kiln_style_"], ["LocalLayoutDirection", "__kiln_dir_"]].map(
  ([local, prefix]) => ({ prefix, declaration: `${local}.current`, pattern: new RegExp(`\\b${local}\\.current\\b`, "g"), use: name => name }));

/** Whether a part of the statement is evaluated only sometimes. An `if` which is the statement itself does not count. */
const conditional = (code: string) => /\bif \(|&&|\|\||\?:/.test(code.replace(/^if \(/, ""));

/**
 * A rewriter of the statements of one file, in the order they are written. A `val` serves the
 * following statements of its own block only: a deeper block may be a lambda which is composed
 * under another `data-theme`.
 */
export function composableReads(next: (prefix: string) => string) {
  const blocks = new Map<number, Map<string, string>>();
  const rewrite = (depth: number, code: string): { declarations: string[]; code: string } => {
    for (const at of blocks.keys()) if (at > depth) blocks.delete(at);
    const declarations: string[] = [];
    // A theme is always read in a `val`; a composition local only where a condition would hold it.
    for (const read of conditional(code) ? [...themed, ...locals] : themed) {
      code = code.replace(read.pattern, (...match: string[]) => {
        const block = blocks.get(depth) ?? new Map<string, string>();
        blocks.set(depth, block);
        let name = block.get(read.declaration);
        if (!name) {
          name = next(read.prefix);
          block.set(read.declaration, name);
          declarations.push(`val ${name} = ${read.declaration}`);
        }
        return read.use(name, match);
      });
    }
    return { declarations, code };
  };
  /** Remembers which `val`s serve which block; the function returned brings that back. */
  const mark = (): (() => void) => {
    const saved = [...blocks].map(([depth, block]) => [depth, new Map(block)] as const);
    return () => {
      blocks.clear();
      for (const [depth, block] of saved) blocks.set(depth, block);
    };
  };
  return Object.assign(rewrite, { mark });
}
