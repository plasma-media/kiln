import { createMemo } from "@plasma-media/kiln";
import { BASE, twice, pick, flag } from "./Helpers";

export function Main() {
  const memo = createMemo(() => twice(2) + BASE);
  const kept = [1, 2, 3].filter(flag);
  const doubled = [1, 2].map(pick);
  return <button onClick={() => twice(3)}>
    <span>{String(memo())}{String(BASE)}{String(kept.length)}{String(doubled.length)}</span>
  </button>;
}