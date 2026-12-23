export const lines: string[] = [];

export function note(line: string): void {
  lines.push(line);
}

export function count(prefix: string): number {
  return lines.filter(line => line.startsWith(prefix)).length;
}

export function tick(tag: string): string {
  lines.push(tag);
  return "";
}
