export type Loaded = { id: string; title: string };
export type Wrapped = { item: Loaded; all: Loaded[] };

export const plain = async (id: string): Promise<Loaded> => ({ id, title: "plain " + id });
export async function declared(id: string): Promise<Loaded> { return { id, title: "declared " + id }; }
export async function maybe(id: string): Promise<Loaded | null> {
  if (id === "") return null;
  return { id, title: "maybe " + id };
}
export async function nested(id: string): Promise<Wrapped> {
  return { item: { id, title: "nested" }, all: [{ id, title: "one" }] };
}
export const chosen = async (first: boolean): Promise<Loaded | null> => first ? { id: "a", title: "chosen" } : null;

export async function twice(id: string, extra?: string): Promise<string> {
  return id + " " + (extra ?? "none");
}
