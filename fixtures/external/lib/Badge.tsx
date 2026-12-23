import { Box, Text } from "@plasma-media/kiln";
import { outer } from "./fav";
import styles from "./Badge.module.css";

export function Badge(props: { caption: string }) {
  return <Box class={styles.badge}><Text>{props.caption + outer()}</Text></Box>;
}
