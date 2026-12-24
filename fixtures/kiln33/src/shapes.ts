/** KILN-33: types and code in one file which others name only with `import type`. */
import type { Tag } from "./tags";

export type Movie = { id: string; tag: Tag | null };
export interface Shelf { movies: Movie[] }
export const notCompiled = () => window.location.href;
