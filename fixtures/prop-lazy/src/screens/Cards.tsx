import { For, Show, createEffect, createMemo, createSignal, flush } from "@plasma-media/kiln";
import styles from "./Cards.module.css";

interface CardProps {
  id: string;
  focusedId: string;
  onFocusCard: (itemId: string) => void;
  onNote: (note: string) => void;
  onFocused: (id: string) => void;
  openMark: string;
}

function Card(props: CardProps) {
  const open = createMemo(() => props.focusedId === props.id);
  createEffect(() => props.focusedId, id => { props.onFocused(id); });
  return (
    <button id={props.id} class={[styles.card, { [styles.cardOpen]: open() }]} onFocus={() => props.onFocusCard(props.id)} onClick={() => { props.onNote(props.focusedId); flush(); }}>
      <span>{props.id}</span>
      <Show when={open()}><span class={styles.openMark}>{props.openMark}</span></Show>
    </button>
  );
}

export function Cards() {
  const [focusedId, setFocusedId] = createSignal("");
  return (
    <div class={styles.page}>
      <For each={["c0", "c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9",
        "c10", "c11", "c12", "c13", "c14", "c15", "c16", "c17", "c18", "c19"]} keyed={(id: string) => id}>
        {(id) => (
          <Card
            id={id()}
            focusedId={focusedId()}
            onFocusCard={itemId => { setFocusedId(itemId); flush(); }}
            onNote={() => {}}
            onFocused={() => {}}
            openMark={focusedId()}
          />
        )}
      </For>
      <button id="set-c7" class={styles.trigger} onClick={() => { setFocusedId("c7"); flush(); }} />
    </div>
  );
}

export function Propagation(props: { id: string }) {
  const [focusedId, setFocusedId] = createSignal("");
  const [effectValue, setEffectValue] = createSignal("");
  const [noteValue, setNoteValue] = createSignal("");
  return (
    <div class={styles.page}>
      <Card
        id={props.id}
        focusedId={focusedId()}
        onFocusCard={itemId => { setFocusedId(itemId); flush(); }}
        onNote={note => { setNoteValue(note); flush(); }}
        onFocused={id => { setEffectValue(id); flush(); }}
        openMark={focusedId()}
      />
      <button id="set-c7" class={styles.trigger} onClick={() => { setFocusedId("c7"); flush(); }} />
      <span id="effect-out">{effectValue()}</span>
      <span id="note-out">{noteValue()}</span>
    </div>
  );
}