export const events: string[] = [];

export function mark(name: string): string {
  events.push(name);
  return "";
}
