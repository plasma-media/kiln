import { Text } from "@plasma-media/kiln";

export const BASE_SCORE = 10;

export function computeScore(value: number): number {
  return value + BASE_SCORE;
}

export function doubleValue(value: number): number {
  return value * 2;
}

export function HelpersPanel(props: { value: number }) {
  const score = computeScore(props.value);
  return <Text>{String(score)}</Text>;
}