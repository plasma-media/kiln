export function opt(x: number, y?: number, z = 2): number {
  return x + (y ?? 0) + z;
}

export function dep(x: number, y?: number, z = x * 2 + (y ?? 1)): number {
  return x + (y ?? 0) + z;
}

export function runCb(cb?: () => string | undefined): string {
  return cb?.() ?? "none";
}

export function sumRest(base = 10, ...nums: number[]): number {
  let acc = base;
  for (const n of nums) acc += n;
  return acc;
}

export const arrowAdd = (a: number, b = 1): number => a + b;

export async function asyncTag(x: number, y?: string, z = "def"): Promise<string> {
  return String(x) + ":" + (y ?? "-") + ":" + z;
}
