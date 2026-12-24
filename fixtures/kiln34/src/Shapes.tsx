import { For, Show, createContext, createSignal, useContext, useQuery } from "@plasma-media/kiln";
import { config, fetchUser, join2, plain, point } from "./api";
import s from "./P.module.css";

const Look = createContext(() => ({ dark: true, size: 1 }));
export const [last, setLast] = createSignal({ x: 0, y: 0 });

function Tag(props: { item: { a: number; tags: string[] } }) { return <span class={s.line}>{props.item.tags.join() + String(props.item.a)}</span>; }
function Note(props: { note: { text: string; mark?: string } }) {
  const p = props;
  return <span class={s.line}>{p.note.text + (p.note.mark ?? props.note.text)}</span>;
}
function describe(v: { dark: boolean; size: number }): string { return (v.dark ? "dark" : "light") + String(v.size); }

function useCount() {
  const [state, setState] = createSignal({ n: 1, label: "n" });
  return { state, next: () => { setState(v => ({ ...v, n: v.n + 1 })); } };
}

export function Shapes() {
  const look = useContext(Look);
  const count = useCount();
  const user = useQuery({ queryKey: ["user"], queryFn: async () => fetchUser("q") });
  const size = useQuery({ queryKey: ["size"], queryFn: async () => ({ w: config.size, h: 2 }) });
  const [items, setItems] = createSignal([plain(1), plain(2)]);
  // KILN-35: a generic arrow and a generic function of a component are local Kotlin `fun`.
  const first = <T,>(xs: T[]): T => xs[0];
  function same<T>(value: T): T { return value; }
  const go = () => {
    // KILN-35: `break` of a `switch` in a handler leaves the switch, not the loop around it.
    let steps = "";
    for (let i = 0; i < 3; i += 1) {
      switch (i) {
        case 1: { if (steps !== "") break; steps += "never"; break; }
        default: { steps += String(i); break; }
      }
    }
    if (steps === "02") count.next();
    setLast(same(point(5))); setItems(xs => [...xs, { tags: ["u"], a: 3 }]);
  };
  const city = () => user().data?.address.city ?? "-";
  const area = () => String((size().data?.w ?? 0) * (size().data?.h ?? 0));
  return <div class={s.col}>
    <button id="go" class={s.line} onClick={go}><span>{describe(first([look()]))}</span></button>
    <For each={items()} keyed={item => item.a}>{item => <Tag item={item()} />}</For>
    <Note note={{ text: "a" }} />
    <Note note={{ text: "b", mark: "!" }} />
    <span class={s.line}>{count.state().label + String(count.state().n)}</span>
    <span class={s.line}>{join2(last())}</span>
    <span class={s.line}>{city() + " " + area()}</span>
  </div>;
}
