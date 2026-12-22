/** Publication policy for a screen whose visible rows must stay put during navigation. */
export class FocusRows {
  order: readonly string[];
  rows: Readonly<Record<string, readonly string[]>>;
  deferred: readonly string[] = [];
  private latest: { order: readonly string[]; rows: Readonly<Record<string, readonly string[]>> } | null = null;

  constructor(order: readonly string[], rows: Readonly<Record<string, readonly string[]>>) {
    this.order = order;
    this.rows = rows;
  }

  submit(order: readonly string[], rows: Readonly<Record<string, readonly string[]>>, activeZone: string | null, forced = false) {
    this.latest = { order, rows };
    this.publish(activeZone, forced);
  }

  approach(activeZone: string | null) {
    if (this.deferred.length) this.publish(activeZone, false);
  }

  private publish(activeZone: string | null, forced: boolean) {
    if (!this.latest) return;
    const { order, rows } = this.latest;
    const oldIndex = activeZone === null ? -1 : this.order.indexOf(activeZone);
    const newIndex = activeZone === null ? -1 : order.indexOf(activeZone);
    const hold = new Set<string>();
    if (!forced && oldIndex >= 0 && newIndex >= 0) {
      for (const zone of order.slice(0, newIndex)) if (!this.order.includes(zone)) hold.add(zone);
      for (const zone of this.order.slice(0, oldIndex)) if (!order.includes(zone)) hold.add(zone);
      const previous = this.rows[activeZone!] ?? [];
      const next = rows[activeZone!] ?? [];
      if (previous.some((id, index) => next[index] !== id)) hold.add(activeZone!);
    } else if (!forced && oldIndex >= 0 && activeZone) hold.add(activeZone);
    const effectiveOrder = order.filter(zone => !hold.has(zone) || this.order.includes(zone));
    for (const [index, zone] of this.order.entries()) {
      if (hold.has(zone) && !effectiveOrder.includes(zone)) effectiveOrder.splice(index, 0, zone);
    }
    this.order = effectiveOrder;
    this.rows = Object.fromEntries(effectiveOrder.map(zone => [zone, (hold.has(zone) ? this.rows : rows)[zone] ?? []]));
    this.deferred = [...hold];
  }
}
