import { createSignal, For, useInfiniteQuery, useQuery, useTranslation } from "@plasma-media/kiln";
import s from "./Probe.module.css";
import { forwarded, loadAll, loadPage, plain } from "./api";
import type { Page } from "./api";

async function fixed(): Promise<Page> {
  return loadPage(null);
}

export function Inferred() {
  const inline = useQuery({ queryKey: ["e"], queryFn: () => loadPage(null) });
  const anon = useQuery({ queryKey: ["f"], queryFn: async () => ({ title: "x", count: 1 }) });
  const list = useQuery({ queryKey: ["g"], queryFn: loadAll });
  const feed = useInfiniteQuery({
    queryKey: ["h"],
    queryFn: async (cursor: string | null) => await loadPage(cursor),
    initialPageParam: null,
    getNextPageParam: last => last.next,
  });
  const text = useQuery({ queryKey: ["i"], queryFn: async () => "s" });
  return <div class={s.root}>
    <p>{inline().data?.next ?? ""}{anon().data?.title ?? ""}{list().data?.[0].title ?? ""}{feed().pages[0].next ?? ""}{text().data ?? ""}</p>
  </div>;
}

export function Probe() {
  const { t } = useTranslation("app");
  const explicit = useQuery<Page>({ queryKey: ["a"], queryFn: () => loadPage(null) });
  const block = useQuery<Page>({ queryKey: ["b"], queryFn: () => { return loadPage(null); } });
  const pages = useInfiniteQuery<Page, string | null>({
    queryKey: ["c"],
    queryFn: cursor => loadPage(cursor),
    initialPageParam: null,
    getNextPageParam: last => last.next,
  });
  const [text, setText] = createSignal("");
  const wait = async () => { setText("w"); };
  const load = () => wait();
  const direct = useQuery<Page>({ queryKey: ["d"], queryFn: fixed });
  function declared() { return loadAll(); }
  const again = async () => {
    const first = await forwarded();
    const second = await plain();
    await declared();
    setText(first[0].title + second[0].title);
  };
  return <div class={s.root}>
    <p>{text()}{explicit().data?.next ?? ""}{direct().data?.next ?? ""}{block().data?.next ?? ""}{pages().pages[0].next ?? ""}</p>
    <For each={explicit().data?.items ?? []}>{movie => <p>{movie.title}</p>}</For>
    <button onClick={load}><span>{t("title")}</span></button>
    <button onClick={again}><span>{t("title")}</span></button>
    <button onClick={async () => { await loadAll(); }}><span>{t("title")}</span></button>
  </div>;
}
