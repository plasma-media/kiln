import { fetch } from "@kiln/logic";

export interface FixtureItem {
  id: string;
  title: string;
  year: number;
  rating: number;
  overview: string;
  poster: string;
  backdrop: string;
}

export interface FixtureRow {
  id: string;
  title: string;
  items: FixtureItem[];
}

export interface FixtureData {
  rows: FixtureRow[];
}

export interface RailItem {
  id: string;
  index: number;
  icon: string;
}

export const RAIL_ITEMS: RailItem[] = [
  { id: "home", index: 0, icon: "icon:rail-home" },
  { id: "catalog", index: 1, icon: "icon:rail-catalog" },
  { id: "search", index: 2, icon: "icon:rail-search" },
  { id: "favorites", index: 3, icon: "icon:rail-favorites" },
  { id: "history", index: 4, icon: "icon:rail-history" },
  { id: "settings", index: 5, icon: "icon:rail-settings" },
];

export const SKELETON_ROWS: number[] = [0, 1];
export const SKELETON_CARDS: number[] = [0, 1, 2, 3, 4];

export function resolveFixtureUrl(baseUrl: string, path: string): string {
  if (path.startsWith("http")) return path;
  const cleanBase = baseUrl.endsWith("/") ? baseUrl : baseUrl + "/";
  const cleanPath = path.startsWith("/") ? path.slice(1) : path;
  return cleanBase + cleanPath;
}

export function getFocusedItem(rows: readonly FixtureRow[], rowIdx: number, colIdx: number): FixtureItem | null {
  if (rowIdx < 0 || rowIdx >= rows.length) return null;
  const row = rows[rowIdx];
  if (colIdx < 0 || colIdx >= row.items.length) return null;
  return row.items[colIdx];
}

export async function loadFixture(baseUrl: string): Promise<FixtureData> {
  const response = await fetch(resolveFixtureUrl(baseUrl, "data.json"));
  if (!response.ok) {
    throw new Error("HTTP " + String(response.status));
  }
  const decoded = await response.json<FixtureData>();
  if (!decoded.ok) {
    throw new Error(decoded.error);
  }
  return decoded.value;
}
