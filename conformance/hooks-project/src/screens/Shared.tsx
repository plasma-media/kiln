import styles from "./Shared.module.css";
import { Show, createSignal, useQueryClient } from "@plasma-media/kiln";
import { useCatalogActions } from "../state/catalog";
import { Left } from "./Left";
import { Right } from "./Right";

export default function Shared() {
  const actions = useCatalogActions();
  const client = useQueryClient();
  const [read, setRead] = createSignal("");
  const [shown, setShown] = createSignal(true);
  return <div class={styles.row}>
    <Show when={shown()}><Left /><Right /></Show>
    <span id="read">{read()}</span>
    <button id="publish" onClick={async () => { await actions.publish(); }} />
    <button id="patch" onClick={() => { actions.patch(); }} />
    <button id="cached" onClick={() => setRead(actions.cached() + " " + String(actions.missing()))} />
    <button id="fetch" onClick={async () => { const value = await actions.fetch(); setRead(value); }} />
    <button id="prefetch" onClick={async () => { await actions.prefetch(); setRead(actions.ahead()); }} />
    <button id="hide" onClick={() => setShown(false)} />
    <button id="show" onClick={() => setShown(true)} />
    <button id="stale" onClick={async () => { await client.invalidateQueries({ queryKey: ["catalog"] }); }} />
    <button id="close" onClick={() => { actions.close(); setRead(actions.cached() + " " + actions.ahead()); }} />
  </div>;
}
