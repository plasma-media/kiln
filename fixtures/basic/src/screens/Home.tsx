import type { HomeProps as Props } from "@model/types";
import styles from "./Home.module.css";

export function Home(props: Props) {
  return <Box title="Ё😀" class={[styles.root, { [styles.expanded]: Boolean(props.label) }]}><Button title={props.label} /></Box>;
}
