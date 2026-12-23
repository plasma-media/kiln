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
  untrack,
  useQuery,
  useTranslation,
  usePlatform,
} from "@plasma-media/kiln";
import {
  SKELETON_CARDS,
  SKELETON_ROWS,
  findItemById,
  formatRating,
  loadFixture,
  resolveFixtureUrl,
  rowTargetIds,
  rowZoneId,
  type FixtureData,
  type FixtureItem,
  type FixtureRow,
} from "../data/fixture";
import styles from "./Home.module.css";

/** Сколько фокус держится на карточке до раскрытия. */
const OPEN_DELAY = 1500;
export interface HomeProps {
  baseUrl?: string;
}

interface PosterCardProps {
  baseUrl: string;
  item: FixtureItem;
  rowIndex: number;
  focusedId: string;
  onFocusCard: (itemId: string) => void;
  onRow0PosterLoaded: (itemId: string) => void;
}

function PosterCard(props: PosterCardProps) {
  const { t } = useTranslation("home");
  const posterUrl = createMemo(() => resolveFixtureUrl(props.baseUrl, props.item.poster));
  const backdropUrl = createMemo(() => resolveFixtureUrl(props.baseUrl, props.item.backdrop));
  const focused = createMemo(() => props.focusedId === props.item.id);
  // Проявление постера: сама картинка появляется сразу, переход описывает экран.
  const [loaded, setLoaded] = createSignal(false);
  const [open, setOpen] = createSignal(false);
  // Сколько раскрытая карточка ждёт после ПОСЛЕДНЕЙ смены фокуса, прежде чем сузиться: прокрутка
  // к новой карточке должна закончиться раньше, иначе сужение сдвигает цель на ходу. Прокрутка —
  // `scroll-behavior: smooth`: в Compose 224 мс, в Chromium около 350 мс (скорость задаёт браузер),
  // отсюда две задержки.
  const collapseDelay = usePlatform() === "android" ? 300 : 450;

  createEffect(() => focused(), (isFocused) => {
    if (!isFocused) return;
    const timer = setTimeout(() => setOpen(true), OPEN_DELAY);
    return () => clearTimeout(timer);
  });

  // Пустая строка — закрывать нечего. Иначе значение меняется с каждым переходом фокуса
  // и перезапускает ожидание; возврат фокуса на карточку отменяет закрытие.
  createEffect(() => (open() && !focused() ? props.focusedId : ""), (movedTo) => {
    if (movedTo.length === 0) return;
    const timer = setTimeout(() => setOpen(false), collapseDelay);
    return () => clearTimeout(timer);
  });

  return (
    <Button
      id={props.item.id}
      class={[styles.card, { [styles.cardOpen]: open() }]}
      onFocus={() => props.onFocusCard(props.item.id)}
      onClick={() => {}}
    >
      <Box class={[styles.poster, { [styles.posterOpen]: open() }]}>
        <Image
          src={posterUrl()}
          alt={props.item.title}
          class={[styles.posterImage, { [styles.posterImageOpen]: open(), [styles.posterImageShown]: loaded() }]}
          onLoad={() => {
            setLoaded(true);
            if (props.rowIndex === 0) {
              props.onRow0PosterLoaded(props.item.id);
            }
          }}
        />
        {/* Слой монтируется при фокусе, чтобы фон успел загрузиться, и виден только раскрытым. */}
        <Show when={focused() || open()}>
          <Box class={[styles.cardOpenLayer, { [styles.cardOpenLayerShown]: open() }]}>
            <Image src={backdropUrl()} alt="" class={styles.cardBackdrop} />
            <Box class={styles.cardScrim} />
            <Box class={styles.cardCaption}>
              <Text class={styles.cardTitleText}>{props.item.title}</Text>
              <Box class={styles.cardBadge}>
                <Box class={styles.badge}>
                  <Box class={styles.badgeSource}>
                    <Text class={styles.badgeSourceText}>{t("tmdb")}</Text>
                  </Box>
                  <Box class={styles.badgeValue}>
                    <Text class={styles.badgeValueText}>{formatRating(props.item.rating)}</Text>
                  </Box>
                </Box>
              </Box>
            </Box>
          </Box>
        </Show>
      </Box>
    </Button>
  );
}

export function Home(props: HomeProps) {
  const { t } = useTranslation("home");
  const baseUrl = createMemo(() => props.baseUrl ?? "http://10.0.2.2:8765/");
  const [focusedId, setFocusedId] = createSignal("");
  const [heroId, setHeroId] = createSignal("");
  const [row0LoadedIds, setRow0LoadedIds] = createSignal<string[]>([]);
  const [readyLogged, setReadyLogged] = createSignal(false);
  const [prevBackdrop, setPrevBackdrop] = createSignal("");
  const [lastBackdrop, setLastBackdrop] = createSignal("");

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
    findItemById(rows(), heroId()),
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
    setFocusedId(itemId);
    logFrame("UIPROTO", "FOCUS " + itemId);
  }

  /**
   * Единственное место смены героя. Первая карточка — сразу; последующие — через 700 мс
   * после фокуса, новый фокус отменяет предыдущий таймер. `heroId()` читается через
   * `untrack`, чтобы эффект не зависел от него (иначе перезапуск на каждую смену героя).
   */
  createEffect(() => focusedId(), (id) => {
    if (id.length === 0) return;
    if (untrack(() => heroId()).length === 0) { setHeroId(id); return; }
    const timer = setTimeout(() => setHeroId(id), 700);
    return () => clearTimeout(timer);
  });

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
            <Show when={prevBackdrop().length > 0}>
              <Image src={prevBackdrop()} alt="" class={styles.heroImageBase} />
            </Show>
            <Show when={focusedItem()} keyed={true}>
              {(item) => (
                <Image
                  src={resolveFixtureUrl(baseUrl(), item.backdrop)}
                  alt={item.title}
                  class={styles.heroImage}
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
                <Box class={styles.heroMeta}>
                  <Text class={styles.heroMetaText}>{t("meta", { year: String(item().year) })}</Text>
                  <Box class={styles.badge}>
                    <Box class={styles.badgeSource}>
                      <Text class={styles.badgeSourceText}>{t("tmdb")}</Text>
                    </Box>
                    <Box class={styles.badgeValue}>
                      <Text class={styles.badgeValueText}>{formatRating(item().rating)}</Text>
                    </Box>
                  </Box>
                </Box>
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
            estimatedItemSize={220}
            overscan={1}
            prefetch={1}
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
                  estimatedItemSize={124}
                  overscan={7}
                  prefetch={7}
                >
                  {(item) => (
                    <PosterCard
                      baseUrl={baseUrl()}
                      item={item()}
                      rowIndex={rowIdx()}
                      focusedId={focusedId()}
                      onFocusCard={handleFocusCard}
                      onRow0PosterLoaded={handleRow0PosterLoaded}
                    />
                  )}
                </VirtualList>
              </Box>
            )}
          </VirtualList>

          <Box id="menu" class={styles.menu}>
            <Image src="icon:mark" alt="" class={styles.menuMark} />
            <Image src="icon:rail-home" alt="" class={[styles.menuIcon, styles.menuIconHome]} />
            <Image src="icon:rail-catalog" alt="" class={[styles.menuIcon, styles.menuIconCatalog]} />
            <Image src="icon:rail-search" alt="" class={[styles.menuIcon, styles.menuIconSearch]} />
            <Image src="icon:rail-favorites" alt="" class={[styles.menuIcon, styles.menuIconFavorites]} />
            <Image src="icon:rail-history" alt="" class={[styles.menuIcon, styles.menuIconHistory]} />
            <Image src="icon:rail-settings" alt="" class={[styles.menuIcon, styles.menuIconSettings]} />
          </Box>
        </Loading>
      </Errored>
    </Box>
  );
}
