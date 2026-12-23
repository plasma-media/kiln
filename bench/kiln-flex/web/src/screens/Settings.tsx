import { FocusGroup, VirtualList, createSignal } from "@plasma-media/kiln";
import { SETTINGS, SETTING_IDS, type Setting } from "../data/settings";
import styles from "./Settings.module.css";

// The list is absolute: a flex parent would ask a lazy list for intrinsics and crash.
export function Settings() {
  const [narrow, setNarrow] = createSignal(false);

  return (
    <div class={styles.screen}>
      <FocusGroup id="zone" class={styles.zone} kind="rail" targets={SETTING_IDS} listId="settings" initialFocus="s0" />
      <VirtualList
        id="settings"
        class={[styles.list, { [styles.narrow]: narrow() }]}
        direction="vertical"
        items={SETTINGS}
        keyed={(item: Setting) => item.id}
        estimatedItemSize={72}
        overscan={1}
        prefetch={2}
      >
        {(item) => (
          <button id={item().id} class={styles.row} onClick={() => setNarrow(!narrow())}>
            <div class={styles.icon} />
            <div class={styles.texts}>
              <span class={styles.title}>{item().title}</span>
              <span class={styles.desc}>{item().desc}</span>
            </div>
            <span class={styles.value}>{item().value}</span>
          </button>
        )}
      </VirtualList>
    </div>
  );
}
