import { Box, Image, Show } from "@plasma-media/kiln";
import styles from "./Cover.module.css";

export interface CoverProps {
  previous: string;
  current: string;
}

export function Cover(props: CoverProps) {
  return (
    <Box class={styles.root}>
      <Box class={styles.hero}>
        <Show when={props.previous.length > 0}>
          <Image src={props.previous} alt="" class={styles.base} />
        </Show>
        <Show when={props.current} keyed={true}>
          {(url) => <Image src={url} alt="" class={styles.current} />}
        </Show>
      </Box>
      <Box class={styles.scrimLeft} />
      <Box class={styles.scrimBottom} />
    </Box>
  );
}
