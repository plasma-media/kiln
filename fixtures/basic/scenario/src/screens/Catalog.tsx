import {
  Box,
  Button,
  Errored,
  FocusGroup,
  Loading,
  Overlay,
  Show,
  Text,
  VirtualList,
  createMemo,
  createSignal,
  useBackHandler,
  useInfiniteQuery,
  useNavigate,
  useRouteContext,
  useTranslation,
} from "@plasma-media/kiln-primitives";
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
    <Box id="catalog-screen" class={styles.page}>
      <Box class={styles.header}>
        <Text id="catalog-title" heading={1} class={styles.title}>{t("title")}</Text>
        <Show when={focusedId().length > 0}>
          <Box id="focus-badge" class={styles.badge}>
            <Text>{focusedId()}</Text>
          </Box>
        </Show>
      </Box>
      <Errored
        error={query().error}
        onReset={() => query().refetch()}
        fallback={(err, reset) => (
          <Box id="catalog-error">
            <Text>{t("error.prefix", { message: err })}</Text>
            <Button id="catalog-retry" class={styles.button} onClick={reset} title={t("retry")} />
          </Box>
        )}
      >
        <Loading
          when={query().isLoading}
          keepPrevious={true}
          fallback={<Text id="catalog-loading">{t("loading")}</Text>}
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
              fallback={<Text id="catalog-empty">{t("empty")}</Text>}
            >
              {(item) => (
                <Box
                  id={"card-" + item().id}
                  class={[styles.poster, { [styles.expanded]: focusedId() === item().id }]}
                >
                  <Button
                    id={item().id}
                    class={styles.button}
                    title={item().title}
                    onFocus={() => {
                      setFocusedId(item().id);
                      routeCtx.save(item().id, item().id);
                      const log = props.onLog;
                      if (log !== undefined) log("focus", item().id);
                    }}
                    onClick={() => {
                      routeCtx.save(item().id, item().id);
                      navigate({ to: "/details/$id", params: { id: item().id } });
                    }}
                  />
                </Box>
              )}
            </VirtualList>
          </FocusGroup>
        </Loading>
      </Errored>
      <Show when={modalOpen()}>
        <Overlay id="catalog-modal" modal={true} class={styles.modalBackdrop}>
          <Button id="modal-close" class={styles.button} title={t("details.back")} onClick={() => setModalOpen(false)} />
        </Overlay>
      </Show>
    </Box>
  );
}
