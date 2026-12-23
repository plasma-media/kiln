import { Button, Show, Text, createEffect, createSignal, delay, useQuery } from "@plasma-media/kiln";
import { useCounter } from "../state/counter";
import { note } from "../state/log";
import { reset, summary } from "../state/report";
import { greeting, rename, setVisits, visit, visits, kick, save, saved } from "../state/session";

const [taps, setTaps] = createSignal(0);

function Reader(props: { id: string }) {
  createEffect(() => visits(), value => note(props.id + " sees " + String(value)));
  return <Text id={props.id}>{`${greeting()} ${taps()}`}</Text>;
}

export default function Session() {
  const [shown, setShown] = createSignal(true);
  // After an `await` the query function writes from a background thread on Android. Before one Solid
  // refuses the write (REACTIVE_WRITE_IN_OWNED_SCOPE): the function starts while the component is set up.
  const background = useQuery<string>({ queryKey: ["visit"], enabled: true, queryFn: async () => {
    await delay(1);
    visit();
    return "done";
  } });
  return <Box>
    <Show when={shown()}><Reader id="one" /></Show>
    <Reader id="two" />
    <Text id="summary">{summary()}</Text>
    <Text id="background">{background().data ?? ""}</Text>
    <Button id="visit" onClick={() => { visit(); setTaps(value => value + 1); }} />
    <Button id="set" onClick={() => setVisits(10)} />
    <Button id="rename" onClick={async () => { await rename("ann"); }} />
    <Button id="reset" onClick={() => reset()} />
    <Text id="saved">{`${saved()}`}</Text>
    <Button id="kick" onClick={() => kick()} />
    <Button id="save" onClick={() => { save(); visit(); }} />
    <Button id="hide" onClick={() => setShown(false)} />
  </Box>;
}
