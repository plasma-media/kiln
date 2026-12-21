import { Button, FocusGroup, For, Show, Text, createEffect, createMemo, createSignal,
  flush, merge, omit, onCleanup, untrack } from "@plasma-media/kiln-primitives";

import { pending } from "../model/pending";
import styles from "./Trace.module.css";

interface TraceProps {
  label?: string;
  record: (name: string, value: number) => void;
}

export function Trace(props: TraceProps) {
  const merged = merge({ label: "" }, props);
  const branchProps = omit(merged, "label");
  const log = props.record;
  const [value, setValue] = createSignal<number>(0);
  const [effect, setEffect] = createSignal<number>(0);
  const [branch, setBranch] = createSignal<number>(0);
  const [noise, setNoise] = createSignal<number>(0);
  const twice = createMemo(() => value() * 2);
  const rows = createMemo(() => value() === 0 ? [0, 9] : [9, value()]);
  createEffect(() => effect() + untrack(noise), current => {
    log("apply", current);
    return () => log("cleanup", current);
  });
  onCleanup(() => log("screen", 0));

  const advance = () => {
    setValue(old => old + 1);
    setValue(old => old * 2);
    log("before", value());
    flush();
    log("after", twice());
  };
  return <FocusGroup>
    <Button id="advance" title={merged.label} onClick={advance}
      onFocus={() => log("focus", 1)} onBlur={() => log("blur", 1)} />
    <Button id="noise" title={merged.label} onClick={() => { setNoise(1); flush(); }}
      onFocus={() => log("focus", 2)} onBlur={() => log("blur", 2)} />
    <Button id="effect" title={merged.label} onClick={() => { setEffect(old => old + 1); flush(); }} />
    <Button id="branch" title={merged.label} onClick={() => { setBranch(old => old + 1); flush(); }} />
    <Button id="close" title={merged.label} onClick={() => { setBranch(0); flush(); }} />
    <Button id="async" title={merged.label} onClick={async (signal: AbortSignal) => {
      log("started", 0);
      try {
        await pending(signal);
        log("completed", 0);
      } finally {
        log("finished", 0);
      }
    }} />
    <Show when={branch()} keyed>{key => <TraceBranch {...branchProps} value={key} />}</Show>
    <For each={rows()} keyed={item => item}>
      {item => <TraceRow keyValue={item()} record={log} />}
    </For>
  </FocusGroup>;
}

export function TraceBranch(props: { record: TraceProps["record"]; value: number }) {
  const log = props.record;
  const value = props.value;
  onCleanup(() => log("branch", value));
  return <Text>{props.value}</Text>;
}

function TraceRow(props: { keyValue: number; record: TraceProps["record"] }) {
  const log = props.record;
  const [clicks, setClicks] = createSignal<number>(0);
  return <Button id={String(props.keyValue)} class={styles.row} onClick={() => {
    setClicks(value => value + 1);
    flush();
    log("row", clicks());
  }}><Text>{props.keyValue}</Text></Button>;
}
