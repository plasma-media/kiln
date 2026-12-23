import { Button, Text, createSignal, useInfiniteQuery, useQuery, useQueryClient } from "@plasma-media/kiln";
import { hidden } from "../state/caller";
import { chosen, declared, maybe, nested, plain } from "../state/loads";
import { pageOptions, plainOptions, plainPages, titleOptions } from "../state/counter";

export default function Options() {
  const called = useQuery(plainOptions(3));
  const local = { queryKey: ["local", 4], queryFn: async () => "local" };
  const variable = useQuery(local);
  const held = plainOptions(5);
  const fromHeld = useQuery(held);
  const pages = useInfiniteQuery(plainPages(7));
  const client = useQueryClient();
  const [read, setRead] = createSignal("");
  return <Box>
    <Text id="called">{called().data ?? ""}</Text>
    <Text id="variable">{variable().data ?? ""}</Text>
    <Text id="held">{fromHeld().data ?? ""}</Text>
    <Text id="pages">{pages().pages.join(", ")}</Text>
    <Text id="read">{read()}</Text>
    <Button id="load" onClick={async () => {
      const a = await plain("1");
      const b = await declared("2");
      const c = await maybe("3");
      const d = await maybe("");
      const e = await nested("4");
      const f = await chosen(true);
      setRead([a.title, b.title, c?.title ?? "none", d?.title ?? "none", e.item.title, e.all[0].title, f?.title ?? "none"].join(","));
    }} />
    <Button id="hidden" onClick={async () => { const value = await hidden(); setRead(value); }} />
    <Button id="fetch" onClick={async () => { const value = await client.fetchQuery(plainOptions(9)); setRead(value); }} />
  </Box>;
}
