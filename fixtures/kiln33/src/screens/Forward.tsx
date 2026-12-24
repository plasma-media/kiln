import { createMemo, createSignal, untrack } from "@plasma-media/kiln";
import { forwardTotal, labelOf } from "../order";
import { useToggle } from "../use-toggle";

export default function Forward(props: { seed: number; initialName?: string }) {
  const toggle = useToggle();
  const load = () => wait();
  const increment = () => setCount(count() + 1);
  const wait = () => { increment(); toggle.flip(); };
  const describe = () => `${doubled()} ${state.title}`;
  const [count, setCount] = createSignal(untrack(() => forwardTotal(props.seed)));
  const doubled = createMemo(() => count() * 2);
  const state = { title: labelOf(props.initialName ?? null) };
  const seed = untrack(() => props.seed);
  // A hoisted function declaration, named above itself, writing a signal taken apart above it.
  const [picked, setPicked] = createSignal("");
  const run = () => pick("a");
  function pick(id: string) {
    setPicked(id);
  }
  return <button onClick={() => { load(); run(); }}><span>{picked()}</span><span>{describe()}</span><span>{seed}</span><span>{String(toggle.on())}</span></button>;
}
