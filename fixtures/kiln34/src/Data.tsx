import { For, Loading, Show, createMemo, createSignal } from "@plasma-media/kiln";
import { build, byYear, depth, load, movies, pageOf, seed } from "./model";
import type { Brief, Loaded, Movie, Page } from "./model";
import s from "./P.module.css";

function Line(props: { movie: Movie; onOpen?: (id: string, times?: number) => string; note?: (n?: number) => string }) {
  const text = () => (props.movie.format?.() ?? "none") + (props.note?.() ?? "-") + (props.onOpen?.(props.movie.id) ?? "");
  return <span class={s.line}>{text()}</span>;
}
export function Data() {
  const [selected, setSelected] = createSignal<Movie | null>(null);
  const page: Page<Movie> = pageOf(seed.map(id => ({ id, title: id, year: 1, tags: [], format: (sep = "/", n = 2) => id + sep + String(n) })));
  const brief: Brief[] = movies().map(m => ({ id: m.id, title: m.title }));
  const best = (): Movie => selected() ?? { id: "z", title: "zz", year: 3, tags: ["q"] };
  const old = createMemo<Movie[]>(() => byYear(movies()).get("old") ?? []);
  const changed = createMemo(() => old().map(m => ({ ...m, title: m.title + "+", similar: movies() })));
  const pick = (m: Movie) => { setSelected({ ...m, year: m.year + 1 }); };
  const total = movies().reduce((sum: { n: number; last: Movie | null }, m) => ({ n: sum.n + m.year, last: m }), { n: 0, last: null });
  const results: Loaded[] = [true, false].map(ok => ok ? { kind: "ok" as const, movies: movies() } : { kind: "fail" as const, reason: "r" });
  const say = (id: string, times?: number) => id + String(times ?? 7);
  return <div class={s.col}>
    <For each={page.items}>{m => <Line movie={m} onOpen={say} note={(n = 4) => "n" + String(n)} />}</For>
    <Line movie={best()} />
    <span class={s.line}>{brief.map(b => b.title).join(",")}</span>
    <span class={s.line}>{changed().map(m => m.title + String((m.similar ?? []).length)).join(",")}</span>
    <span class={s.line}>{String(depth(build(3)))}</span>
    <span class={s.line}>{String(total.n) + (total.last?.title ?? "")}</span>
    <span class={s.line}>{results.map(r => r.kind === "ok" ? String(r.movies.length) : r.reason + (r.retry?.() ?? "!")).join(",")}</span>
    <button class={s.line} onClick={() => pick(movies()[0])}><span>{best().title}</span></button>
  </div>;
}
