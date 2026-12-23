import styles from "./Session.module.css";
import { Show, createEffect, createSignal, delay, useQuery } from "@plasma-media/kiln";
import { useCounter } from "../state/counter";
import { note } from "../state/log";
import { reset, summary } from "../state/report";
import { greeting, rename, setVisits, visit, visits, kick, save, saved } from "../state/session";

const [taps, setTaps] = createSignal(0);

function Reader(props: { id: string }) {
  createEffect(() => visits(), value => note(props.id + " sees " + String(value)));
  return <span id={props.id}>{`${greeting()} ${taps()}`}</span>;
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
  return <div class={styles.row}>
    <Show when={shown()}><Reader id="one" /></Show>
    <Reader id="two" />
    <span id="summary">{summary()}</span>
    <span id="background">{background().data ?? ""}</span>
    <button id="visit" onClick={() => { visit(); setTaps(value => value + 1); }} />
    <button id="set" onClick={() => setVisits(10)} />
    <button id="rename" onClick={async () => { await rename("ann"); }} />
    <button id="reset" onClick={() => reset()} />
    <span id="saved">{`${saved()}`}</span>
    <button id="kick" onClick={() => kick()} />
    <button id="save" onClick={() => { save(); visit(); }} />
    <button id="hide" onClick={() => setShown(false)} />
  </div>;
}
