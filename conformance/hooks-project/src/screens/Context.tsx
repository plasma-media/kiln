import { Errored, For, Show, VirtualList, createSignal, useContext } from "@plasma-media/kiln";
import { FavoritesContext, LabelContext, PairContext, ThemeContext, createFavorites, useFavorites } from "../state/theme";
import styles from "./Context.module.css";

function Reader(props: { id: string }) {
  const { favorites, theme } = useFavorites();
  return <span id={props.id}>{`${theme} ${favorites.count()}`}</span>;
}

function Add(props: { id: string }) {
  const { favorites } = useFavorites();
  return <button id={props.id} onClick={() => favorites.add()} />;
}

function PairReader() {
  const [count, add] = useContext(PairContext);
  return <div class={styles.row}><span id="pair">{`${count()}`}</span><button id="pair-add" onClick={() => add()} /></div>;
}

function Named(props: { id: string }) {
  const value = useContext(LabelContext);
  return <span id={props.id}>{value.label}</span>;
}

export default function Context() {
  const outer = createFavorites(1);
  const inner = createFavorites(100);
  const [count, setCount] = createSignal(5);
  const [shown, setShown] = createSignal(true);
  const [label, setLabel] = createSignal("first");
  return <div class={styles.host}>
    <FavoritesContext value={outer}>
      <Reader id="outer" />
      <Add id="add-outer" />
      <FavoritesContext value={inner}>
        <Reader id="inner" />
        <Add id="add-inner" />
      </FavoritesContext>
      <ThemeContext value="dark">
        <Reader id="both" />
      </ThemeContext>
      <Show when={shown()}><Reader id="shown" /></Show>
      <For each={["a"]} keyed={item => item}>{item => <Reader id={`for-${item()}`} />}</For>
      <div class={styles.row}>
        <VirtualList class={styles.list} items={["x"]} keyed={item => item} itemSize={40}>{item => <Reader id={`list-${item()}`} />}</VirtualList>
      </div>
      <div class={styles.layer}><Reader id="overlay" /></div>
    </FavoritesContext>
    <PairContext value={[count, () => setCount(value => value + 1)]}><PairReader /></PairContext>
    <LabelContext value={{ label: label() }}>
      <Named id="named" />
      <Show when={!shown()}><Named id="late" /></Show>
    </LabelContext>
    <button id="hide" onClick={() => setShown(false)} />
    <button id="relabel" onClick={() => setLabel("second")} />
    <span id="label-now">{label()}</span>
  </div>;
}

export function Missing() {
  return <div class={styles.row}>
    <Errored fallback={(error, reset) => <div class={styles.row}><span id="error">{error}</span><button id="reset" onClick={() => reset()} /></div>}>
      <Reader id="orphan" />
    </Errored>
    <span id="after">{String(1)}</span>
  </div>;
}
