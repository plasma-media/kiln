import { Button, Show, Text, createMemo, createSignal } from "@plasma-media/kiln";
import { useCounter, useDoubled } from "../state/counter";
import { note, tick } from "../state/log";

export function Inline() {
  note("body");
  const [count, setCount] = createSignal(1);
  const doubled = createMemo(() => count() * 2);
  return <Box>
    <Box><Text id="value">{`${tick("value")}${count()} ${doubled()}`}</Text></Box>
    <Box><Text id="other">{`${tick("other")}`}</Text></Box>
    <Button id="add" onClick={() => setCount(value => value + 1)} />
  </Box>;
}

export function ViaHook() {
  note("body");
  const chain = useDoubled(1);
  return <Box>
    <Box><Text id="value">{`${tick("value")}${chain.count()} ${chain.doubled()}`}</Text></Box>
    <Box><Text id="other">{`${tick("other")}`}</Text></Box>
    <Button id="add" onClick={() => chain.add()} />
  </Box>;
}
