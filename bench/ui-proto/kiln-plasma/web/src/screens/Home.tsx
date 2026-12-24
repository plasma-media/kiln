import { Errored, FocusGroup, For, Loading, Show, VirtualList, createEffect, createMemo, createSignal, logFrame, untrack, useQuery, useTranslation, usePlatform } from "@plasma-media/kiln";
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
    <button id={props.item.id} class={[styles.card, { [styles.cardOpen]: open() }]} onFocus={() => props.onFocusCard(props.item.id)} onClick={() => {}}>
      <div class={[styles.poster, { [styles.posterOpen]: open() }]}>
        <img src={posterUrl()} alt={props.item.title} class={[styles.posterImage, { [styles.posterImageOpen]: open(), [styles.posterImageShown]: loaded() }]} onLoad={() => {
            setLoaded(true);
            if (props.rowIndex === 0) {
              props.onRow0PosterLoaded(props.item.id);
            }
          }} />
        {/* Слой монтируется при фокусе, чтобы фон успел загрузиться, и виден только раскрытым. */}
        <Show when={focused() || open()}>
          <div class={[styles.cardOpenLayer, { [styles.cardOpenLayerShown]: open() }]}>
            <img src={backdropUrl()} alt="" class={styles.cardBackdrop} />
            <div class={styles.cardScrim} />
            <div class={styles.cardCaption}>
              <span class={styles.cardTitleText}>{props.item.title}</span>
              <div class={styles.cardBadge}>
                <div class={styles.badge}>
                  <div class={styles.badgeSource}>
                    <span class={styles.badgeSourceText}>{t("tmdb")}</span>
                  </div>
                  <div class={styles.badgeValue}>
                    <span class={styles.badgeValueText}>{formatRating(props.item.rating)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </Show>
      </div>
    </button>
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
            <Show when={prevBackdrop().length > 0}>
              <img src={prevBackdrop()} alt="" class={styles.heroImageBase} />
            </Show>
            <Show when={focusedItem()} keyed={true}>
              {(item) => (
                <img src={resolveFixtureUrl(baseUrl(), item.backdrop)} alt={item.title} class={styles.heroImage} />
              )}
            </Show>
          </div>

          <div class={styles.scrimLeft} />
          <div class={styles.scrimBottom} />

          <Show when={focusedItem()}>
            {(item) => (
              <div id="hero-text" class={styles.heroText}>
                <h1 class={styles.heroTitle}>{item().title}</h1>
                <div class={styles.heroMeta}>
                  <span class={styles.heroMetaText}>{t("meta", { year: String(item().year) })}</span>
                  <div class={styles.badge}>
                    <div class={styles.badgeSource}>
                      <span class={styles.badgeSourceText}>{t("tmdb")}</span>
                    </div>
                    <div class={styles.badgeValue}>
                      <span class={styles.badgeValueText}>{formatRating(item().rating)}</span>
                    </div>
                  </div>
                </div>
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
            estimatedItemSize={220}
            overscan={1}
            prefetch={1}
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
              </div>
            )}
          </VirtualList>

          <div id="menu" class={styles.menu}>
            <img src="icon:mark" alt="" class={styles.menuMark} />
            <img src="icon:rail-home" alt="" class={[styles.menuIcon, styles.menuIconHome]} />
            <img src="icon:rail-catalog" alt="" class={[styles.menuIcon, styles.menuIconCatalog]} />
            <img src="icon:rail-search" alt="" class={[styles.menuIcon, styles.menuIconSearch]} />
            <img src="icon:rail-favorites" alt="" class={[styles.menuIcon, styles.menuIconFavorites]} />
            <img src="icon:rail-history" alt="" class={[styles.menuIcon, styles.menuIconHistory]} />
            <img src="icon:rail-settings" alt="" class={[styles.menuIcon, styles.menuIconSettings]} />
          </div>
        </Loading>
      </Errored>
    </div>
  );
}
