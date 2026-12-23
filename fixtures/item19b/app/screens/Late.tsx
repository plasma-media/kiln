let later: string | undefined;
let count: number | undefined;

export function lateState(): string {
  const before = String(later) + "," + String(later === undefined) + "," + String(later === null) + "," + String(count ?? -1);
  later = undefined;
  return before + "," + String(later !== undefined) + "," + String(later);
}
