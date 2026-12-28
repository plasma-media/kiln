import { createSignal } from "@plasma-media/kiln";
import { Outer } from "./Outer";
import styles from "./Main.module.css";

export function Kiln82Main() {
  const [clicked, setClicked] = createSignal("none");
  return (
    <div class={styles.box}>
      <span id="clicked">{clicked()}</span>
      <Outer id="omitted" focused={id => setClicked(id)} />
      <Outer id="present" focused={id => setClicked(id)} group={() => "a"} />
      <Outer id="undef" focused={id => setClicked(id)} group={() => undefined} />
    </div>
  );
}
