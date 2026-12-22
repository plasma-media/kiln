import { fetch } from "@plasma-media/kiln";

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

export const RAIL_TARGET_IDS: string[] = [
  "rail-0",
  "rail-1",
  "rail-2",
  "rail-3",
  "rail-4",
  "rail-5",
];

export const SKELETON_ROWS: number[] = [0, 1];
export const SKELETON_CARDS: number[] = [0, 1, 2, 3, 4];

export function resolveFixtureUrl(baseUrl: string, path: string): string {
  if (path.startsWith("http")) return path;
  const cleanBase = baseUrl.endsWith("/") ? baseUrl : baseUrl + "/";
  const cleanPath = path.startsWith("/") ? path.slice(1) : path;
  return cleanBase + cleanPath;
}

export function findItemById(rows: readonly FixtureRow[], itemId: string): FixtureItem | null {
  for (const row of rows) {
    for (const item of row.items) {
      if (item.id === itemId) return item;
    }
  }
  if (rows.length > 0 && rows[0].items.length > 0) return rows[0].items[0];
  return null;
}

export function rowTargetIds(row: FixtureRow): string[] {
  return row.items.map((item) => item.id);
}

export function rowZoneId(rows: readonly FixtureRow[], index: number): string | null {
  if (index < 0 || index >= rows.length) return null;
  return "row-" + rows[index].id;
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
