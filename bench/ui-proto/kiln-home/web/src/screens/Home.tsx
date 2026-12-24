import { Errored, FocusGroup, For, Loading, Show, VirtualList, createEffect, createMemo, createSignal, logFrame, untrack, useQuery, useTranslation } from "@plasma-media/kiln";
import {
  RAIL_ITEMS,
  RAIL_TARGET_IDS,
  SKELETON_CARDS,
  SKELETON_ROWS,
  findItemById,
  loadFixture,
  resolveFixtureUrl,
  rowTargetIds,
  rowZoneId,
  type FixtureData,
  type FixtureItem,
  type FixtureRow,
  type RailItem,
} from "../data/fixture";
import styles from "./Home.module.css";

export interface HomeProps {
  baseUrl?: string;
}

interface PosterCardProps {
  baseUrl: string;
  item: FixtureItem;
  rowIndex: number;
  onFocusCard: (itemId: string) => void;
  onRow0PosterLoaded: (itemId: string) => void;
}

function PosterCard(props: PosterCardProps) {
  const [loaded, setLoaded] = createSignal(false);
  const posterUrl = createMemo(() => resolveFixtureUrl(props.baseUrl, props.item.poster));

  return (
    <button id={props.item.id} class={styles.card} onFocus={() => props.onFocusCard(props.item.id)} onClick={() => {}}>
      <Show when={!loaded()}>
        <div class={styles.shimmer} />
      </Show>
      <img src={posterUrl()} alt={props.item.title} class={styles.posterImage} onLoad={() => {
          setLoaded(true);
          if (props.rowIndex === 0) {
            props.onRow0PosterLoaded(props.item.id);
          }
        }} />
      <div class={styles.captionScrim} />
      <span class={styles.captionText}>{props.item.title}</span>
    </button>
  );
}

export function Home(props: HomeProps) {
  const { t } = useTranslation("home");
  const baseUrl = createMemo(() => props.baseUrl ?? "http://10.0.2.2:8765/");
  const [focusedId, setFocusedId] = createSignal("");
  const [railOpen, setRailOpen] = createSignal(false);
  const [row0LoadedIds, setRow0LoadedIds] = createSignal<string[]>([]);
  const [readyLogged, setReadyLogged] = createSignal(false);
  const [prevBackdrop, setPrevBackdrop] = createSignal("");
  const [lastBackdrop, setLastBackdrop] = createSignal("");
  const [heroLoaded, setHeroLoaded] = createSignal(false);

  const query = useQuery<FixtureData>({
    queryKey: ["fixture", untrack(() => baseUrl())],
    queryFn: async () => await loadFixture(baseUrl()),
    staleTime: 3600000,
    retry: 1,
  });

  const rows = createMemo<FixtureRow[]>(() => {
    const data = query().data;
    return data !== null ? data.rows : [];
  });

  const focusedItem = createMemo<FixtureItem | null>(() =>
    findItemById(rows(), focusedId()),
  );

  const currentBackdrop = createMemo(() => {
    const item = focusedItem();
    return item !== null ? resolveFixtureUrl(baseUrl(), item.backdrop) : "";
  });

  createEffect(
    () => currentBackdrop(),
    (nextUrl) => {
      const prev = lastBackdrop();
      if (nextUrl.length > 0 && nextUrl !== prev) {
        if (prev.length > 0) setPrevBackdrop(prev);
        setLastBackdrop(nextUrl);
      }
    },
  );

  createEffect(
    () => rows().length > 0 && row0LoadedIds().length >= 5 && focusedId() === "r0i0" && !readyLogged(),
    (ready) => {
      if (ready) {
        setReadyLogged(true);
        logFrame("UIPROTO", "READY home");
      }
    },
  );

  function handleFocusCard(itemId: string) {
    setRailOpen(false);
    setFocusedId(itemId);
    logFrame("UIPROTO", "FOCUS " + itemId);
  }

  function handleRow0PosterLoaded(itemId: string) {
    setRow0LoadedIds((prev) => (prev.includes(itemId) ? prev : [...prev, itemId]));
  }

  return (
    <div id="home-root" class={styles.root}>
      <Errored
        error={query().error}
        onReset={() => query().refetch()}
        fallback={(err, reset) => (
          <div id="home-error" class={styles.errorBox}>
            <span class={styles.errorText}>{t("error", { message: err })}</span>
            <button id="home-retry" class={styles.retryButton} onClick={reset}>{t("retry")}</button>
          </div>
        )}
      >
        <Loading
          when={query().isLoading}
          keepPrevious={true}
          fallback={
            <div id="home-skeleton" class={styles.skeletonScreen}>
              <div class={styles.skeletonHero} />
              <div class={styles.skeletonRows}>
                <For each={SKELETON_ROWS} keyed={(r: number) => r}>
                  {() => (
                    <div class={styles.skeletonRow}>
                      <For each={SKELETON_CARDS} keyed={(c: number) => c}>
                        {() => <div class={styles.skeletonCard} />}
                      </For>
                    </div>
                  )}
                </For>
              </div>
            </div>
          }
        >
          <For each={rows()} keyed={(row: FixtureRow) => row.id}>
            {(row, rowIdx) => (
              <FocusGroup
                id={"row-" + row().id}
                class={styles.zoneDecl}
                kind="shelf"
                targets={rowTargetIds(row())}
                left="rail"
                up={rowZoneId(rows(), rowIdx() - 1) ?? undefined}
                down={rowZoneId(rows(), rowIdx() + 1) ?? undefined}
                initialFocus={rowIdx() === 0 ? "r0i0" : undefined}
                listId={"row-" + row().id}
                outerListId="home-rows"
                outerKey={row().id}
              />
            )}
          </For>

          <div id="hero-backdrop" class={styles.heroBackdrop}>
            <Show when={!heroLoaded()}>
              <div class={styles.shimmer} />
            </Show>
            <Show when={prevBackdrop().length > 0}>
              <img src={prevBackdrop()} alt="" class={styles.heroImageBase} />
            </Show>
            <Show when={focusedItem()} keyed={true}>
              {(item) => (
                <img src={resolveFixtureUrl(baseUrl(), item.backdrop)} alt={item.title} class={styles.heroImage} onLoad={() => setHeroLoaded(true)} />
              )}
            </Show>
          </div>

          <div class={styles.scrimLeft} />
          <div class={styles.scrimBottom} />

          <Show when={focusedItem()}>
            {(item) => (
              <div id="hero-text" class={styles.heroText}>
                <h1 class={styles.heroTitle}>{item().title}</h1>
                <span class={styles.heroMeta}>
                  {t("meta", { year: String(item().year), rating: String(item().rating) })}
                </span>
                <span class={styles.heroOverview}>{item().overview}</span>
              </div>
            )}
          </Show>

          <VirtualList
            id="home-rows"
            class={styles.rowsList}
            direction="vertical"
            items={rows()}
            keyed={(row: FixtureRow) => row.id}
            estimatedItemSize={284}
            overscan={1}
            prefetch={2}
          >
            {(row, rowIdx) => (
              <div id={"row-block-" + row().id} class={styles.rowBlock}>
                <span class={styles.rowTitle}>{row().title}</span>
                <VirtualList
                  id={"row-" + row().id}
                  class={styles.rowItems}
                  direction="horizontal"
                  items={row().items}
                  keyed={(item: FixtureItem) => item.id}
                  itemSize={166}
                  overscan={2}
                  prefetch={4}
                >
                  {(item) => (
                    <PosterCard
                      baseUrl={baseUrl()}
                      item={item()}
                      rowIndex={rowIdx()}
                      onFocusCard={handleFocusCard}
                      onRow0PosterLoaded={handleRow0PosterLoaded}
                    />
                  )}
                </VirtualList>
              </div>
            )}
          </VirtualList>

          <Show
            when={railOpen()}
            fallback={<div class={styles.railScrim} />}
          >
            <div class={styles.menuScrim} />
          </Show>

          <FocusGroup
            id="rail"
            class={[styles.rail, { [styles.railExpanded]: railOpen() }]}
            kind="rail"
            targets={RAIL_TARGET_IDS}
            right="row-r0"
          >
            <For each={RAIL_ITEMS} keyed={(item: RailItem) => item.id}>
              {(item) => (
                <button id={"rail-" + String(item().index)} class={styles.railItem} onFocus={() => setRailOpen(true)} onClick={() => {}}>
                  <img src={item().icon} alt={item().id} class={styles.railIcon} />
                </button>
              )}
            </For>
          </FocusGroup>
        </Loading>
      </Errored>
    </div>
  );
}
