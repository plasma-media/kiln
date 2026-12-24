import { FocusGroup, For, Show, createEffect, createMemo, createSignal, flush, merge, omit, onCleanup, untrack } from "@plasma-media/kiln";

import { pending } from "../model/pending";
import styles from "./Trace.module.css";

interface TraceProps {
  label?: string;
  record: (name: string, value: number) => void;
}

export function Trace(props: TraceProps) {
  const merged = merge({ label: "" }, props);
  const branchProps = omit(merged, "label");
  const log = untrack(() => props.record);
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
    <button id="advance" onClick={advance} onFocus={() => log("focus", 1)} onBlur={() => log("blur", 1)}>{merged.label}</button>
    <button id="noise" onClick={() => { setNoise(1); flush(); }} onFocus={() => log("focus", 2)} onBlur={() => log("blur", 2)}>{merged.label}</button>
    <button id="effect" onClick={() => { setEffect(old => old + 1); flush(); }}>{merged.label}</button>
    <button id="branch" onClick={() => { setBranch(old => old + 1); flush(); }}>{merged.label}</button>
    <button id="close" onClick={() => { setBranch(0); flush(); }}>{merged.label}</button>
    <button id="async" onClick={async (signal: AbortSignal) => {
      log("started", 0);
      try {
        await pending(signal);
        log("completed", 0);
      } finally {
        log("finished", 0);
      }
    }}>{merged.label}</button>
    <Show when={branch()} keyed>{key => <TraceBranch {...branchProps} value={key} />}</Show>
    <For each={rows()} keyed={item => item}>
      {item => <TraceRow keyValue={item()} record={log} />}
    </For>
  </FocusGroup>;
}

export function TraceBranch(props: { record: TraceProps["record"]; value: number }) {
  const log = untrack(() => props.record);
  const value = untrack(() => props.value);
  onCleanup(() => log("branch", value));
  return <span>{props.value}</span>;
}

function TraceRow(props: { keyValue: number; record: TraceProps["record"] }) {
  const log = untrack(() => props.record);
  const [clicks, setClicks] = createSignal<number>(0);
  return <button id={String(props.keyValue)} class={styles.row} onClick={() => {
    setClicks(value => value + 1);
    flush();
    log("row", clicks());
  }}><span>{props.keyValue}</span></button>;
}
