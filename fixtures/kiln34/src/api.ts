export function point(n: number): { x: number; y: number } { return { x: n, y: n + 1 }; }
export function plain(n: number) { return { a: n, tags: ["t"] }; }
export async function fetchUser(id: string): Promise<{ id: string; address: { city: string } }> { return { id, address: { city: "c" + id } }; }
export const config = { size: 3, theme: { name: "dark" } };
export type Item = { id: string; done: boolean };
export type Filter = "all" | "done";
export function visible(items: Item[], f: Filter): Item[] { return f === "all" ? items : items.filter(i => i.done); }
export function group(items: Item[]): Record<string, Item[]> {
  const out: Record<string, Item[]> = {};
  for (const i of items) { const k = i.done ? "d" : "o"; out[k] = [...(out[k] ?? []), i]; }
  return out;
}
export function join2(p: { x: number; y: number }): string { return String(p.x) + ":" + String(p.y); }
