import assert from "node:assert/strict";
import test from "node:test";
import { VirtualListEngine, restoreVirtualRowBack } from "../src/virtual-list.ts";

interface Item { id: string; title: string; kind?: string }
const makeItems = (start: number, count: number): Item[] =>
  Array.from({ length: count }, (_, i) => ({ id: `k-${start + i}`, title: `Item ${start + i}`, kind: i % 2 ? "hero" : "card" }));

test("VirtualListEngine fixed-size O(1) window, overscan, and spacers", () => {
  const engine = new VirtualListEngine<Item>({
    items: makeItems(0, 100),
    keyed: item => item.id,
    contentType: item => item.kind ?? "card",
    itemSize: 100,
    overscan: 2,
    viewportSize: 300,
  });
  let snap = engine.snapshot();
  assert.equal(snap.startIndex, 0);
  assert.equal(snap.endIndex, 4);
  assert.equal(snap.beforeSpacer, 0);
  assert.equal(snap.afterSpacer, 9500);
  assert.deepEqual(snap.mountedKeys, ["k-0", "k-1", "k-2", "k-3", "k-4"]);

  engine.setScrollOffset(1050);
  snap = engine.snapshot();
  assert.equal(snap.anchorKey, "k-10");
  assert.equal(snap.anchorOffset, -50);
  assert.equal(snap.startIndex, 8);
  assert.equal(snap.endIndex, 15);
  assert.equal(snap.beforeSpacer, 800);
  assert.equal(snap.afterSpacer, 8400);
});

test("VirtualListEngine §7: insert at top preserves anchor key and compensates scrollOffset", () => {
  const engine = new VirtualListEngine<Item>({
    items: makeItems(10, 30),
    keyed: item => item.id,
    itemSize: 100,
    overscan: 1,
    viewportSize: 300,
  });
  engine.setScrollOffset(530); // k-15 at -30
  assert.equal(engine.snapshot().anchorKey, "k-15");
  assert.equal(engine.snapshot().anchorOffset, -30);

  // Prepend 3 items at top
  engine.setItems([...makeItems(7, 3), ...makeItems(10, 30)]);
  const snap = engine.snapshot();
  assert.equal(snap.anchorKey, "k-15");
  assert.equal(snap.anchorOffset, -30);
  assert.equal(snap.scrollOffset, 830);
});

test("VirtualListEngine §7: delete anchor falls back cleanly to surviving neighbor", () => {
  const items = makeItems(0, 20);
  const engine = new VirtualListEngine<Item>({
    items,
    keyed: item => item.id,
    itemSize: 100,
    overscan: 1,
    viewportSize: 300,
  });
  engine.setScrollOffset(500); // anchor k-5
  assert.equal(engine.snapshot().anchorKey, "k-5");

  // Delete k-5
  engine.setItems(items.filter(x => x.id !== "k-5"));
  const snap = engine.snapshot();
  assert.equal(snap.anchorKey, "k-6");
  assert.equal(snap.scrollOffset, 500);
});

test("VirtualListEngine §7: measured mode O(log N), poster expand in unscrolled & scrolled row, resize invalidates cache", () => {
  const items = makeItems(0, 20);
  const engine = new VirtualListEngine<Item>({
    items,
    keyed: item => item.id,
    estimatedItemSize: 120,
    overscan: 1,
    viewportSize: 360,
    layoutSignature: "960x540@16px",
  });
  // Expand poster in unscrolled row
  assert.equal(engine.measure("k-0", 299), true);
  assert.equal(engine.offsetOf(1), 299);
  assert.equal(engine.findIndexAtOffset(298), 0);
  assert.equal(engine.findIndexAtOffset(299), 1);

  // Scroll to k-5 (offset = 299 + 4 * 120 = 779), then expand k-2 above anchor
  engine.scrollToKey("k-5");
  assert.equal(engine.snapshot().anchorKey, "k-5");
  const scrollBefore = engine.snapshot().scrollOffset;
  engine.measure("k-2", 299); // +179px above anchor
  const afterExpand = engine.snapshot();
  assert.equal(afterExpand.anchorKey, "k-5");
  assert.equal(afterExpand.scrollOffset, scrollBefore + 179);

  // Resize / font change invalidates measurement cache
  assert.equal(engine.getMeasuredCount(), 2);
  engine.setViewport(480, "1280x720@18px");
  assert.equal(engine.getMeasuredCount(), 0);
  assert.equal(engine.snapshot().anchorKey, "k-5");
});

test("VirtualListEngine §7: bounded focus retention keeps active and pending keys mounted", () => {
  const engine = new VirtualListEngine<Item>({
    items: makeItems(0, 50),
    keyed: item => item.id,
    itemSize: 100,
    overscan: 1,
    viewportSize: 200,
  });
  engine.setFocusRetention("k-25", "k-30");
  const snap = engine.snapshot();
  assert.ok(snap.mountedKeys.includes("k-25"));
  assert.ok(snap.mountedKeys.includes("k-30"));
  assert.equal(snap.items.find(x => x.key === "k-25")?.retained, true);

  engine.setFocusRetention(null, null);
  assert.ok(!engine.snapshot().mountedKeys.includes("k-25"));
});

test("VirtualListEngine §7: two-stage Back restoration into virtual row and duplicate key K201 fallback", () => {
  const outer = new VirtualListEngine<{ id: string }>({
    items: Array.from({ length: 15 }, (_, i) => ({ id: `row-${i}` })),
    keyed: r => r.id,
    itemSize: 200,
    overscan: 1,
    viewportSize: 540,
  });
  const inner = new VirtualListEngine<Item>({
    items: makeItems(0, 30),
    keyed: i => i.id,
    itemSize: 120,
    overscan: 1,
    viewportSize: 900,
  });

  const restored = restoreVirtualRowBack(outer, "row-8", inner, "k-14");
  assert.deepEqual(restored, { rowRestored: true, itemRestored: true, targetKey: "k-14" });
  assert.equal(outer.snapshot().anchorKey, "row-8");
  assert.equal(inner.snapshot().anchorKey, "k-14");

  // Duplicate key in data triggers K201 diagnostic and empty mountedKeys (fallback)
  const errors: string[] = [];
  const origError = console.error;
  console.error = (...args: unknown[]) => errors.push(args.join(" "));
  try {
    inner.setItems([{ id: "dup", title: "A" }, { id: "dup", title: "B" }]);
  } finally {
    console.error = origError;
  }
  const dupSnap = inner.snapshot();
  assert.equal(dupSnap.duplicateKey, true);
  assert.equal(dupSnap.duplicateValue, "dup");
  assert.deepEqual(dupSnap.mountedKeys, []);
  assert.ok(errors.some(e => e.includes("K201")));
});

// KILN-53: a spacer is a flex child, so the list adds one `gap` between it and the next item.
for (const itemSize of [100, undefined]) {
  test(`VirtualListEngine spacers and places count gaps, itemSize ${itemSize}`, () => {
    const engine = new VirtualListEngine<Item>({
      items: makeItems(0, 20),
      keyed: item => item.id,
      itemSize,
      estimatedItemSize: 100,
      overscan: 0,
      viewportSize: 300,
    });
    engine.setGap(10);
    assert.equal(engine.snapshot().totalSize, 20 * 110 - 10);
    engine.setScrollOffset(1100);
    const snap = engine.snapshot();
    assert.equal(snap.anchorKey, "k-10");
    assert.equal(snap.items[0].offset, 1100);
    // With the gap after it the first mounted item stands where the list without spacers has it.
    assert.equal(snap.beforeSpacer + 10, 1100);
    const last = snap.items.at(-1)!;
    assert.equal(snap.afterSpacer + 10, snap.totalSize - (last.offset + last.size));
  });
}

test("VirtualListEngine keeps the anchor when the gap changes", () => {
  const engine = new VirtualListEngine<Item>({ items: makeItems(0, 20), keyed: item => item.id, itemSize: 100, viewportSize: 300 });
  engine.setScrollOffset(530);
  engine.setGap(10);
  assert.equal(engine.snapshot().anchorKey, "k-5");
  assert.equal(engine.snapshot().scrollOffset, 580);
});
