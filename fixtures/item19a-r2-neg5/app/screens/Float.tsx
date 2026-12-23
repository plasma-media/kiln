
export function parseValue(s: string): number {
  return parseFloat(s);
}

export function Float() {
  const bad = isNaN(1);
  return <span>{String(bad)}</span>;
}