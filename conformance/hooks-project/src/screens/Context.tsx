import { Button, Errored, For, Overlay, Show, Text, VirtualList, createSignal, useContext } from "@plasma-media/kiln";
import { FavoritesContext, LabelContext, PairContext, ThemeContext, createFavorites, useFavorites } from "../state/theme";
import styles from "./Context.module.css";

function Reader(props: { id: string }) {
  const { favorites, theme } = useFavorites();
  return <Text id={props.id}>{`${theme} ${favorites.count()}`}</Text>;
}

function Add(props: { id: string }) {
  const { favorites } = useFavorites();
  return <Button id={props.id} onClick={() => favorites.add()} />;
}

function PairReader() {
  const [count, add] = useContext(PairContext);
  return <Box><Text id="pair">{`${count()}`}</Text><Button id="pair-add" onClick={() => add()} /></Box>;
}

function Named(props: { id: string }) {
  const value = useContext(LabelContext);
  return <Text id={props.id}>{value.label}</Text>;
}

export default function Context() {
  const outer = createFavorites(1);
  const inner = createFavorites(100);
  const [count, setCount] = createSignal(5);
  const [shown, setShown] = createSignal(true);
  const [label, setLabel] = createSignal("first");
  return <Box>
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
      <Box>
        <VirtualList class={styles.list} items={["x"]} keyed={item => item} itemSize={40}>{item => <Reader id={`list-${item()}`} />}</VirtualList>
      </Box>
      <Overlay><Reader id="overlay" /></Overlay>
    </FavoritesContext>
    <PairContext value={[count, () => setCount(value => value + 1)]}><PairReader /></PairContext>
    <LabelContext value={{ label: label() }}>
      <Named id="named" />
      <Show when={!shown()}><Named id="late" /></Show>
    </LabelContext>
    <Button id="hide" onClick={() => setShown(false)} />
    <Button id="relabel" onClick={() => setLabel("second")} />
    <Text id="label-now">{label()}</Text>
  </Box>;
}

export function Missing() {
  return <Box>
    <Errored fallback={(error, reset) => <Box><Text id="error">{error}</Text><Button id="reset" onClick={() => reset()} /></Box>}>
      <Reader id="orphan" />
    </Errored>
    <Text id="after">{String(1)}</Text>
  </Box>;
}
