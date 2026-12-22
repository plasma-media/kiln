import { Box, Button, FocusGroup, Text, VirtualList, createSignal } from "@plasma-media/kiln";
import { SETTINGS, SETTING_IDS, type Setting } from "../data/settings";
import styles from "./Settings.module.css";

// The list is absolute: a flex parent would ask a lazy list for intrinsics and crash.
export function Settings() {
  const [narrow, setNarrow] = createSignal(false);

  return (
    <Box class={styles.screen}>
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
          <Button id={item().id} class={styles.row} onClick={() => setNarrow(!narrow())}>
            <Box class={styles.icon} />
            <Box class={styles.texts}>
              <Text class={styles.title}>{item().title}</Text>
              <Text class={styles.desc}>{item().desc}</Text>
            </Box>
            <Text class={styles.value}>{item().value}</Text>
          </Button>
        )}
      </VirtualList>
    </Box>
  );
}
