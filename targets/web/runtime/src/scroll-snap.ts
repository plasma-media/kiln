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

function scrollContainer(box: HTMLElement, horizontal: boolean, area: Element | null, focused: Element): void {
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
  if (!distance) return;
  const before = horizontal ? box.scrollLeft : box.scrollTop;
  if (horizontal) box.scrollLeft += distance;
  else box.scrollTop += distance;
  // A virtual list must know the position now, before it applies its own on the next measurement.
  if ((horizontal ? box.scrollLeft : box.scrollTop) !== before) box.dispatchEvent(new Event("scroll"));
}

/** Scrolls every Kiln container around `focused`, inner first; nothing else moves. */
export function revealKilnFocus(focused: Element): void {
  let area: Element | null = alignOf(focused) === "none" ? null : focused;
  for (let node = focused.parentElement; node; node = node.parentElement) {
    const axis = node.getAttribute("data-kiln-scroll");
    if (axis) {
      scrollContainer(node, axis === "x", area, focused);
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
  const again = () => {
    if (tracked && document.activeElement === tracked) revealKilnFocus(tracked);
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
    if (!pointer) revealKilnFocus(element);
  });
  on("focusout", () => track(null));
  for (const type of ["transitionend", "transitioncancel", "animationend"]) on(type, again);
}
