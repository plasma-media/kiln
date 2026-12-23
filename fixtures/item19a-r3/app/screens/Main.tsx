import styles from "./Main.module.css";
import { createMemo } from "@plasma-media/kiln";
import { half, limits } from "./Lib";
import { scaled, UNIT as unit, local } from "./Panel";

const pair: [number, number] = [1, 2];
const [p, q] = pair;
const { low, high } = limits;
const numbers: number[] = [5, 6, 7];
const [first, ...rest] = numbers;
let later: number | undefined;

function top(x: number): number { return x * 2; }
const sum = numbers.map(top).reduce((s: number, v: number) => s + v, 0);
const halves = numbers.map(half);
function ping(): void { numbers.push(1); }
function counted(): number { return numbers.push(2); }

export function Main() {
  const total = createMemo(counted);
  return (
    <div class={styles.row}>
      <span>{String(p + q + low + high + first + sum)}</span>
      <span>{String(later ?? -1)}</span>
      <span>{rest.map(top).join(",") + halves.join(",")}</span>
      <span>{String(parseFloat("1.5") + Math.floor(2.5))}</span>
      <span>{String([3, 1].sort((a, b) => a - b).findIndex(() => true))}</span>
      <button onClick={ping}>{String(total())}</button>
      <button onClick={counted}>{String(sum)}</button>
      <span>{String(scaled(2) + unit + local(1) + numbers.map(local).length)}</span>
    </div>
  );
}

export default Main;
