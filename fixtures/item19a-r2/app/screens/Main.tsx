import { Text, Button, createMemo } from "@plasma-media/kiln";
import { BASE, twice, pick, flag } from "./Helpers";

export function Main() {
  const memo = createMemo(() => twice(2) + BASE);
  const kept = [1, 2, 3].filter(flag);
  const doubled = [1, 2].map(pick);
  return <Button onClick={() => twice(3)}>
    <Text>{String(memo())}{String(BASE)}{String(kept.length)}{String(doubled.length)}</Text>
  </Button>;
}