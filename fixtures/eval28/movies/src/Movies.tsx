import { createMemo, Errored, FocusGroup, Loading, Show, VirtualList, useInfiniteQuery, useTranslation } from "@plasma-media/kiln";
import { loadPage, type Movie, type Page } from "./movies-api";
import styles from "./Movies.module.css";

export function Movies() {
  const { t } = useTranslation("app");
  const query = useInfiniteQuery<Page, number>({
    queryKey: ["movies"],
    initialPageParam: 1,
    queryFn: async (page: number) => await loadPage(page),
    getNextPageParam: (last: Page) => last.next,
    staleTime: 60000,
  });
  const movies = createMemo(() => query().pages.flatMap((page: Page) => page.items));
  const ids = createMemo(() => movies().map((movie: Movie) => movie.id));

  return <div class={styles.screen}>
    <h1 class={styles.title}>{t("title")}</h1>
    <Errored error={query().error} onReset={() => query().refetch()}
      fallback={(message: string, reset: () => void) =>
        <div class={styles.errorBox}>
          <p class={styles.errorMessage}>{message}</p>
          <FocusGroup id="retry-group" targets={["retry"]}>
            <button id="retry" class={styles.retryButton} onClick={reset}>{t("retry")}</button>
          </FocusGroup>
        </div>}>
      <Loading when={query().isLoading} fallback={
        <div class={styles.skeletons}>
          <div class={styles.skeleton} />
          <div class={styles.skeleton} />
          <div class={styles.skeleton} />
        </div>}>
        <FocusGroup id="movie-group" kind="rail" targets={ids()} listId="movies" initialFocus={ids()[0]} />
        <VirtualList id="movies" class={styles.list} items={movies()} keyed={(movie: Movie) => movie.id}
          itemSize={64} overscan={4} prefetch={8}
          onReachEnd={() => {
            const current = query();
            if (current.hasNextPage && !current.isFetchingNextPage) current.fetchNextPage();
          }}
          fallback={<p class={styles.empty}>{t("empty")}</p>}>
          {movie => <button id={movie().id} class={styles.row} aria-label={movie().title}>
            <span class={styles.rowTitle}>{movie().title}</span>
            <span class={styles.rowYear}>{String(movie().year)}</span>
          </button>}
        </VirtualList>
      </Loading>
    </Errored>
    <Show when={query().hasNextPage}>
      <div class={styles.footer}>
        <Show when={query().isFetchingNextPage} fallback={
          <FocusGroup id="footer-group" targets={["more"]}>
            <button id="more" class={styles.moreButton} onClick={() => query().fetchNextPage()}>{t("more")}</button>
          </FocusGroup>}>
          <span class={styles.loadingMore}>{t("loadingMore")}</span>
        </Show>
      </div>
    </Show>
    <Show when={query().status === "success" && !query().hasNextPage}>
      <p class={styles.end}>{t("end")}</p>
    </Show>
  </div>;
}
