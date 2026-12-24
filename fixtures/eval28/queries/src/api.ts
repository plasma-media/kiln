export type Movie = { id: string; title: string };
export type Page = { items: Movie[]; next: string | null };

export async function loadAll(): Promise<Movie[]> {
  return [{ id: "1", title: "one" }];
}

export async function loadPage(cursor: string | null): Promise<Page> {
  return { items: await loadAll(), next: cursor };
}

export async function forwarded(): Promise<Movie[]> {
  return loadAll();
}

export function plain(): Promise<Movie[]> {
  return loadAll();
}
