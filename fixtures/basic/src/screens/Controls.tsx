import { Box, Button, FocusGroup, For, Image, Input, Match, Overlay, Scroll, Show, Switch, Text,
  createEffect, createMemo, createSignal, flush, onCleanup, untrack } from "@plasma-media/kiln-primitives";
import { increment } from "../model/increment";
import { Label } from "./Label";

export function Controls(props: { label: string; image: string }) {
  const [count, setCount] = createSignal<number>(0);
  const [text, setText] = createSignal<string>("");
  const next = createMemo(() => increment(count()));
  const change = () => { setCount(value => increment(value)); flush(); };
  createEffect(() => count(), value => { untrack(() => value); });
  onCleanup(() => {});
  return <FocusGroup>
    <Label label={props.label}><Text>{next()}</Text></Label>
    <Button onClick={change} title={props.label} />
    <Input value={text()} onInput={value => { setText(value); flush(); }} />
    <Switch fallback={<Text>{props.label}</Text>}>
      <Match when={count() === 1}><Text>{count()}</Text></Match>
      <Match when={count() === 2}><Text>{next()}</Text></Match>
    </Switch>
    <Show when={count() > 0} fallback={<Text>{props.label}</Text>}><Text>{next()}</Text></Show>
    <Show when={count()} keyed><Overlay><Image src={props.image} alt={props.label} /></Overlay></Show>
    <Scroll>
      <For each={[1, 2]} keyed={item => item}>{item => <Text>{item()}</Text>}</For>
      <For each={[5, 6]}>{item => <Text>{item}</Text>}</For>
      <For each={[3, 4]} keyed={false}>{(item, index) => <Text>{item() + index}</Text>}</For>
    </Scroll>
  </FocusGroup>;
}
