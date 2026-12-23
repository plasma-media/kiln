import { createEffect, createMemo, createSignal, onCleanup, useInfiniteQuery, useQuery, useTranslation, useTvMode } from "@plasma-media/kiln";
import type { Accessor, Setter, UiInfiniteQueryOptions, UiInfiniteQueryResult, UiQueryOptions, UiQueryResult } from "@plasma-media/kiln";
import { note } from "./log";

export function useCounter(start: number) {
  const [count, setCount] = createSignal(start);
  return { count, add: () => setCount(value => value + 1) };
}

export function useDoubled(start: number) {
  const counter = useCounter(start);
  const doubled = createMemo(() => counter.count() * 2);
  return { count: counter.count, add: counter.add, doubled };
}

export function useLatest<T>(initial: T): [Accessor<T>, (next: T) => void] {
  const [value, setValue] = createSignal(initial);
  return [value, (next: T) => setValue(() => next)];
}

export const useOwned = (name: string) => {
  const [ticks, setTicks] = createSignal(0);
  createEffect(() => ticks(), value => note(name + " effect " + String(value)));
  const id = setInterval(() => setTicks(value => value + 1), 100);
  onCleanup(() => {
    clearInterval(id);
    note(name + " cleanup");
  });
  return ticks;
};

export function titleOptions(id: number): UiQueryOptions<string> {
  return {
    queryKey: ["title", id],
    queryFn: async () => {
      note("load " + String(id));
      return "title " + String(id);
    },
  };
}

export function useTitle(id: number): Accessor<UiQueryResult<string>> {
  return useQuery(titleOptions(id));
}

export function pageOptions(first: number): UiInfiniteQueryOptions<string, number> {
  return {
    queryKey: ["pages", first],
    initialPageParam: first,
    queryFn: async page => "page " + String(page),
    getNextPageParam: (last, pages, page) => pages.length < 2 ? page + 1 : null,
  };
}

export function usePages(): Accessor<UiInfiniteQueryResult<string, number>> {
  return useInfiniteQuery(pageOptions(1));
}

export function useStep(start: number, step: number = 5): [Accessor<number>, Setter<number>, () => void] {
  const [value, setValue] = createSignal(start);
  return [value, setValue, () => setValue(current => current + step)];
}

/** Hooks which read what the application holds. */
export function useHeading() {
  const { t } = useTranslation("common");
  const tv = useTvMode();
  return { heading: () => t("home"), kind: createMemo(() => tv() ? "tv" : "other") };
}

/** A hook with timers alone: called while a component is set up, its timers are the component's. */
export function usePulse(tag: string): void {
  setInterval(() => note(tag), 100);
}

// Options without a single annotation: a function, a literal in a variable, pages.
export function plainOptions(id: number) {
  return { queryKey: ["plain", id], queryFn: async () => "plain " + String(id), staleTime: 1000 };
}

export function plainPages(first: number) {
  return {
    queryKey: ["plain-pages", first],
    initialPageParam: first,
    queryFn: async (page: number) => "plain page " + String(page),
    getNextPageParam: (last: string) => last.length > 0 ? null : 0,
  };
}

/** A hook given a plain value takes it once; what it returns is computed once too. */
export function useStable(name: string) {
  const title = useTitle(name.length);
  return { name: name + "!", upper: () => (title().data ?? "") };
}
