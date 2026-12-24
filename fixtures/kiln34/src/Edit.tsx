import { createSignal, For } from "@plasma-media/kiln";
import s from "./P.module.css";

type Movie = { id: string; title: string; year: number; tags: string[]; label?: (n?: number) => string };
type Shape = { kind: "one"; movie: Movie } | { kind: "none"; why: string };

function useMovie() {
  const [movie, setMovie] = createSignal<Movie | null>(null);
  return { movie, setMovie };
}
function Buttons(props: { put: (m: Movie | null) => void; change: (fn: (prev: Movie) => Movie) => void }) {
  return <button class={s.line} onClick={() => { props.put({ id: "p", title: "prop", year: 2, tags: [] }); props.change(prev => ({ ...prev, year: prev.year + 1 })); }}><span>{String(1)}</span></button>;
}
export function Edit(props: { m?: Movie }) {
  const [plain, setPlain] = createSignal<Movie>({ id: "a", title: "first", year: 1, tags: [] });
  const [m, setM] = createSignal<Movie | null>(null);
  const [list, setList] = createSignal<Movie[]>([]);
  const [shape, setShape] = createSignal<Shape>({ kind: "none", why: "start" });
  const own = useMovie();
  const fill = () => {
    setM({ id: "a", title: "set", year: 1, tags: [] });
    const now = m();
    if (now !== null) setM({ ...now, year: 2 });
    setPlain({ ...plain(), year: 3 });
    setPlain(prev => ({ ...prev, title: prev.title + "!" }));
    setM(prev => prev === null ? { id: "b", title: "was null", year: 1, tags: [] } : { ...prev, tags: ["x"] });
    setList([...list(), { id: "c", title: "added", year: 4, tags: [] }]);
    setList(prev => prev.map(x => x.id === "c" ? { ...x, title: "changed" } : x));
    setList(list().concat([{ id: "d", title: "more", year: 5, tags: [] }]));
    setShape({ kind: "one", movie: plain() });
    setShape({ kind: "none", why: "gone" });
    setShape({ kind: "one", movie: { id: "e", title: "inline", year: 6, tags: [], label: (n = 2) => String(n) } });
    own.setMovie({ id: "f", title: "hook", year: 7, tags: [] });
    setPlain({ ...(props.m ?? plain()), year: 8 });
  };
  const shown = () => { const current = shape(); return current.kind === "one" ? current.movie.title + (current.movie.label?.() ?? "") : current.why; };
  const current = () => m()?.title ?? "empty";
  const hooked = () => own.movie()?.title ?? "no hook";
  return <div class={s.col}>
    <button id="fill" class={s.line} onClick={fill}><span>{String(2)}</span></button>
    <Buttons put={setM} change={fn => { setPlain(fn(plain())); }} />
    <span class={s.line}>{plain().title + String(plain().year)}</span>
    <span class={s.line}>{current()}</span>
    <span class={s.line}>{hooked()}</span>
    <span class={s.line}>{shown()}</span>
    <For each={list()} keyed={(x: Movie) => x.id}>{x => <span class={s.line}>{x().title}</span>}</For>
  </div>;
}
