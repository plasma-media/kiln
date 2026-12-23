import { Text } from "@plasma-media/kiln";

export const UNIT = 100;

export function scaled(x: number): number {
  return x * UNIT;
}

function Row(props: { value: number }) {
  return <Text>{String(props.value)}</Text>;
}

export function local(x: number): number {
  return x + 1;
}
