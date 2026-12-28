import styles from "./Kiln79.module.css";
import { createSignal, For, Show } from "@plasma-media/kiln";

function Line(props: { text: string }) {
  return <span>{props.text}</span>;
}

export function Kiln79Screen() {
  const [name, setName] = createSignal<string | null>(null);
  const [inner, setInner] = createSignal<boolean>(false);
  const items = ["a", "b"];
  return <div class={styles.screen}>
    <button id="rename" onClick={() => setName(name() === null ? String("Renamed") : null)}><span>{String("rename")}</span></button>
    <button id="reveal" onClick={() => setInner(!inner())}><span>{String("reveal")}</span></button>
    <button id="live" aria-label={name()}><span id="liveText">{String("live text")}</span></button>
    <button id="empty" aria-label={String("")}><span>{String("empty text")}</span></button>
    <button id="spaces" aria-label={String("  \t\n ")}><span>{String("spaces text")}</span></button>
    <button id="content" aria-label={String("Content")}>
      <img class={styles.img} src={String("file:///kiln79-none.png")} alt={String("Poster")} />
      <svg class={styles.icon} viewBox="0 0 10 10" role="img" aria-label={String("Star")}><rect x="1" y="1" width="8" height="8" /></svg>
      <h2 id="heading">{String("Heading")}</h2>
      <Show when={true}><span>{String("shown")}</span></Show>
      <For each={items}>{item => <span>{item}</span>}</For>
      <Line text={String("component")} />
      <VirtualList id="nested" class={styles.list} direction="horizontal" items={items} keyed={(item: string) => item}>
        {item => <div class={styles.item}><span>{item()}</span></div>}
      </VirtualList>
    </button>
    <button id="withControls" aria-label={String("With controls")}>
      <button id="innerButton"><span>{String("inner")}</span></button>
      <input id="innerInput" value={String("typed")} />
    </button>
    <button id="late" aria-label={String("Late")}>
      <span>{String("late text")}</span>
      <Show when={inner()}><button id="lateButton"><span>{String("late inner")}</span></button></Show>
    </button>
    <button id="gone" class={styles.gone} aria-label={String("Gone")}><span>{String("gone text")}</span></button>
    <button id="unseen" class={styles.unseen} aria-label={String("Unseen")}><span>{String("unseen text")}</span></button>
    <VirtualList id="shelf" class={styles.list} direction="horizontal" items={items} keyed={(item: string) => item}>
      {item => <button class={styles.item} aria-label={String("card ") + item()}><span>{item()}</span></button>}
    </VirtualList>
  </div>;
}
