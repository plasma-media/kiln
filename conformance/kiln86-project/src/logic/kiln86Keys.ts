export interface Item {
  id: string;
  num: number;
  title: string;
}

export interface Group {
  gid: string;
  items: Item[];
}

export function importedFn(item: Item): string {
  return item.id;
}

export const importedArrow = (item: Item): string => item.id;

export function importedWithOpt(item: Item, prefix = "p:"): string {
  return prefix + item.id;
}

export const importedOptIndex = (item: Item, index?: number): string =>
  item.id + "#" + String(index ?? 0);
