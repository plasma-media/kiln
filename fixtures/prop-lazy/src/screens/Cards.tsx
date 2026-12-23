import { Box, Button, For, Show, Text, createEffect, createMemo, createSignal, flush } from "@plasma-media/kiln";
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
    <Button
      id={props.id}
      class={[styles.card, { [styles.cardOpen]: open() }]}
      onFocus={() => props.onFocusCard(props.id)}
      onClick={() => { props.onNote(props.focusedId); flush(); }}
    >
      <Text>{props.id}</Text>
      <Show when={open()}><Text class={styles.openMark}>{props.openMark}</Text></Show>
    </Button>
  );
}

export function Cards() {
  const [focusedId, setFocusedId] = createSignal("");
  return (
    <Box class={styles.page}>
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
      <Button id="set-c7" class={styles.trigger} onClick={() => { setFocusedId("c7"); flush(); }} />
    </Box>
  );
}

export function Propagation(props: { id: string }) {
  const [focusedId, setFocusedId] = createSignal("");
  const [effectValue, setEffectValue] = createSignal("");
  const [noteValue, setNoteValue] = createSignal("");
  return (
    <Box class={styles.page}>
      <Card
        id={props.id}
        focusedId={focusedId()}
        onFocusCard={itemId => { setFocusedId(itemId); flush(); }}
        onNote={note => { setNoteValue(note); flush(); }}
        onFocused={id => { setEffectValue(id); flush(); }}
        openMark={focusedId()}
      />
      <Button id="set-c7" class={styles.trigger} onClick={() => { setFocusedId("c7"); flush(); }} />
      <Text id="effect-out">{effectValue()}</Text>
      <Text id="note-out">{noteValue()}</Text>
    </Box>
  );
}