import { For, Show, createEffect, createMemo, createSignal } from "@plasma-media/kiln";
import { join2, config, fetchUser, group, plain, point, visible } from "./api";
import type { Filter, Item } from "./api";
import s from "./P.module.css";

function usePos() {
  const [pos, setPos] = createSignal(point(1));
  const move = (dx: number) => { setPos({ ...pos(), x: pos().x + dx }); };
  return { pos, move };
}
function Pos(props: { at: { x: number; y: number } }) { return <span class={s.line}>{join2(props.at)}</span>; }

export function Mix() {
  const { pos, move } = usePos();
  const [items, setItems] = createSignal<Item[]>([{ id: "a", done: false }, { id: "b", done: true }]);
  const [filter, setFilter] = createSignal<Filter>("all");
  const [user, setUser] = createSignal<{ id: string; address: { city: string } } | null>(null);
  const [opts, setOpts] = createSignal({ dark: true, size: config.size });
  const shown = createMemo(() => visible(items(), filter()));
  const toggle = (id: string) => { setItems(xs => xs.map(x => x.id === id ? { ...x, done: !x.done } : x)); };
  const add = () => { setItems([...items(), { id: "n" + String(items().length), done: false }]); };
  const all = async () => {
    move(2); add(); toggle("a"); setOpts(o => ({ ...o, size: o.size + 1 }));
    setItems(xs => xs.filter(x => x.id !== "b"));
    const u = await fetchUser("7"); setUser(u); setFilter("done");
  };
  const p = plain(4);
  const marks = () => shown().map(i => i.id + (i.done ? "+" : "-")).join(",") + ".";
  const groups = () => Object.keys(group(items())).join(",") + "|" + String((group(items())["d"] ?? []).length);
  const tail = () => (user()?.address.city ?? "nobody") + String(opts().size) + config.theme.name;
  return <div class={s.col}>
    <button id="go" class={s.line} onClick={all}><span>{p.tags[0] + String(p.a)}</span></button>
    <Pos at={pos()} />
    <Pos at={{ x: 9, y: 8 }} />
    <span class={s.line}>{marks()}</span>
    <span class={s.line}>{groups()}</span>
    <span class={s.line}>{tail()}</span>
  </div>;
}
