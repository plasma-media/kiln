import styles from "./Options.module.css";
import { createSignal, useInfiniteQuery, useQuery, useQueryClient } from "@plasma-media/kiln";
import { hidden } from "../state/caller";
import { chosen, declared, maybe, nested, plain } from "../state/loads";
import { pageOptions, plainOptions, plainPages, titleOptions } from "../state/counter";

export default function Options() {
  const called = useQuery(plainOptions(3));
  const local = { queryKey: ["local", 4], queryFn: async () => "local" };
  const variable = useQuery(local);
  const held = plainOptions(5);
  const fromHeld = useQuery(held);
  const pages = useInfiniteQuery(plainPages(7));
  const client = useQueryClient();
  const [read, setRead] = createSignal("");
  return <div class={styles.row}>
    <span id="called">{called().data ?? ""}</span>
    <span id="variable">{variable().data ?? ""}</span>
    <span id="held">{fromHeld().data ?? ""}</span>
    <span id="pages">{pages().pages.join(", ")}</span>
    <span id="read">{read()}</span>
    <button id="load" onClick={async () => {
      const a = await plain("1");
      const b = await declared("2");
      const c = await maybe("3");
      const d = await maybe("");
      const e = await nested("4");
      const f = await chosen(true);
      setRead([a.title, b.title, c?.title ?? "none", d?.title ?? "none", e.item.title, e.all[0].title, f?.title ?? "none"].join(","));
    }} />
    <button id="hidden" onClick={async () => { const value = await hidden(); setRead(value); }} />
    <button id="fetch" onClick={async () => { const value = await client.fetchQuery(plainOptions(9)); setRead(value); }} />
  </div>;
}
