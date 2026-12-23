import type { HomeProps as Props } from "@model/types";
import styles from "./Home.module.css";

export function Home(props: Props) {
  /* Ё😀 */ return <div aria-label={props.label} class={[styles.root, { [styles.expanded]: Boolean(props.label) }]} id="poster"><button>{props.label}</button></div>;
}
