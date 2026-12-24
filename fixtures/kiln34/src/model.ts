export interface Movie { id: string; title: string; year: number; tags: string[]; similar?: Movie[]; format?: (sep?: string, n?: number) => string }
export type Brief = Pick<Movie, "id" | "title">;
export type Tree = { name: string; kids: Tree[] };
export type Loaded = { kind: "ok"; movies: Movie[] } | { kind: "fail"; reason: string; retry?: () => string };
export interface Page<T> { items: T[]; next: string | null }

export function pageOf<T>(items: T[], next?: string): Page<T> { return { items, next: next ?? null }; }
export const seed = ["a", "b", "c"];
export function movies(): Movie[] {
  const out: Movie[] = [];
  for (const id of seed) out.push({ id, title: id + "t", year: 2000 + out.length, tags: [] });
  return out;
}
export function build(level: number): Tree {
  const make = (n: number): Tree => ({ name: "L" + String(n), kids: n > 0 ? [make(n - 1)] : [] });
  return make(level);
}
export function depth(t: Tree): number { return t.kids.length === 0 ? 1 : 1 + depth(t.kids[0]); }
export function byYear(xs: Movie[]): Map<string, Movie[]> {
  const map = new Map<string, Movie[]>();
  for (const m of xs) {
    const key = m.year > 2000 ? "new" : "old";
    map.set(key, [...(map.get(key) ?? []), m]);
  }
  return map;
}
export async function load(ok: boolean): Promise<Loaded> {
  if (!ok) return { kind: "fail", reason: "no", retry: () => "again" };
  const xs = await Promise.all(seed.map(async id => ({ id, title: id, year: 1, tags: [id] })));
  return { kind: "ok", movies: xs };
}
