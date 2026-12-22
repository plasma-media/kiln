import {
  Box,
  Button,
  Errored,
  FocusGroup,
  For,
  Image,
  Loading,
  Show,
  Text,
  VirtualList,
  createEffect,
  createMemo,
  createSignal,
  logFrame,
  useQuery,
  useTranslation,
} from "@plasma-media/kiln-primitives";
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
    <Button
      id={props.item.id}
      class={styles.card}
      onFocus={() => props.onFocusCard(props.item.id)}
      onClick={() => {}}
    >
      <Show when={!loaded()}>
        <Box class={styles.shimmer} />
      </Show>
      <Image
        src={posterUrl()}
        alt={props.item.title}
        class={styles.posterImage}
        onLoad={() => {
          setLoaded(true);
          if (props.rowIndex === 0) {
            props.onRow0PosterLoaded(props.item.id);
          }
        }}
      />
      <Box class={styles.captionScrim} />
      <Text class={styles.captionText}>{props.item.title}</Text>
    </Button>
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
    queryKey: ["fixture", baseUrl()],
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
    <Box id="home-root" class={styles.root}>
      <Errored
        error={query().error}
        onReset={() => query().refetch()}
        fallback={(err, reset) => (
          <Box id="home-error" class={styles.errorBox}>
            <Text class={styles.errorText}>{t("error", { message: err })}</Text>
            <Button id="home-retry" class={styles.retryButton} title={t("retry")} onClick={reset} />
          </Box>
        )}
      >
        <Loading
          when={query().isLoading}
          keepPrevious={true}
          fallback={
            <Box id="home-skeleton" class={styles.skeletonScreen}>
              <Box class={styles.skeletonHero} />
              <Box class={styles.skeletonRows}>
                <For each={SKELETON_ROWS} keyed={(r: number) => r}>
                  {() => (
                    <Box class={styles.skeletonRow}>
                      <For each={SKELETON_CARDS} keyed={(c: number) => c}>
                        {() => <Box class={styles.skeletonCard} />}
                      </For>
                    </Box>
                  )}
                </For>
              </Box>
            </Box>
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

          <Box id="hero-backdrop" class={styles.heroBackdrop}>
            <Show when={!heroLoaded()}>
              <Box class={styles.shimmer} />
            </Show>
            <Show when={prevBackdrop().length > 0}>
              <Image src={prevBackdrop()} alt="" class={styles.heroImageBase} />
            </Show>
            <Show when={focusedItem()} keyed={true}>
              {(item) => (
                <Image
                  src={resolveFixtureUrl(baseUrl(), item.backdrop)}
                  alt={item.title}
                  class={styles.heroImage}
                  onLoad={() => setHeroLoaded(true)}
                />
              )}
            </Show>
          </Box>

          <Box class={styles.scrimLeft} />
          <Box class={styles.scrimBottom} />

          <Show when={focusedItem()}>
            {(item) => (
              <Box id="hero-text" class={styles.heroText}>
                <Text heading={1} class={styles.heroTitle}>{item().title}</Text>
                <Text class={styles.heroMeta}>
                  {t("meta", { year: String(item().year), rating: String(item().rating) })}
                </Text>
                <Text class={styles.heroOverview}>{item().overview}</Text>
              </Box>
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
              <Box id={"row-block-" + row().id} class={styles.rowBlock}>
                <Text class={styles.rowTitle}>{row().title}</Text>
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
              </Box>
            )}
          </VirtualList>

          <Show
            when={railOpen()}
            fallback={<Box class={styles.railScrim} />}
          >
            <Box class={styles.menuScrim} />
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
                <Button
                  id={"rail-" + String(item().index)}
                  class={styles.railItem}
                  onFocus={() => setRailOpen(true)}
                  onClick={() => {}}
                >
                  <Image src={item().icon} alt={item().id} class={styles.railIcon} />
                </Button>
              )}
            </For>
          </FocusGroup>
        </Loading>
      </Errored>
    </Box>
  );
}
