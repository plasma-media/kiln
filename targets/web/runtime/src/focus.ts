export type Direction = "left" | "right" | "up" | "down";
export type Modality = "dpad" | "pointer" | "touch";
export type Rect = readonly [number, number, number, number];

export function focusId(...parts: [string, string, string, string]): string {
  if (parts.some(part => !part || part.includes("/"))) throw new Error("Invalid focus ID");
  return parts.join("/");
}

export interface FocusGroup {
  route: string;
  scope: string;
  kind: "shelf" | "grid" | "rail" | "modal" | "anchor" | "spatial";
  targets: readonly string[];
  edges: Partial<Record<Direction, string>>;
  entry?: string;
  fallback?: string;
  rtl?: boolean;
}

export interface FocusTarget {
  id: string;
  zone: string;
  rect: Rect;
  disabled?: boolean;
  leaving?: boolean;
  hidden?: boolean;
  activatable?: boolean;
}

/**
 * A rectangle as an arrow sees it: `near` and `far` grow in the direction of the arrow, `low` and
 * `high` lie across it. One set of comparisons then serves the four directions.
 */
function seen([left, top, width, height]: Rect, direction: Direction) {
  const horizontal = direction === "left" || direction === "right";
  const back = direction === "left" || direction === "up";
  const start = horizontal ? left : top;
  const end = start + (horizontal ? width : height);
  const low = horizontal ? top : left;
  return { near: back ? -end : start, far: back ? -start : end, low, high: low + (horizontal ? height : width) };
}

/**
 * The target which an arrow of a spatial group goes to, as `FocusFinder` of Android chooses it
 * (`docs/guide/reference/focus.md`): the first of `candidates` which none that follows it beats.
 */
function aim(source: Rect, direction: Direction, candidates: readonly (readonly [string, Rect])[]): string | undefined {
  const from = seen(source, direction);
  const vertical = direction === "up" || direction === "down";
  type Seen = typeof from;
  // The candidate reaches further than the source, and begins further or behind its far edge.
  const ahead = (to: Seen) => (from.near < to.near || from.far <= to.near) && from.far < to.far;
  const inBeam = (to: Seen) => to.high > from.low && to.low < from.high;
  const gap = (to: Seen) => Math.max(0, to.near - from.far);
  // `a` is in the row (or column) of the source and `b` is not, and that decides. Up and down:
  // unless `b` lies wholly ahead and ends before `a` begins.
  const beamBeats = (a: Seen, b: Seen) => inBeam(a) && !inBeam(b)
    && (!vertical || from.far > b.near || gap(a) < Math.max(1, b.far - from.far));
  const score = (to: Seen) => 13 * gap(to) ** 2 + ((to.low + to.high - from.low - from.high) / 2) ** 2;
  let best: { id: string; to: Seen } | undefined;
  for (const [id, rect] of candidates) {
    const to = seen(rect, direction);
    if (!ahead(to)) continue;
    if (!best || beamBeats(to, best.to) || !beamBeats(best.to, to) && score(to) < score(best.to)) best = { id, to };
  }
  return best?.id;
}

export interface FocusRequest {
  target: string;
  epoch: number;
  revision: number;
  generation: number;
}

interface Position {
  id: string;
  index: number;
}

export interface FocusHost {
  request(id: string): void;
  clear(): void;
  materialize?(request: FocusRequest, index: number): void | (() => void);
  changed?(): void;
  activate?(id: string, long: boolean): void;
  /** Whether holding this target has an action of its own, as `onContextMenu` gives. */
  holds?(id: string): boolean;
}

export class FocusController {
  route: string;
  scope: string | null = "page";
  modality: Modality = "dpad";
  focus: string | null = null;
  private waiting: FocusRequest | null = null;
  private waitingPosition: Position | null = null;
  private stopMaterialization: (() => void) | undefined;
  private explicitVisible: string | null = null;
  hover: string | null = null;
  active: string | null = null;
  scrollAnchor: string | null = null;
  column = 0;
  epoch = 1;
  revision = 0;
  readonly rows = new Map<string, readonly string[]>();
  readonly memory = new Map<string, Position>();
  private readonly targets: Map<string, FocusTarget>;
  private readonly mounted = new Set<string>();
  private readonly layers: { scope: string | null; opener: Position | null }[] = [];
  private readonly anchors = new Map<string, Position>();
  private readonly content = new Map<string, Position>();
  private generation = 0;
  private direction: Direction | null = null;
  /** Where the focus was when the element under it went away, until something takes it again. */
  private released: Position | null = null;
  private pressSource: Modality | null = null;
  private okHeld = false;
  /** The press has given its long action: its release gives nothing. */
  private held = false;

  readonly groups: Record<string, FocusGroup>;
  private readonly host: FocusHost;

  constructor(groups: Readonly<Record<string, FocusGroup>>, targets: readonly FocusTarget[],
    route: string, host: FocusHost) {
    this.groups = groups;
    this.host = host;
    this.route = route;
    this.targets = new Map();
    for (const target of targets) {
      if (this.targets.has(target.id)) throw new Error(`KFOC0001: ${target.id}`);
      this.targets.set(target.id, target);
    }
    for (const [zone, group] of Object.entries(groups)) this.rows.set(zone, group.targets);
  }

  private get scopeKey() { return JSON.stringify([this.route, this.scope]); }
  get pending() { return this.waiting; }
  get dpadAnchor() { return this.anchors.get(this.scopeKey)?.id ?? null; }
  get focusVisible() {
    return this.focus !== null && (this.modality === "dpad" || this.explicitVisible === this.focus)
      && this.usable(this.focus, true)
      && this.group(this.focus)?.kind !== "anchor";
  }

  private group(id: string) {
    const target = this.targets.get(id);
    return target && this.groups[target.zone];
  }

  usable(id: string, live = false): boolean {
    const target = this.targets.get(id);
    if (!target || target.disabled || target.leaving || target.hidden) return false;
    const group = this.groups[target.zone];
    return group.route === this.route && group.scope === this.scope
      && this.rows.get(target.zone)?.includes(id) === true && (!live || this.mounted.has(id));
  }

  isLeaving(id: string): boolean {
    return Boolean(this.targets.get(id)?.leaving);
  }

  mount(id: string): () => void {
    if (this.mounted.has(id)) throw new Error(`KFOC0001: ${id}`);
    if (!this.targets.has(id)) throw new Error(`Unknown focus target: ${id}`);
    this.mounted.add(id);
    return () => {
      if (!this.mounted.delete(id)) return;
      if (this.active === id) this.cancelPress();
      if (this.focus === id) this.confirm(null);
    };
  }

  position(id: string | null): Position | null {
    if (!id) return null;
    const zone = this.targets.get(id)?.zone;
    return zone ? { id, index: Math.max(0, this.rows.get(zone)?.indexOf(id) ?? 0) } : null;
  }

  private atIndex(ids: readonly string[], index: number): string | undefined {
    if (!ids.length) return;
    const clamped = Math.min(Math.max(index, 0), ids.length - 1);
    return ids.filter(id => this.usable(id)).sort((a, b) =>
      Math.abs(ids.indexOf(a) - clamped) - Math.abs(ids.indexOf(b) - clamped)
      || ids.indexOf(a) - ids.indexOf(b))[0];
  }

  private enter(zone: string, index?: number, from?: string): string | undefined {
    const group = this.groups[zone];
    const ids = this.rows.get(zone) ?? [];
    if (!group || group.kind === "anchor") return;
    if (group.kind === "grid" && index !== undefined) return this.atIndex(ids, index);
    const memory = this.memory.get(zone);
    if (group.kind === "shelf" && memory) return this.resolve(memory);
    if (group.entry && this.usable(group.entry)) return group.entry;
    const origin = from && this.targets.get(from);
    if (group.kind === "spatial" && origin) {
      const center = (rect: Rect) => rect[0] + rect[2] / 2;
      return ids.filter(id => this.usable(id)).sort((a, b) =>
        Math.abs(center(this.targets.get(a)!.rect) - center(origin.rect)) -
        Math.abs(center(this.targets.get(b)!.rect) - center(origin.rect)))[0];
    }
    return ids.find(id => this.usable(id));
  }

  resolve(position: Position | null): string | undefined {
    if (!position) return;
    if (this.usable(position.id)) return position.id;
    const zone = this.targets.get(position.id)?.zone;
    if (!zone) return;
    const fallback = this.groups[zone].fallback;
    return this.atIndex(this.rows.get(zone) ?? [], position.index)
      ?? (fallback && this.usable(fallback) ? fallback : undefined);
  }

  private first(anchor: boolean) {
    return [...this.rows.values()].flat().find(id =>
      (this.group(id)?.kind === "anchor") === anchor && this.usable(id, anchor));
  }

  private firstContent() {
    return [...this.rows.values()].flat().find(id => {
      const kind = this.group(id)?.kind;
      return kind !== "anchor" && kind !== "rail" && this.usable(id, false);
    });
  }

  showFocus(id: string | null): void {
    this.explicitVisible = id === this.focus ? id : null;
    this.host.changed?.();
  }

  private wait(position: Position | null): FocusRequest | null {
    const stop = this.stopMaterialization;
    this.stopMaterialization = undefined;
    this.waitingPosition = position;
    this.waiting = position ? {
      target: position.id, epoch: this.epoch, revision: this.revision, generation: ++this.generation,
    } : null;
    stop?.();
    return this.waiting;
  }

  request(id: string | undefined, rescue = false): void {
    id = id && this.usable(id) ? id : this.first(false) ?? this.first(true);
    if (!id) {
      this.wait(null);
      this.apply(undefined);
      return;
    }
    if (this.usable(id, true)) {
      this.wait(null);
      this.apply(id);
      if (this.focus === id) return;
    }
    const position = this.position(id)!;
    const pending = this.wait(position)!;
    if (rescue && (!this.focus || !this.usable(this.focus, true))) this.apply(this.first(true));
    const stop = this.host.materialize?.(pending, position.index);
    if (typeof stop === "function") {
      if (pending === this.waiting) this.stopMaterialization = stop;
      else stop();
    }
    this.host.changed?.();
  }

  placed(request: FocusRequest): boolean {
    const pending = this.pending;
    if (!pending || pending.target !== request.target || pending.epoch !== request.epoch
      || pending.revision !== request.revision || pending.generation !== request.generation
      || !this.usable(request.target, true)) return false;
    this.request(request.target);
    return true;
  }

  private apply(id: string | undefined) {
    if (id && id === this.focus) this.confirm(id);
    else if (id) this.host.request(id);
    else this.host.clear();
    this.host.changed?.();
  }

  confirm(id: string | null): void {
    if (id && !this.usable(id, true)) return;
    if (id) this.released = null;
    else if (this.focus) this.released = this.position(this.focus);
    if (this.focus !== id) {
      this.cancelPress();
      this.explicitVisible = null;
    }
    this.focus = id;
    if (id === this.pending?.target) this.wait(null);
    if (id && this.modality === "dpad" && this.group(id)?.kind !== "anchor") {
      const position = this.position(id)!;
      const zone = this.targets.get(id)!.zone;
      this.column = position.index;
      this.memory.set(zone, position);
      this.anchors.set(this.scopeKey, position);
      this.scrollAnchor = id;
      if (this.groups[zone].kind !== "rail") this.content.set(this.scopeKey, position);
    }
    this.host.changed?.();
  }

  private navigateFrom(id: string, direction: Direction): string | undefined {
    const target = this.targets.get(id)!;
    const group = this.groups[target.zone];
    const ids = this.rows.get(target.zone) ?? [];
    const index = ids.indexOf(id);
    const horizontal = direction === "left" || direction === "right";
    if (group.kind === "spatial") {
      const next = aim(target.rect, direction, ids.filter(candidate => candidate !== id && this.usable(candidate))
        .map(candidate => [candidate, this.targets.get(candidate)!.rect] as const));
      if (next) return next;
    } else if ((group.kind === "rail") !== horizontal) {
      const forward = direction === "down" || (horizontal && (direction === "right") !== !!group.rtl);
      const step = forward ? 1 : -1;
      for (let i = index + step; i >= 0 && i < ids.length; i += step) {
        if (this.usable(ids[i])) return ids[i];
      }
    }
    let edge = group.edges[direction];
    const visited = new Set<string>([target.zone]);
    while (edge && !visited.has(edge)) {
      visited.add(edge);
      const destination = this.groups[edge];
      if (!destination || destination.route !== this.route || destination.scope !== this.scope) return;
      if (group.kind === "rail" && direction === "right") {
        const restored = this.resolve(this.content.get(this.scopeKey) ?? null);
        if (restored) return restored;
      }
      const entered = this.enter(edge, index, id);
      if (entered) return entered;
      edge = destination.edges[direction];
    }
    return;
  }

  arrow(direction: Direction, repeat = false): void {
    this.dropHold();
    const wasSpatial = this.modality === "dpad";
    this.setModality("dpad");
    const anchor = this.dpadAnchor;
    const from = this.pending?.target ?? (!wasSpatial && anchor && this.usable(anchor) ? anchor : this.focus);
    const changedDirection = this.direction !== direction;
    this.direction = direction;
    const next = from && this.usable(from) && this.group(from)?.kind !== "anchor"
      ? this.navigateFrom(from, direction) : this.first(false);
    if (next) this.request(next);
    else if (this.pending && !changedDirection && repeat) this.request(this.pending.target);
    else if (changedDirection) {
      this.wait(null);
      if (this.focus && this.usable(this.focus, true)) this.confirm(this.focus);
    }
    this.host.changed?.();
  }

  arrowUp(direction: Direction) {
    if (this.direction === direction) this.direction = null;
  }

  setModality(modality: Modality) {
    if (modality === this.modality) return;
    this.modality = modality;
    this.cancelPress();
    if (modality !== "pointer") this.hover = null;
    if (modality !== "dpad") this.wait(null);
    this.host.changed?.();
  }

  pointerMove(id: string | null) {
    this.setModality("pointer");
    this.hover = id && this.usable(id, true) ? id : null;
    this.host.changed?.();
  }

  press(id: string | null, source: Modality) {
    this.setModality(source);
    this.active = id && this.usable(id, true) && this.group(id)?.kind !== "anchor"
      && this.targets.get(id)?.activatable !== false ? id : null;
    this.pressSource = this.active ? source : null;
    this.held = false;
    this.host.changed?.();
  }

  release(id: string | null, source: Modality) {
    const deliver = !this.held && id !== null && id === this.active && source === this.pressSource && this.usable(id, true);
    if (source === this.pressSource) this.cancelPress();
    if (deliver) this.host.activate?.(id, false);
    this.host.changed?.();
  }

  /**
   * The hold time of the press has passed (the host measures it): the long action, once. The press
   * stays until the release, which then gives nothing. A mouse button is not held: it has the right one.
   */
  hold() {
    const id = this.active;
    if (this.held || !id || this.pressSource === "pointer" || !this.host.holds?.(id) || !this.usable(id, true)) return;
    this.held = true;
    this.host.activate?.(id, true);
    this.host.changed?.();
  }

  /** An arrow or Back ends a press which could be held; any other press is not touched. */
  dropHold() {
    if (this.active && this.host.holds?.(this.active)) this.cancelPress();
  }

  cancelPress() {
    this.held = false;
    this.active = null;
    this.pressSource = null;
  }

  resetInput() {
    this.okHeld = false;
    this.direction = null;
    this.cancelPress();
    this.host.changed?.();
  }

  okDown(repeat = false, long = false) {
    if (this.okHeld || repeat) {
      const id = this.active;
      if (long && this.okHeld && id && this.pressSource === "dpad" && this.usable(id, true)) {
        this.cancelPress();
        this.host.activate?.(id, true);
        this.host.changed?.();
      }
      return;
    }
    this.okHeld = true;
    this.press(this.focus, "dpad");
  }

  okUp() {
    if (!this.okHeld) return;
    this.okHeld = false;
    this.release(this.focus, "dpad");
  }

  open(scope: string, entry?: string) {
    this.layers.push({ scope: this.scope, opener: this.position(this.focus ?? this.dpadAnchor) });
    this.scope = scope;
    this.cancelPress();
    this.request(entry, true);
  }

  back(system?: () => boolean, layer?: () => boolean, screen?: () => boolean, history?: () => boolean): boolean {
    this.dropHold();
    if (system?.()) return true;
    if (this.layers.length) {
      if (layer?.()) return true;
      const closed = this.layers.pop()!;
      this.scope = closed.scope;
      this.cancelPress();
      this.request(this.resolve(closed.opener), true);
      return true;
    }
    return screen?.() || history?.() || false;
  }

  switchRoute(route: string, entry: string | undefined, modality: Modality = this.modality) {
    this.route = route;
    this.scope = "page";
    this.layers.length = 0;
    this.epoch++;
    this.generation = 0;
    this.direction = null;
    this.hover = null;
    this.modality = modality;
    this.cancelPress();
    this.column = this.position(entry ?? null)?.index ?? 0;
    this.request(entry, true);
  }

  exit() {
    this.scope = null;
    this.wait(null);
    this.apply(undefined);
  }

  publish(rows: Readonly<Record<string, readonly string[]>>, revision: number, loading = false) {
    if (revision < this.revision) return;
    const old = this.waitingPosition ?? this.position(this.focus);
    this.revision = revision;
    for (const [zone, ids] of Object.entries(rows)) this.rows.set(zone, ids);
    if (this.active && !this.usable(this.active, true)) this.cancelPress();
    const target = old?.id;
    const anchored = target ? this.group(target)?.kind === "anchor" : false;
    if (target && loading && !this.usable(target)) {
      this.wait(old);
      if (!this.focus || !this.usable(this.focus, true)) this.apply(this.first(true));
      this.host.changed?.();
    } else if (anchored && !loading) {
      const next = this.firstContent();
      if (next) this.request(next, true);
      else this.host.changed?.();
    } else if (old && (this.pending || !this.usable(old.id, true))) {
      this.request(this.resolve(old), true);
    } else this.host.changed?.();
  }

  updateTarget(id: string, change: Partial<Pick<FocusTarget, "leaving" | "disabled" | "hidden" | "rect">>) {
    const target = this.targets.get(id);
    if (!target) throw new Error(`Unknown focus target: ${id}`);
    const dropped = !this.focus && !this.pending && this.released?.id === id ? this.released : null;
    const old = dropped ?? this.position(id);
    this.targets.set(id, { ...target, ...change });
    if (this.active === id && !this.usable(id, true)) this.cancelPress();
    if ((this.focus === id || this.pending?.target === id || dropped) && !this.usable(id)) this.request(this.resolve(old), true);
    else this.host.changed?.();
  }

  /**
   * The same group with other data: its place among the groups and what it remembers stay. When the
   * focused target is no longer in it, the focus goes to the one now standing at its index.
   */
  private updateGroup(id: string, group: FocusGroup) {
    const current = this.focus ?? this.pending?.target ?? this.released?.id;
    const old = this.waitingPosition ?? this.position(this.focus) ?? this.released;
    this.groups[id] = group;
    this.rows.set(id, group.targets);
    for (const targetId of group.targets) {
      const target = this.targets.get(targetId);
      if (!target || target.zone !== id) this.targets.set(targetId, { rect: [0, 0, 0, 0], ...target, id: targetId, zone: id });
    }
    if (current && old && this.targets.get(current)?.zone === id && group.route === this.route &&
        group.scope === this.scope && !this.usable(current)) this.request(this.resolve(old), true);
    else this.host.changed?.();
  }

  registerGroup(id: string, group: FocusGroup) {
    if (this.groups[id]) return this.updateGroup(id, group);
    this.groups[id] = group;
    this.rows.set(id, group.targets);
    for (const targetId of group.targets) {
      if (!this.targets.has(targetId)) {
        this.targets.set(targetId, { id: targetId, zone: id, rect: [0, 0, 0, 0] });
      }
    }
    this.host.changed?.();
  }

  unregisterGroup(id: string) {
    if (!this.groups[id]) return;
    delete this.groups[id];
    this.rows.delete(id);
    // Also the targets which left the list of the group while it lived.
    for (const [targetId, target] of this.targets) if (target.zone === id) this.targets.delete(targetId);
    this.host.changed?.();
  }
}
