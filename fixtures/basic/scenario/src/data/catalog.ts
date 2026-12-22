import { fetch } from "@plasma-media/kiln";

export interface CatalogItem {
  id: string;
  title: string;
  kind: string;
}

export interface CatalogPage {
  page: number;
  nextPage: number | null;
  items: CatalogItem[];
}

export async function fetchCatalogPage(baseUrl: string, page: number): Promise<CatalogPage> {
  const response = await fetch(baseUrl + "/catalog?page=" + String(page));
  if (!response.ok) {
    throw new Error("HTTP " + String(response.status));
  }
  const decoded = await response.json<CatalogPage>();
  if (!decoded.ok) {
    throw new Error(decoded.error);
  }
  return decoded.value;
}

export function flattenCatalogPages(pages: readonly CatalogPage[]): CatalogItem[] {
  const out: CatalogItem[] = [];
  for (const page of pages) {
    for (const item of page.items) {
      out.push(item);
    }
  }
  return out;
}
