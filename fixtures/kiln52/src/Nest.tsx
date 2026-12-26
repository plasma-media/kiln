import { createSignal, For, Match, Show, Switch, type Children } from "@plasma-media/kiln";
import styles from "./Nest.module.css";

function Inner(props: { id: string }) {
  return <button id={props.id} class={styles.btn} />;
}

function Frame(props: { children?: Children }) {
  return <div class={styles.deep}>{props.children}</div>;
}

export function Nest() {
  const [mode, setMode] = createSignal(0);
  const [on, setOn] = createSignal(false);
  return (
    <div id="page" class={styles.page}>
      <div class={styles.column}>
        <div id="outer" class={styles.a}>
          <button id="outerBtn" class={styles.btn} />
          <div id="inner" class={styles.a}>
            <Inner id="child" />
            <div class={styles.deep}>
              <div id="deep" class={styles.b} />
              <Show when={mode() === 0} fallback={<div id="other" class={styles.b} />}>
                <div id="shown" class={styles.b} />
              </Show>
              <Switch>
                <Match when={mode() === 0}><div id="zero" class={styles.b} /></Match>
                <Match when={mode() === 1}><div id="one" class={styles.b} /></Match>
              </Switch>
              {mode() === 0 ? <div id="yes" class={styles.b} /> : <span />}
            </div>
            <div class={styles.deep}>
              <For each={[1, 2, 3]}>{() => <div class={styles.b} />}</For>
              <Frame><div id="slot" class={styles.b} /></Frame>
            </div>
          </div>
          <div id="outerOnly" class={styles.b} />
        </div>
      </div>
      <div class={styles.column}>
        <button id="next" class={styles.btn} onClick={() => setMode(mode() + 1)} />
        <button id="switch" class={styles.btn} onClick={() => setOn(!on())} />
        <div class={[styles.plain, { [styles.on]: on() }]}>
          <button id="cond" class={styles.btn} />
          <div id="lit" class={styles.lit} />
        </div>
        <For each={["r1", "r2"]}>{id => (
          <div class={styles.a}>
            <button id={id} class={styles.btn} />
            <div class={styles.first} />
          </div>
        )}</For>
      </div>
    </div>
  );
}
