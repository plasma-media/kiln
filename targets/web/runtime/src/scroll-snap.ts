/**
 * Where focus puts an element in the Kiln scrolling containers: `scroll-snap-type`,
 * `scroll-snap-align` and `scroll-padding`, the same rules as the Compose target.
 * `scrollIntoView` is not used: `nearest` follows other rules on snapping containers and also
 * moves the page. Touch and inertia stay with the CSS scroll snap of the browser.
 */
export type KilnSnapAlign = "none" | "start" | "center" | "end";

/** Distance to scroll; `offset` is the leading edge of the element inside the container. */
export function kilnScrollDistance(
  offset: number,
  size: number,
  containerSize: number,
  paddingStart = 0,
  paddingEnd = 0,
  align: KilnSnapAlign = "none",
): number {
  const start = paddingStart;
  const end = containerSize - paddingEnd;
  const distance = align === "start" ? offset - start
    : align === "center" ? offset + size / 2 - (start + end) / 2
    : align === "end" ? offset + size - end
    // As little as possible; a longer element than the area is aligned by its start.
    : size > end - start + 0.5 || offset < start ? offset - start
    : offset + size > end ? offset + size - end : 0;
  return Math.abs(distance) <= 0.5 ? 0 : distance;
}

function alignOf(element: Element): KilnSnapAlign {
  const value = getComputedStyle(element).scrollSnapAlign.split(" ")[0];
  return value === "start" || value === "center" || value === "end" ? value : "none";
}

let instant = 0;

/** Scrolls of focus given inside `run` (Back) are instant whatever `scroll-behavior` says. */
export function kilnInstantly<T>(run: () => T): T {
  instant++;
  try {
    return run();
  } finally {
    instant--;
  }
}

/** Where a smooth scroll of a container is going; asking for the same place again leaves it alone. */
const going = new WeakMap<HTMLElement, number>();

function smoothTo(box: HTMLElement, horizontal: boolean, goal: number, arrived: (stalled: boolean) => void): void {
  const at = () => horizontal ? box.scrollLeft : box.scrollTop;
  going.set(box, goal);
  box.scrollTo(horizontal ? { left: goal, behavior: "smooth" } : { top: goal, behavior: "smooth" });
  // `scrollend` is not everywhere: the position is watched until it stops changing.
  let last = at();
  let still = 0;
  const watch = () => {
    if (going.get(box) !== goal) return;
    const now = at();
    still = now === last ? still + 1 : 0;
    last = now;
    const there = Math.abs(now - goal) <= 1;
    if (!there && still < 8) requestAnimationFrame(watch);
    else {
      going.delete(box);
      arrived(!there);
    }
  };
  requestAnimationFrame(watch);
}

function scrollContainer(box: HTMLElement, horizontal: boolean, area: Element | null, focused: Element, stalled: () => void): void {
  const style = getComputedStyle(box);
  const snapType = style.scrollSnapType;
  const snapping = snapType.startsWith(horizontal ? "x" : "y") && snapType.includes("mandatory");
  const align = snapping && area ? alignOf(area) : "none";
  const rect = (align === "none" ? focused : area!).getBoundingClientRect();
  const frame = box.getBoundingClientRect();
  const padding = (value: string) => Number.parseFloat(value) || 0;
  const distance = horizontal
    ? kilnScrollDistance(rect.left - frame.left - box.clientLeft, rect.width, box.clientWidth,
      padding(style.scrollPaddingLeft), padding(style.scrollPaddingRight), align)
    : kilnScrollDistance(rect.top - frame.top - box.clientTop, rect.height, box.clientHeight,
      padding(style.scrollPaddingTop), padding(style.scrollPaddingBottom), align);
  const before = horizontal ? box.scrollLeft : box.scrollTop;
  const smooth = style.scrollBehavior === "smooth";
  if (smooth && !instant) {
    const max = horizontal ? box.scrollWidth - box.clientWidth : box.scrollHeight - box.clientHeight;
    const goal = Math.max(0, Math.min(max, before + distance));
    const current = going.get(box);
    if (current !== undefined ? Math.abs(current - goal) <= 1 : Math.abs(goal - before) <= 0.5) return;
    smoothTo(box, horizontal, goal, short => { if (short) stalled(); });
    return;
  }
  // An instant move ends a smooth one.
  const moving = going.delete(box);
  if (!distance && !moving) return;
  if (smooth) box.scrollTo(horizontal ? { left: before + distance, behavior: "instant" } : { top: before + distance, behavior: "instant" });
  else if (horizontal) box.scrollLeft += distance;
  else box.scrollTop += distance;
  // A virtual list must know the position now, before it applies its own on the next measurement.
  if ((horizontal ? box.scrollLeft : box.scrollTop) !== before) box.dispatchEvent(new Event("scroll"));
}

/** Scrolls every Kiln container around `focused`, inner first; nothing else moves. */
export function revealKilnFocus(focused: Element, stalled: () => void = () => {}): void {
  let area: Element | null = alignOf(focused) === "none" ? null : focused;
  for (let node = focused.parentElement; node; node = node.parentElement) {
    const axis = node.getAttribute("data-kiln-scroll");
    if (axis) {
      scrollContainer(node, axis === "x", area, focused, stalled);
      area = null;
    }
    // The alignment of an element belongs to its nearest container.
    if (!area && alignOf(node) !== "none") area = node;
  }
}

const installed = new WeakSet<Document>();

/**
 * Follows focus which did not come from a pointer. While the element keeps focus, its place is
 * found again after transitions and size changes, unless the user scrolls.
 */
export function installKilnScroll(document: Document): void {
  if (installed.has(document)) return;
  installed.add(document);
  let pointer = false;
  let mouse = "";
  let tracked: Element | null = null;
  // A smooth scroll which the browser cut short is asked for once more.
  const reveal = (element: Element) => revealKilnFocus(element, () => {
    if (tracked === element && document.activeElement === element) revealKilnFocus(element);
  });
  const again = () => {
    if (tracked && document.activeElement === tracked) reveal(tracked);
  };
  const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(again);
  const track = (element: Element | null) => {
    sizes?.disconnect();
    tracked = element;
    if (element) sizes?.observe(element);
  };
  const on = (type: string, listener: (event: any) => void) =>
    document.addEventListener(type, listener, { capture: true, passive: true });
  on("keydown", () => { pointer = false; });
  on("pointerdown", () => { pointer = true; track(null); });
  on("pointermove", (event: PointerEvent) => {
    // Content which scrolls under a resting mouse is not pointer input.
    const at = `${event.clientX},${event.clientY}`;
    if (event.pointerType === "mouse" && at !== mouse) {
      if (mouse) pointer = true;
      mouse = at;
    }
  });
  on("wheel", () => track(null));
  on("touchstart", () => track(null));
  on("focusin", (event: FocusEvent) => {
    const element = event.target as Element;
    track(pointer ? null : element);
    if (!pointer) reveal(element);
  });
  on("focusout", () => track(null));
  for (const type of ["transitionend", "transitioncancel", "animationend"]) on(type, again);
}
