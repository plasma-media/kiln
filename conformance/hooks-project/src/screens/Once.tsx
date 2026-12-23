import { Button, For, Text, createSignal, useTvMode } from "@plasma-media/kiln";
import { useCounter, useStable } from "../state/counter";
import { note, tick } from "../state/log";
import { bumpSetups, setups } from "../state/session";

/** The body of a component runs once, as in Solid: what it read stays, what it did is not repeated. */
function Body(props: { id: string }) {
  note("body log " + props.id);
  const first = props.id;
  bumpSetups();
  let taps = 0;
  const seen: string[] = [];
  let picked: string | null = null;
  const [other, setOther] = createSignal(0);
  const counter = useCounter(10);
  const read = counter.count();
  const derived = () => `${props.id} ${counter.count()}`;
  const stable = useStable(props.id);
  const tv = useTvMode()();
  if (props.id !== "") seen.push("if " + props.id);
  return <Box>
    <Text id="frozen">{`${tick("body text")}${first} ${read} ${stable.name} ${stable.upper()} ${String(tv)}`}</Text>
    <Text id="live">{`${derived()} ${other()}`}</Text>
    <Text id="kept">{seen.join(", ")}</Text>
    <Text id="taps">{`${other() > 0 ? taps : 0}`}</Text>
    <Button id="tap" onClick={() => { if (picked !== null) note("picked " + picked); picked = "row"; taps += 1; seen.push("tap"); counter.add(); setOther(value => value + 1); }} />
    <For each={["row"]} keyed={item => item}>{item => {
      const at = `${item()} ${counter.count()}`;
      return <Text id="row">{`${at} ${counter.count()}`}</Text>;
    }}</For>
  </Box>;
}

export default function Once() {
  const [id, setId] = createSignal("a");
  return <Box>
    <Body id={id()} />
    <Text id="setups">{`${setups()}`}</Text>
    <Button id="rename" onClick={() => setId("b")} />
  </Box>;
}

function Choice(props: { on: boolean }) {
  return props.on ? <Text id="choice">{String(1)}</Text> : <Text id="choice">{String(0)}</Text>;
}

/** Solid evaluates what a component returns once, outside the markup. */
export function Root() {
  const [on, setOn] = createSignal(false);
  return <Box>
    <Choice on={on()} />
    <Text id="on">{on() ? String(1) : String(0)}</Text>
    <Button id="flip" onClick={() => setOn(true)} />
  </Box>;
}
