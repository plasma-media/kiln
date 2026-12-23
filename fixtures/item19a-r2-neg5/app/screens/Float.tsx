import { Text } from "@plasma-media/kiln";

export function parseValue(s: string): number {
  return parseFloat(s);
}

export function Float() {
  const bad = isNaN(1);
  return <Text>{String(bad)}</Text>;
}