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
  useQuery,
  useTranslation,
} from "@plasma-media/kiln-primitives";
import {
  RAIL_ITEMS,
  SKELETON_CARDS,
  SKELETON_ROWS,
  getFocusedItem,
  loadFixture,
  resolveFixtureUrl,
  type FixtureData,
  type FixtureItem,
  type FixtureRow,
  type RailItem,
} from "../data/fixture";
import styles from "./Home.module.css";

export interface HomeProps {
  baseUrl?: string;
  focusRow?: number;
  focusCol?: number;
  menuOpen?: boolean;
  menuIndex?: number;
  onFocusCard?: (itemId: string) => void;
  onFocusRail?: (index: number) => void;
  onRow0PosterLoaded?: (col: number) => void;
  onDataLoaded?: (rowCount: number) => void;
}

interface PosterCardProps {
  baseUrl: string;
  item: FixtureItem;
  rowIndex: number;
  colIndex: number;
  focused: boolean;
  onFocusCard?: (itemId: string) => void;
  onRow0PosterLoaded?: (col: number) => void;
}

function PosterCard(props: PosterCardProps) {
  const [loaded, setLoaded] = createSignal(false);
  const posterUrl = createMemo(() => resolveFixtureUrl(props.baseUrl, props.item.poster));

  return (
    <Button
      id={props.item.id}
      class={[styles.card, { [styles.cardFocused]: props.focused }]}
      onFocus={() => {
        const cb = props.onFocusCard;
        if (cb !== undefined) cb(props.item.id);
      }}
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
            const cb = props.onRow0PosterLoaded;
            if (cb !== undefined) cb(props.colIndex);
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

  createEffect(
    () => rows().length,
    (count) => {
      if (count > 0) {
        const cb = props.onDataLoaded;
        if (cb !== undefined) cb(count);
      }
    },
  );

  const focusedItem = createMemo<FixtureItem | null>(() =>
    getFocusedItem(rows(), props.focusRow ?? 0, props.focusCol ?? 0),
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
                  {(item, colIdx) => (
                    <PosterCard
                      baseUrl={baseUrl()}
                      item={item()}
                      rowIndex={rowIdx()}
                      colIndex={colIdx()}
                      focused={!(props.menuOpen ?? false) && (props.focusRow ?? 0) === rowIdx() && (props.focusCol ?? 0) === colIdx()}
                      onFocusCard={props.onFocusCard}
                      onRow0PosterLoaded={props.onRow0PosterLoaded}
                    />
                  )}
                </VirtualList>
              </Box>
            )}
          </VirtualList>

          <Show
            when={props.menuOpen ?? false}
            fallback={<Box class={styles.railScrim} />}
          >
            <Box class={styles.menuScrim} />
          </Show>

          <FocusGroup id="home-rail" class={[styles.rail, { [styles.railExpanded]: props.menuOpen ?? false }]}>
            <For each={RAIL_ITEMS} keyed={(item: RailItem) => item.id}>
              {(item) => (
                <Button
                  id={"rail-" + String(item().index)}
                  class={[
                    styles.railItem,
                    { [styles.railItemFocused]: (props.menuOpen ?? false) && (props.menuIndex ?? 0) === item().index },
                  ]}
                  onFocus={() => {
                    const cb = props.onFocusRail;
                    if (cb !== undefined) cb(item().index);
                  }}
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
