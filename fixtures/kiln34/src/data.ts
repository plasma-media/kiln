import type { Card, Row } from "./types";

export function toRows(names: string[]): Row[] {
  return names.map(name => ({ id: name, title: name, cards: [1, 2, 3].map(n => ({ id: name + String(n), title: name + String(n) })) }));
}

export async function loadCards(): Promise<Card[]> {
  return ["q1", "q2"].filter(id => id !== "").map(id => ({ id, title: id }));
}
