import { Button, Show, Text, createSignal, useQueryClient } from "@plasma-media/kiln";
import { useCatalogActions } from "../state/catalog";
import { Left } from "./Left";
import { Right } from "./Right";

export default function Shared() {
  const actions = useCatalogActions();
  const client = useQueryClient();
  const [read, setRead] = createSignal("");
  const [shown, setShown] = createSignal(true);
  return <Box>
    <Show when={shown()}><Left /><Right /></Show>
    <Text id="read">{read()}</Text>
    <Button id="publish" onClick={async () => { await actions.publish(); }} />
    <Button id="patch" onClick={() => { actions.patch(); }} />
    <Button id="cached" onClick={() => setRead(actions.cached() + " " + String(actions.missing()))} />
    <Button id="fetch" onClick={async () => { const value = await actions.fetch(); setRead(value); }} />
    <Button id="prefetch" onClick={async () => { await actions.prefetch(); setRead(actions.ahead()); }} />
    <Button id="hide" onClick={() => setShown(false)} />
    <Button id="show" onClick={() => setShown(true)} />
    <Button id="stale" onClick={async () => { await client.invalidateQueries({ queryKey: ["catalog"] }); }} />
    <Button id="close" onClick={() => { actions.close(); setRead(actions.cached() + " " + actions.ahead()); }} />
  </Box>;
}
