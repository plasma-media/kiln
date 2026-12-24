export type Task = { id: string; title: string; done: boolean; priority: number };
export type Profile = { name: string; city: string; age: number; tags: string[]; address: { street: string; zip: string } };
export type Sort = "title" | "priority";
export interface Product { id: string; title: string; price: number }
export type Mode = { kind: "view" } | { kind: "edit"; id: string; draft: string };
export interface Page<T> { items: T[]; next: number | null }

export const initial: Task[] = [
  { id: "1", title: "beta", done: false, priority: 2 },
  { id: "2", title: "alpha", done: true, priority: 3 },
  { id: "3", title: "gamma", done: false, priority: 1 },
];

export const products: Product[] = [
  { id: "p1", title: "tea", price: 3 },
  { id: "p2", title: "milk", price: 2 },
];

export async function loadPage(page: number): Promise<Page<Product>> {
  return { items: products.map(p => ({ ...p, id: p.id + "-" + String(page), title: p.title + String(page) })), next: page < 2 ? page + 1 : null };
}
