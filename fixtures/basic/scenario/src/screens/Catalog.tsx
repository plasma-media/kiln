import { Errored, FocusGroup, Loading, Show, VirtualList, createMemo, createSignal, useBackHandler, useInfiniteQuery, useNavigate, useRouteContext, useTranslation } from "@plasma-media/kiln";
import { fetchCatalogPage, flattenCatalogPages, type CatalogItem, type CatalogPage } from "../data/catalog";
import styles from "./Catalog.module.css";

export interface CatalogProps {
  apiBase?: string;
  onLog?: (event: string, value: string) => void;
}

export function Catalog(props: CatalogProps) {
  const { t } = useTranslation("catalog");
  const navigate = useNavigate();
  const routeCtx = useRouteContext();
  const [focusedId, setFocusedId] = createSignal(routeCtx.focusKey() ?? "");
  const [modalOpen, setModalOpen] = createSignal(false);

  const query = useInfiniteQuery<CatalogPage, number>({
    queryKey: ["catalog", props.apiBase ?? ""],
    initialPageParam: 1,
    queryFn: async (page: number) => await fetchCatalogPage(props.apiBase ?? "http://127.0.0.1:0", page),
    getNextPageParam: (last: CatalogPage) => last.nextPage,
    staleTime: 60000,
    retry: 0,
  });

  const items = createMemo<CatalogItem[]>(() => flattenCatalogPages(query().pages));

  useBackHandler(() => {
    if (modalOpen()) {
      setModalOpen(false);
      return true;
    }
    return false;
  });

  return (
    <div id="catalog-screen" class={styles.page}>
      <div class={styles.header}>
        <h1 id="catalog-title" class={styles.title}>{t("title")}</h1>
        <Show when={focusedId().length > 0}>
          <div id="focus-badge" class={styles.badge}>
            <span>{focusedId()}</span>
          </div>
        </Show>
      </div>
      <Errored
        error={query().error}
        onReset={() => query().refetch()}
        fallback={(err, reset) => (
          <div class={styles.row2} id="catalog-error">
            <span>{t("error.prefix", { message: err })}</span>
            <button id="catalog-retry" class={styles.button} onClick={reset}>{t("retry")}</button>
          </div>
        )}
      >
        <Loading
          when={query().isLoading}
          keepPrevious={true}
          fallback={<span id="catalog-loading">{t("loading")}</span>}
        >
          <FocusGroup id="catalog-group">
            <VirtualList
              id="catalog-row"
              class={styles.row}
              direction="horizontal"
              items={items()}
              keyed={(item: CatalogItem) => item.id}
              contentType={(item: CatalogItem) => item.kind}
              estimatedItemSize={120}
              overscan={2}
              prefetch={2}
              anchorKey={routeCtx.scrollAnchor() ?? undefined}
              onAnchorChange={(key: string, _offset: number) => {
                const log = props.onLog;
                if (log !== undefined) log("anchor", key);
              }}
              onVisibleKeys={(keys: readonly string[]) => {
                const log = props.onLog;
                if (log !== undefined) log("visible", keys.join(","));
              }}
              onReachEnd={() => {
                const log = props.onLog;
                if (log !== undefined) log("reachEnd", String(items().length));
                query().fetchNextPage();
              }}
              fallback={<span id="catalog-empty">{t("empty")}</span>}
            >
              {(item) => (
                <div id={"card-" + item().id} class={[styles.poster, { [styles.expanded]: focusedId() === item().id }]}>
                  <button id={item().id} class={styles.button} onFocus={() => {
                      setFocusedId(item().id);
                      routeCtx.save(item().id, item().id);
                      const log = props.onLog;
                      if (log !== undefined) log("focus", item().id);
                    }} onClick={() => {
                      routeCtx.save(item().id, item().id);
                      navigate({ to: "/details/$id", params: { id: item().id } });
                    }}>{item().title}</button>
                </div>
              )}
            </VirtualList>
          </FocusGroup>
        </Loading>
      </Errored>
      <Show when={modalOpen()}>
        <dialog id="catalog-modal" class={styles.modalBackdrop}>
          <button id="modal-close" class={styles.button} onClick={() => setModalOpen(false)}>{t("details.back")}</button>
        </dialog>
      </Show>
    </div>
  );
}
