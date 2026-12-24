/** KILN-33: names used above the line which gives them a value. */
export function forwardTotal(seed: number): number {
  const first = () => second() + seed;
  const second = () => 2;
  const even = (n: number): boolean => n === 0 ? true : odd(n - 1);
  const odd = (n: number): boolean => n === 0 ? false : even(n - 1);
  const self = (n: number): number => n > 0 ? self(n - 1) : n;
  function later(): number { return hoisted() + limit; }
  const limit = 3;
  const total = first() + (even(2) ? 1 : 0) + self(2) + later() + late();
  function late(): number { return 1; }
  function hoisted(): number { return 1; }
  return total;
}

export function labelOf(value: string | null): string {
  const read = () => name === null ? "none" : name;
  const name: string | null = value;
  return read();
}
