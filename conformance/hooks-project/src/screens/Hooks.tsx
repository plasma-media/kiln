import styles from "./Hooks.module.css";
import { Show, createSignal, useQuery } from "@plasma-media/kiln";
import { useToggle } from "../../shared/toggle";
import { titleOptions, useCounter, useDoubled, useHeading, useLatest, useOwned, usePages, usePulse, useStep, useTitle } from "../state/counter";
import { count } from "../state/log";

function useLabel(prefix: string) {
  const [value, setValue] = useLatest(prefix);
  return { value, setValue };
}

function Ticker(props: { name: string }) {
  const ticks = useOwned(props.name);
  usePulse(`${props.name} pulse`);
  return <span id={`${props.name}-ticks`}>{`${ticks()}`}</span>;
}

export default function Hooks() {
  const first = useCounter(1);
  const second = useCounter(10);
  const chain = useDoubled(3);
  const [on, toggle] = useToggle(false);
  const label = useLabel("start");
  const title = useTitle(7);
  const direct = useQuery(titleOptions(8));
  const pages = usePages();
  const { count: picked, add: pick } = useCounter(40);
  const [step, setStep, bump] = useStep(2);
  const { heading, kind } = useHeading();
  const [seen, setSeen] = createSignal(0);
  return <div class={styles.row}>
    <span id="first">{`${first.count()}`}</span>
    <span id="second">{`${second.count()}`}</span>
    <span id="chain">{`${chain.count()} ${chain.doubled()}`}</span>
    <span id="label">{label.value()}</span>
    <span id="title">{`${title().data ?? ""} ${direct().data ?? ""}`}</span>
    <span id="pages">{pages().pages.join(", ")}</span>
    <button id="more" onClick={() => pages().fetchNextPage()} />
    <span id="picked">{`${picked()} ${step()}`}</span>
    <button id="pick" onClick={() => { pick(); bump(); }} />
    <button id="set-step" onClick={() => setStep(value => value * 10)} />
    <span id="heading">{`${heading()} ${kind()}`}</span>
    <span id="loads">{`${seen()}`}</span>
    <button id="add" onClick={() => { first.add(); chain.add(); label.setValue("changed"); setSeen(count("load ")); }} />
    <button id="toggle" onClick={() => toggle()} />
    <Show when={on()}><Ticker name="a" /></Show>
    <Show when={on()}><Ticker name="b" /></Show>
  </div>;
}
