import { Box, Button, Input, Text, createSignal, delay } from "@plasma-media/kiln";
import { lateState } from "./Late";

function save(): number { return 1; }
function sink(): void {}
const g: () => void = () => { save(); };

function Row(props: { onPick: (v: number) => void; onPair: (k: string, v: number) => void; onNone?: () => void }) {
  return <Button onClick={props.onNone}>{String(1)}</Button>;
}

export function Main() {
  const [n, setN] = createSignal(0);
  const [items] = createSignal<number[]>([1]);
  const pick = (): number => { const v = items()[n()]; if (v === undefined) return -1; return v + 1; };
  return (
    <Box>
      <Text>{lateState()}</Text>
      <Button onClick={() => { const at = Date.now(); console.log("at", at, n() > 0, null); console.error(); setN(structuredClone([n()]).length); }}>{String(4)}</Button>
      <Text>{String(Date.now() > 0)}</Text>
      <Button onClick={() => { const first = items()[9]; setN(first ?? pick()); }}>{String(pick())}</Button>
      <Row onPick={g} onPair={() => save()} onNone={save} />
      <Row onPick={() => save()} onPair={(k: string) => { setN(k.length); }} onNone={sink} />
      <Row onPick={save} onPair={g} />
      <Input value="" onInput={() => save()} onSubmit={save} />
      <Input value="" onInput={g} onSubmit={(v: string) => { setN(v.length); }} />
      <Button onClick={g}>{String(n())}</Button>
      <Button onClick={save} onFocus={save}>{String(2)}</Button>
      <Button onClick={n() > 0 ? async () => { await delay(1); } : async (s: AbortSignal) => { await delay(1, s); }}>{String(3)}</Button>
    </Box>
  );
}

export default Main;
