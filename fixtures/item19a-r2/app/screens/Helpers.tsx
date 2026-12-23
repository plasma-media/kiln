export const BASE = 7;

const LIMIT = 7;

export function twice(n: number): number {
  return n * BASE;
}

export function scaled(n: number): number {
  return n * LIMIT;
}

export const pick = (n: number): number => n * 2;

export function flag(): boolean {
  return true;
}