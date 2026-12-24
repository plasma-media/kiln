import { Show, VirtualList, createSignal, useTranslation } from "@plasma-media/kiln";
import type { Card } from "./types";
import styles from "./Form.module.css";

export function Form() {
  const { t } = useTranslation("app");
  const [value, setValue] = createSignal("");
  const [options, setOptions] = createSignal<Card[]>(["o1", "o2"].map(id => ({ id, title: id })));
  const [open, setOpen] = createSignal(true);
  const add = () => setOptions(list => [...list, { id: "o" + String(list.length + 1), title: value() }]);
  return <div class={styles.screen}>
    <input class={styles.input} value={value()} placeholder={t("name")} onInput={setValue} />
    <button class={styles.button} onClick={add}><span>{t("open")}</span></button>
    <Show when={open()}>
      <dialog class={styles.dialog}>
        <VirtualList id="options" class={styles.options} items={options()} keyed={(card: Card) => card.id}>
          {card => <button id={card().id} class={styles.button}><span>{card().title}</span></button>}
        </VirtualList>
        <button class={styles.button} onClick={() => setOpen(false)}><span>{t("close")}</span></button>
      </dialog>
    </Show>
  </div>;
}
