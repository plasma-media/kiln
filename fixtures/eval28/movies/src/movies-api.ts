import { fetch } from "@plasma-media/kiln";

export type Movie = { id: string; title: string; year: number };
export type Page = { items: Movie[]; next: number | null };

export async function loadPage(page: number): Promise<Page> {
  const response = await fetch("https://example.org/movies?page=" + String(page));
  if (!response.ok) throw "HTTP " + String(response.status);
  const decoded = await response.json<Page>();
  if (!decoded.ok) throw decoded.error;
  return decoded.value;
}
