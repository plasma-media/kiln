import { kilnInstantly } from "./scroll-snap.ts";

export interface VirtualListConfig<T> {
  items: readonly T[];
  keyed: (item: T) => string | number;
  contentType?: (item: T) => string;
  direction?: "horizontal" | "vertical";
  itemSize?: number;
  estimatedItemSize?: number;
  overscan?: number;
  viewportSize: number;
  layoutSignature?: string;
}

export interface VirtualWindowItem<T> {
  readonly key: string;
  readonly index: number;
  readonly item: T;
  readonly contentType: string;
  readonly offset: number;
  readonly size: number;
  readonly retained: boolean;
}

export interface VirtualWindowSnapshot<T> {
  readonly duplicateKey: boolean;
  readonly duplicateValue?: string;
  readonly startIndex: number;
  readonly endIndex: number;
  /** The last item in the viewport, without `overscan`; -1 when there is none. */
  readonly lastVisible: number;
  readonly totalSize: number;
  readonly beforeSpacer: number;
  readonly afterSpacer: number;
  readonly scrollOffset: number;
  readonly anchorKey: string | null;
  readonly anchorOffset: number;
  readonly items: readonly VirtualWindowItem<T>[];
  readonly mountedKeys: readonly string[];
}

export interface VirtualFocusRetention {
  activeKey: string | null;
  pendingKey: string | null;
}

/**
 * Pure virtual list window engine shared by DOM VirtualList and parity tests.
 * Supports O(1) fixed-size math, O(log N) measured prefix-sum binary search,
 * key+layoutSignature measurement cache with invalidation, anchor preservation
 * across mutations, bounded focus node retention (1 active + 1 pending),
 * and K201 duplicate key detection.
 */
export class VirtualListEngine<T> {
  private readonly measured = new Map<string, number>();
  private items: readonly T[] = [];
  private keys: string[] = [];
  private keyToIndex = new Map<string, number>();
  private offsets: number[] = [0];
  private keyed: (item: T) => string | number;
  private contentType?: (item: T) => string;
  private itemSize?: number;
  private estimatedItemSize: number;
  private overscan: number;
  private viewportSize: number;
  private layoutSignature: string;
  private gap = 0;
  private scrollOffset = 0;
  private anchorKey: string | null = null;
  private anchorRelativeOffset = 0;
  private shift = 0;
  private duplicateKey = false;
  private duplicateValue?: string;
  private retention: VirtualFocusRetention = { activeKey: null, pendingKey: null };

  constructor(config: VirtualListConfig<T>) {
    this.keyed = config.keyed;
    this.contentType = config.contentType;
    this.itemSize = config.itemSize && config.itemSize > 0 ? config.itemSize : undefined;
    this.estimatedItemSize = config.estimatedItemSize && config.estimatedItemSize > 0 ? config.estimatedItemSize : 100;
    this.overscan = Math.max(0, config.overscan ?? 2);
    this.viewportSize = Math.max(1, config.viewportSize);
    this.layoutSignature = config.layoutSignature ?? `${this.viewportSize}@1`;
    this.setItems(config.items);
  }

  private cacheKey(key: string): string {
    return `${key}\u0000${this.layoutSignature}`;
  }

  private sizeOfKey(key: string): number {
    if (this.itemSize !== undefined) return this.itemSize;
    return this.measured.get(this.cacheKey(key)) ?? this.estimatedItemSize;
  }

  private rebuildOffsets(): void {
    const n = this.keys.length;
    if (this.itemSize !== undefined) {
      this.offsets = [0, n * (this.itemSize + this.gap)];
      return;
    }
    const next = new Array<number>(n + 1);
    next[0] = 0;
    for (let i = 0; i < n; i++) {
      next[i + 1] = next[i] + this.sizeOfKey(this.keys[i]) + this.gap;
    }
    this.offsets = next;
  }

  offsetOf(index: number): number {
    if (index <= 0) return 0;
    if (this.itemSize !== undefined) return index * (this.itemSize + this.gap);
    return this.offsets[Math.min(index, this.keys.length)] ?? 0;
  }

  sizeOf(index: number): number {
    if (index < 0 || index >= this.keys.length) return this.itemSize ?? this.estimatedItemSize;
    return this.sizeOfKey(this.keys[index]);
  }

  totalSize(): number {
    const n = this.keys.length;
    if (n === 0) return 0;
    if (this.itemSize !== undefined) return n * (this.itemSize + this.gap) - this.gap;
    return this.offsets[n] - this.gap;
  }

  /** O(1) for fixed step, O(log N) binary search for measured. */
  findIndexAtOffset(offset: number): number {
    const n = this.keys.length;
    if (n === 0) return 0;
    if (offset <= 0) return 0;
    if (this.itemSize !== undefined) {
      return Math.min(n - 1, Math.floor(offset / (this.itemSize + this.gap)));
    }
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (this.offsets[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  private captureAnchor(): void {
    if (this.keys.length === 0 || this.duplicateKey) {
      this.anchorKey = null;
      this.anchorRelativeOffset = 0;
      return;
    }
    const firstIdx = this.findIndexAtOffset(this.scrollOffset);
    this.anchorKey = this.keys[firstIdx];
    this.anchorRelativeOffset = this.offsetOf(firstIdx) - this.scrollOffset;
  }

  setItems(nextItems: readonly T[]): void {
    const prevAnchorKey = this.anchorKey;
    const prevAnchorRel = this.anchorRelativeOffset;
    const prevAnchorIndex = prevAnchorKey !== null ? (this.keyToIndex.get(prevAnchorKey) ?? -1) : -1;

    const nextKeys: string[] = [];
    const nextIndex = new Map<string, number>();
    let dup: string | undefined;
    for (let i = 0; i < nextItems.length; i++) {
      const key = String(this.keyed(nextItems[i]));
      if (nextIndex.has(key)) {
        dup = key;
        break;
      }
      nextIndex.set(key, i);
      nextKeys.push(key);
    }

    if (dup !== undefined) {
      this.duplicateKey = true;
      this.duplicateValue = dup;
      this.items = [];
      this.keys = [];
      this.keyToIndex = new Map();
      this.offsets = [0];
      console.error(`K201: duplicate list key "${dup}"`);
      return;
    }

    this.duplicateKey = false;
    this.duplicateValue = undefined;
    this.items = nextItems;
    this.keys = nextKeys;
    this.keyToIndex = nextIndex;
    this.rebuildOffsets();

    if (prevAnchorKey !== null && nextKeys.length > 0) {
      const relocated = nextIndex.get(prevAnchorKey);
      if (relocated !== undefined) {
        const targetOffset = this.offsetOf(relocated) - prevAnchorRel;
        const maxScroll = Math.max(0, this.totalSize() - this.viewportSize);
        this.scrollOffset = Math.max(0, Math.min(maxScroll, targetOffset));
      } else if (prevAnchorIndex >= 0) {
        const fallbackIdx = Math.min(prevAnchorIndex, nextKeys.length - 1);
        const maxScroll = Math.max(0, this.totalSize() - this.viewportSize);
        this.scrollOffset = Math.max(0, Math.min(maxScroll, this.offsetOf(fallbackIdx)));
      }
    } else if (nextKeys.length === 0) {
      this.scrollOffset = 0;
    }
    this.captureAnchor();
  }

  setScrollOffset(offset: number): void {
    const maxScroll = Math.max(0, this.totalSize() - this.viewportSize);
    this.scrollOffset = Math.max(0, Math.min(maxScroll, offset));
    this.captureAnchor();
  }

  scrollToKey(key: string, alignOffset = 0): number | null {
    const idx = this.keyToIndex.get(key);
    if (idx === undefined) return null;
    const target = Math.max(0, this.offsetOf(idx) - alignOffset);
    this.setScrollOffset(target);
    this.anchorKey = key;
    this.anchorRelativeOffset = this.offsetOf(idx) - this.scrollOffset;
    return this.scrollOffset;
  }

  /**
   * Measure a single item by key. Updates offsets and compensates scrollOffset
   * when an item before the anchor changes size (e.g. expanding poster in a scrolled row).
   */
  measure(key: string, size: number): boolean {
    if (this.itemSize !== undefined || !Number.isFinite(size) || size <= 0) return false;
    const ck = this.cacheKey(key);
    const prev = this.measured.get(ck) ?? this.estimatedItemSize;
    if (Math.abs(prev - size) < 0.01) return false;

    const anchorKeyBefore = this.anchorKey;
    const anchorRelBefore = this.anchorRelativeOffset;
    this.measured.set(ck, size);
    this.rebuildOffsets();
    this.shift = 0;

    if (anchorKeyBefore !== null) {
      const anchorIdx = this.keyToIndex.get(anchorKeyBefore);
      const measuredIdx = this.keyToIndex.get(key);
      if (anchorIdx !== undefined && measuredIdx !== undefined && measuredIdx < anchorIdx) {
        this.shift = size - prev;
        const nextScroll = Math.max(0, this.offsetOf(anchorIdx) - anchorRelBefore);
        const maxScroll = Math.max(0, this.totalSize() - this.viewportSize);
        this.scrollOffset = Math.max(0, Math.min(maxScroll, nextScroll));
      }
    }
    this.captureAnchor();
    return true;
  }

  /**
   * How far the last measurement moved the content before the anchor. Only this is written to the
   * DOM: the position of the engine knows neither paddings nor gaps, and the browser clamps itself.
   */
  anchorShift(): number {
    return this.shift;
  }

  /** The computed `column-gap` or `row-gap` of the list, along it. */
  setGap(gap: number): void {
    const next = gap > 0 ? gap : 0;
    if (next === this.gap) return;
    const index = this.anchorKey === null ? undefined : this.keyToIndex.get(this.anchorKey);
    const relative = this.anchorRelativeOffset;
    this.gap = next;
    this.rebuildOffsets();
    if (index !== undefined) {
      const maxScroll = Math.max(0, this.totalSize() - this.viewportSize);
      this.scrollOffset = Math.max(0, Math.min(maxScroll, this.offsetOf(index) - relative));
    }
    this.captureAnchor();
  }

  /** Invalidate cached measurements when viewport size or font scale changes. */
  setViewport(viewportSize: number, layoutSignature?: string): void {
    const nextViewport = Math.max(1, viewportSize);
    const nextSig = layoutSignature ?? `${nextViewport}@1`;
    const sigChanged = nextSig !== this.layoutSignature;
    const prevAnchorKey = this.anchorKey;
    const prevAnchorRel = this.anchorRelativeOffset;
    this.viewportSize = nextViewport;
    if (sigChanged) {
      this.layoutSignature = nextSig;
      // Drop entries belonging to stale layout signatures.
      for (const cacheEntry of this.measured.keys()) {
        if (!cacheEntry.endsWith(`\u0000${nextSig}`)) this.measured.delete(cacheEntry);
      }
      this.rebuildOffsets();
      if (prevAnchorKey !== null) {
        const idx = this.keyToIndex.get(prevAnchorKey);
        if (idx !== undefined) {
          const maxScroll = Math.max(0, this.totalSize() - this.viewportSize);
          this.scrollOffset = Math.max(0, Math.min(maxScroll, this.offsetOf(idx) - prevAnchorRel));
        }
      }
    }
    this.captureAnchor();
  }

  /** Bounded focus retention: at most 1 active target and 1 pending request per zone. */
  setFocusRetention(activeKey: string | null, pendingKey: string | null = this.retention.pendingKey): void {
    this.retention = { activeKey, pendingKey };
  }

  getMeasuredCount(): number {
    return this.measured.size;
  }

  snapshot(): VirtualWindowSnapshot<T> {
    if (this.duplicateKey) {
      return {
        duplicateKey: true,
        duplicateValue: this.duplicateValue,
        startIndex: 0,
        endIndex: -1,
        lastVisible: -1,
        totalSize: 0,
        beforeSpacer: 0,
        afterSpacer: 0,
        scrollOffset: 0,
        anchorKey: null,
        anchorOffset: 0,
        items: [],
        mountedKeys: [],
      };
    }
    const n = this.keys.length;
    if (n === 0) {
      return {
        duplicateKey: false,
        startIndex: 0,
        endIndex: -1,
        lastVisible: -1,
        totalSize: 0,
        beforeSpacer: 0,
        afterSpacer: 0,
        scrollOffset: 0,
        anchorKey: null,
        anchorOffset: 0,
        items: [],
        mountedKeys: [],
      };
    }

    const firstVisible = this.findIndexAtOffset(this.scrollOffset);
    const lastVisible = this.findIndexAtOffset(this.scrollOffset + this.viewportSize - 1);
    const startIndex = Math.max(0, firstVisible - this.overscan);
    const endIndex = Math.min(n - 1, lastVisible + this.overscan);

    const retainedIndices = new Set<number>();
    for (const retainedKey of [this.retention.activeKey, this.retention.pendingKey]) {
      if (retainedKey === null) continue;
      const idx = this.keyToIndex.get(retainedKey);
      if (idx !== undefined && (idx < startIndex || idx > endIndex)) {
        retainedIndices.add(idx);
      }
    }

    const windowItems: VirtualWindowItem<T>[] = [];
    const addIndex = (index: number, retained: boolean) => {
      const key = this.keys[index];
      const item = this.items[index];
      windowItems.push({
        key,
        index,
        item,
        contentType: this.contentType ? this.contentType(item) : "default",
        offset: this.offsetOf(index),
        size: this.sizeOf(index),
        retained,
      });
    };

    const retainedBefore = [...retainedIndices].filter(i => i < startIndex).sort((a, b) => a - b);
    const retainedAfter = [...retainedIndices].filter(i => i > endIndex).sort((a, b) => a - b);
    for (const idx of retainedBefore) addIndex(idx, true);
    for (let i = startIndex; i <= endIndex; i++) addIndex(i, false);
    for (const idx of retainedAfter) addIndex(idx, true);

    const total = this.totalSize();
    // Each spacer is a flex child, so the browser puts one gap between it and the items.
    const beforeSpacer = Math.max(0, this.offsetOf(startIndex) - this.gap);
    const afterEnd = this.offsetOf(endIndex) + this.sizeOf(endIndex);
    const afterSpacer = Math.max(0, total - afterEnd - this.gap);

    return {
      duplicateKey: false,
      startIndex,
      endIndex,
      lastVisible,
      totalSize: total,
      beforeSpacer,
      afterSpacer,
      scrollOffset: this.scrollOffset,
      anchorKey: this.anchorKey,
      anchorOffset: Math.round(this.anchorRelativeOffset),
      items: windowItems,
      mountedKeys: windowItems.map(entry => entry.key),
    };
  }
}

/**
 * Two-stage Back restoration into a nested virtual row:
 * 1) materialize the outer row in the vertical column,
 * 2) materialize the card in the horizontal row,
 * 3) return the target key to focus.
 */
export function restoreVirtualRowBack<R, I>(
  outer: VirtualListEngine<R>,
  rowKey: string,
  inner: VirtualListEngine<I>,
  itemKey: string,
): { rowRestored: boolean; itemRestored: boolean; targetKey: string | null } {
  const rowOffset = outer.scrollToKey(rowKey);
  if (rowOffset === null) return { rowRestored: false, itemRestored: false, targetKey: null };
  const itemOffset = inner.scrollToKey(itemKey);
  if (itemOffset === null) {
    const snap = inner.snapshot();
    const fallback = snap.mountedKeys[0] ?? null;
    return { rowRestored: true, itemRestored: false, targetKey: fallback };
  }
  inner.setFocusRetention(itemKey, itemKey);
  return { rowRestored: true, itemRestored: true, targetKey: itemKey };
}

export interface DomVirtualListHandle {
  scrollToKey(key: string): boolean;
  /**
   * Puts the item focus is moving to into the document and leaves the scroll position alone: the focus
   * then brings it into view from the side it is on. `settle` follows the position again.
   */
  revealKey(key: string): boolean;
  settle(): void;
  focusKey(key: string): string | null;
  getKeys(): readonly string[];
}

export interface DomNestedFocusTarget {
  readonly outerListId: string;
  readonly rowKey: string;
  readonly innerListId: string;
  readonly itemKey: string;
}

const domVirtualLists = new Map<string, DomVirtualListHandle>();
const domNestedFocusByRoute = new Map<string, DomNestedFocusTarget>();

export function registerDomVirtualList(id: string, handle: DomVirtualListHandle): () => void {
  domVirtualLists.set(id, handle);
  return () => {
    if (domVirtualLists.get(id) === handle) domVirtualLists.delete(id);
  };
}

export function getDomVirtualList(id: string): DomVirtualListHandle | undefined {
  return domVirtualLists.get(id);
}

export function recordDomNestedFocus(routeId: string, target: DomNestedFocusTarget): void {
  domNestedFocusByRoute.set(routeId, target);
}

export function getDomNestedFocus(routeId: string): DomNestedFocusTarget | undefined {
  return domNestedFocusByRoute.get(routeId);
}

export function clearDomNestedFocus(routeId?: string): void {
  if (routeId === undefined) domNestedFocusByRoute.clear();
  else domNestedFocusByRoute.delete(routeId);
}

function waitNextFrame(): Promise<void> {
  if (typeof requestAnimationFrame === "function") {
    return new Promise(resolve => requestAnimationFrame(() => resolve()));
  }
  return Promise.resolve();
}

/**
 * Live DOM two-stage Back restoration for nested virtual lists:
 * 1) materialize outer row in vertical list,
 * 2) wait for inner list to mount, materialize + physically focus inner item (or nearest focusable neighbor).
 */
export async function restoreDomVirtualRowBack(
  outerListId: string,
  rowKey: string,
  innerListId: string,
  itemKey: string,
): Promise<{ rowRestored: boolean; itemRestored: boolean; focusedKey: string | null }> {
  let outer = domVirtualLists.get(outerListId);
  if (!outer) {
    await Promise.resolve();
    outer = domVirtualLists.get(outerListId);
    if (!outer) {
      await waitNextFrame();
      outer = domVirtualLists.get(outerListId);
    }
  }
  if (!outer || !outer.scrollToKey(rowKey)) {
    return { rowRestored: false, itemRestored: false, focusedKey: null };
  }
  await Promise.resolve();
  if (!domVirtualLists.has(innerListId)) {
    await waitNextFrame();
  }
  const inner = domVirtualLists.get(innerListId);
  if (!inner) {
    return { rowRestored: true, itemRestored: false, focusedKey: null };
  }
  const scrolled = inner.scrollToKey(itemKey);
  await Promise.resolve();
  if (scrolled) {
    let focused = kilnInstantly(() => inner.focusKey(itemKey));
    if (focused === null) {
      await waitNextFrame();
      focused = kilnInstantly(() => inner.focusKey(itemKey));
    }
    if (focused !== null) {
      return { rowRestored: true, itemRestored: true, focusedKey: focused };
    }
  }
  // Target item is missing or unfocusable (e.g. disabled): try nearest focusable neighbor.
  const keys = inner.getKeys();
  const targetIdx = keys.indexOf(itemKey);
  const ordered = targetIdx >= 0
    ? keys.filter(k => k !== itemKey).sort((a, b) => Math.abs(keys.indexOf(a) - targetIdx) - Math.abs(keys.indexOf(b) - targetIdx))
    : [...keys];
  for (const candidate of ordered) {
    const focused = kilnInstantly(() => inner.focusKey(candidate));
    if (focused !== null) {
      return { rowRestored: true, itemRestored: false, focusedKey: focused };
    }
  }
  return { rowRestored: true, itemRestored: false, focusedKey: null };
}
