import { Text } from "@plasma-media/kiln";
import { doubleValue } from "./Helpers";

export function quadrupleScore(value: number): number {
  return doubleValue(doubleValue(value));
}

export function Main() {
  const quad = quadrupleScore(5);
  return <Text>{String(quad)}</Text>;
}