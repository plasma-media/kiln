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

interface ScrollTarget {
  horizontal: boolean;
  /** The element which carries the alignment, and the focused one. */
  area: Element | null;
  focused: Element;
  align: KilnSnapAlign;
  start: number;
  end: number;
  /** `scroll-snap-type` is off while moving, or the browser would snap every frame. */
  snap: { value: string; priority: string; mandatory: boolean };
}

/**
 * A smooth scroll is moved frame by frame, not by `scrollTo({ behavior: "smooth" })`: a new smooth
 * `scrollTo` starts again from rest (Chromium 145: 84px a frame, then 0), and a goal which moves every
 * frame makes it crawl. Here the goal is read again in each frame and the speed goes over to it.
 */
interface Motion extends ScrollTarget {
  /** The leading edge of the target in the unscrolled content. */
  offset: number;
  goal: number;
  /** The position with its fraction, and what the browser reports for it. */
  at: number;
  read: number;
  /** Pixels a millisecond. */
  speed: number;
  time: number | null;
  shifted: boolean;
  needsSync: boolean;
}

/** A critically damped spring: within half a pixel of a 300px step in about 350ms. */
const stiffness = 0.025;
const motions = new Map<HTMLElement, Motion>();
let frame = 0;

const position = (box: HTMLElement, horizontal: boolean) => horizontal ? box.scrollLeft : box.scrollTop;

function write(box: HTMLElement, horizontal: boolean, at: number): void {
  box.scrollTo(horizontal ? { left: at, behavior: "instant" } : { top: at, behavior: "instant" });
}

const alignmentElement = (target: ScrollTarget) => target.align === "none" ? target.focused : target.area!;

function readTarget(box: HTMLElement, target: ScrollTarget) {
  const { horizontal } = target;
  const rect = alignmentElement(target).getBoundingClientRect();
  const frame = box.getBoundingClientRect();
  const viewport = horizontal ? box.clientWidth : box.clientHeight;
  const max = (horizontal ? box.scrollWidth : box.scrollHeight) - viewport;
  const read = position(box, horizontal);
  const edge = horizontal ? rect.left - frame.left - box.clientLeft : rect.top - frame.top - box.clientTop;
  return { offset: edge + read, size: horizontal ? rect.width : rect.height, viewport, max, read };
}

function goalOf(target: ScrollTarget, layout: ReturnType<typeof readTarget>, at: number): number {
  const distance = kilnScrollDistance(layout.offset - at, layout.size, layout.viewport, target.start, target.end, target.align);
  return Math.max(0, Math.min(layout.max, at + distance));
}

/** The motion keeps the focused element in place as the list's measured offsets change. */
export function kilnOwnsScrollOffset(box: HTMLElement): boolean {
  const motion = motions.get(box);
  return !!motion && box.contains(motion.focused);
}

/** The list still needs to measure the new layout before using its shifted scroll offset. */
export function kilnDefersScrollOffset(box: HTMLElement): boolean {
  return motions.get(box)?.shifted === true;
}

/** Ends the motion of a container where it is; the caller says where to go after that. */
function release(box: HTMLElement): void {
  const motion = motions.get(box);
  if (!motion) return;
  motions.delete(box);
  if (!motions.size && frame) {
    cancelAnimationFrame(frame);
    frame = 0;
  }
  if (motion.snap.value) box.style.setProperty("scroll-snap-type", motion.snap.value, motion.snap.priority);
  else box.style.removeProperty("scroll-snap-type");
}

/** A finger, a wheel or the mouse takes over. */
function releaseAll(): void {
  for (const box of [...motions.keys()]) release(box);
}

/**
 * The last step, with `scroll-snap-type` back on. It has to move: only a scroll which moves tells the
 * browser which element the container is snapped to now, and after the next change of layout it goes
 * back to the one it knows.
 */
function arrive(box: HTMLElement, horizontal: boolean, goal: number): void {
  write(box, horizontal, goal >= 1 ? goal - 1 : goal + 1);
  release(box);
  write(box, horizontal, goal);
}

function step(now: number): void {
  frame = 0;
  // The layout is read for all containers first and written after that: once a frame.
  for (const [box, motion] of motions) {
    if (!box.isConnected) {
      release(box);
      continue;
    }
    if (!box.contains(motion.focused)) {
      // A removed element leaves the last goal.
      const read = position(box, motion.horizontal);
      if (read !== motion.read) motion.at = motion.read = read;
      motion.shifted = false;
      continue;
    }
    const layout = readTarget(box, motion);
    const shift = layout.offset - motion.offset;
    motion.shifted = Math.abs(shift) > 0.001;
    if (motion.shifted) {
      // The browser may have already anchored the scroll in this layout. In either case use
      // the previous fractional position plus the full content displacement, once.
      motion.at = Math.max(0, Math.min(layout.max, motion.at + shift));
    } else if (layout.read !== motion.read) {
      motion.at = layout.read;
    }
    motion.offset = layout.offset;
    motion.read = layout.read;
    motion.goal = goalOf(motion, layout, motion.shifted ? motion.at : layout.read);
  }
  for (const [box, motion] of motions) {
    const { horizontal, goal } = motion;
    const elapsed = motion.time === null ? 16 : Math.max(0, Math.min(50, now - motion.time));
    motion.time = now;
    const left = motion.at - goal;
    // No speed away from the goal, and never so much that it would run past it.
    const speed = motion.speed * left < 0 ? Math.sign(motion.speed) * Math.min(Math.abs(motion.speed), stiffness * Math.abs(left)) : 0;
    const pull = speed + stiffness * left;
    const fade = Math.exp(-stiffness * elapsed);
    const next = (left + pull * elapsed) * fade;
    motion.speed = (speed - stiffness * pull * elapsed) * fade;
    const before = motion.read;
    // A list can still deliver size measurements for this layout after the animation frame.
    // Keep ownership through that delivery before letting it write anchor offsets again.
    if (Math.abs(next) < 0.5 && !motion.shifted) {
      arrive(box, horizontal, goal);
    } else {
      motion.at = goal + next;
      write(box, horizontal, motion.at);
    }
    motion.read = position(box, horizontal);
    // A shifted position refers to new sizes. Publishing it against old measurements can
    // remove the very item which is about to report its new size.
    if (motion.shifted) {
      motion.needsSync = true;
    } else if (motion.needsSync || motion.read !== before) {
      motion.needsSync = false;
      box.dispatchEvent(new Event("scroll"));
    }
  }
  if (motions.size && !frame) frame = requestAnimationFrame(step);
}

function scrollContainer(box: HTMLElement, horizontal: boolean, area: Element | null, focused: Element): void {
  const style = getComputedStyle(box);
  const moving = motions.get(box);
  const snapType = style.scrollSnapType;
  const mandatory = moving ? moving.snap.mandatory
    : snapType.startsWith(horizontal ? "x" : "y") && snapType.includes("mandatory");
  const align = mandatory && area ? alignOf(area) : "none";
  const padding = (value: string) => Number.parseFloat(value) || 0;
  const target = {
    horizontal, area, focused, align,
    start: padding(horizontal ? style.scrollPaddingLeft : style.scrollPaddingTop),
    end: padding(horizontal ? style.scrollPaddingRight : style.scrollPaddingBottom),
    snap: moving?.snap ?? {
      value: box.style.getPropertyValue("scroll-snap-type"),
      priority: box.style.getPropertyPriority("scroll-snap-type"),
      mandatory,
    },
  };
  const smooth = style.scrollBehavior === "smooth" && !instant;
  if (smooth && moving && alignmentElement(moving) === alignmentElement(target)) {
    Object.assign(moving, target);
    return;
  }
  const layout = readTarget(box, target);
  const before = layout.read;
  const goal = goalOf(target, layout, before);
  if (smooth) {
    // The next frame takes the new target, with the speed it has.
    if (moving) Object.assign(moving, target, { goal, offset: layout.offset });
    else if (Math.abs(goal - before) > 0.5) {
      motions.set(box, { ...target, goal, offset: layout.offset, at: before, read: before, speed: 0, time: null, shifted: false, needsSync: false });
      box.style.setProperty("scroll-snap-type", "none", "important");
      if (!frame) frame = requestAnimationFrame(step);
    }
    return;
  }
  // An instant move ends a smooth one.
  release(box);
  if (!moving && Math.abs(goal - before) <= 0.5) return;
  write(box, horizontal, goal);
  // A virtual list must know the position now, before it applies its own on the next measurement.
  if (position(box, horizontal) !== before) box.dispatchEvent(new Event("scroll"));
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

/**
 * Keeps a focused element in sight where Kiln does not own the scrolling: a plain container with
 * `overflow`, the page. Without a Kiln container around it this is `scrollIntoView`. With one it is not:
 * that would replace the smooth scroll of the focus, so the rest is moved by where the element will be.
 */
export function revealKilnOutside(focused: Element): void {
  if (!focused.parentElement?.closest("[data-kiln-scroll]")) {
    focused.scrollIntoView({ block: "nearest", inline: "nearest" });
    return;
  }
  const document = focused.ownerDocument;
  const page = document.scrollingElement ?? document.documentElement;
  const rect = focused.getBoundingClientRect();
  const margin = getComputedStyle(focused);
  const size = (value: string) => Number.parseFloat(value) || 0;
  let left = rect.left - size(margin.scrollMarginLeft);
  let top = rect.top - size(margin.scrollMarginTop);
  const width = rect.right + size(margin.scrollMarginRight) - left;
  const height = rect.bottom + size(margin.scrollMarginBottom) - top;
  /** How far the box has to go along one axis; the element moves back by what the box can give. */
  const along = (offset: number, length: number, area: number, from: number, to: number, at: number, max: number) => {
    // An element which covers the whole area stays.
    if (offset <= from && offset + length >= area - to) return 0;
    return Math.max(0, Math.min(max, at + kilnScrollDistance(offset, length, area, from, to))) - at;
  };
  let fixed = margin.position === "fixed";
  for (let node: HTMLElement | null = focused.parentElement; node && !fixed; node = node.parentElement) {
    if (node === page || node === document.body) break;
    const style = getComputedStyle(node);
    fixed = style.position === "fixed";
    const box = node as HTMLElement;
    if (node.hasAttribute("data-kiln-scroll")) {
      const motion = motions.get(box);
      if (!motion) continue;
      const rest = motion.goal - position(box, motion.horizontal);
      if (motion.horizontal) left -= rest;
      else top -= rest;
      continue;
    }
    if (style.overflowX === "visible" && style.overflowY === "visible") continue;
    const frame = box.getBoundingClientRect();
    const x = along(left - frame.left - box.clientLeft, width, box.clientWidth,
      size(style.scrollPaddingLeft), size(style.scrollPaddingRight), box.scrollLeft, box.scrollWidth - box.clientWidth);
    const y = along(top - frame.top - box.clientTop, height, box.clientHeight,
      size(style.scrollPaddingTop), size(style.scrollPaddingBottom), box.scrollTop, box.scrollHeight - box.clientHeight);
    if (x || y) box.scrollBy({ left: x, top: y });
    left -= x;
    top -= y;
  }
  if (fixed) return;
  const style = getComputedStyle(page);
  const x = along(left, width, page.clientWidth,
    size(style.scrollPaddingLeft), size(style.scrollPaddingRight), page.scrollLeft, page.scrollWidth - page.clientWidth);
  const y = along(top, height, page.clientHeight,
    size(style.scrollPaddingTop), size(style.scrollPaddingBottom), page.scrollTop, page.scrollHeight - page.clientHeight);
  if (x || y) page.scrollBy({ left: x, top: y });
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
  on("pointerdown", () => { pointer = true; track(null); releaseAll(); });
  on("pointermove", (event: PointerEvent) => {
    // Content which scrolls under a resting mouse is not pointer input.
    const at = `${event.clientX},${event.clientY}`;
    if (event.pointerType === "mouse" && at !== mouse) {
      if (mouse) pointer = true;
      mouse = at;
    }
  });
  on("wheel", () => { track(null); releaseAll(); });
  on("touchstart", () => { track(null); releaseAll(); });
  on("focusin", (event: FocusEvent) => {
    const element = event.target as Element;
    track(pointer ? null : element);
    if (!pointer) revealKilnFocus(element);
  });
  on("focusout", () => track(null));
  for (const type of ["transitionend", "transitioncancel", "animationend"]) on(type, again);
}
