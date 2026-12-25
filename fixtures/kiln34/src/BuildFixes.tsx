import { createSignal, type Children } from "@plasma-media/kiln";
import type { Badge } from "./buildFixesTypes";
import { useBuildFixesHook } from "./buildFixesHook";
import styles from "./BuildFixes.module.css";

function formatBadge(b: Badge | null): string {
  if (b === null) return "none";
  return b.kind === "a" ? `a:${b.label}` : `b:${b.count}`;
}

function formatPanel(size: number, alpha: string): string {
  return `panel:${size}:${alpha}`;
}

function formatSummary(b: Badge | null, pings: number, pair: string): string {
  return `badge:${formatBadge(b)} pings:${pings} pair:${pair}`;
}

function labelOf(size: number): string | undefined {
  return size > 0 ? "run" : undefined;
}

function buttonCaption(): string {
  return "go";
}

function clampAndSwap(v: number, other: number): string {
  if (v < 0) v = 0;
  let x = v;
  let y = other;
  [x, y] = [y, x];
  return `${x}-${y}`;
}

function Panel(props: {
  size: number;
  alpha: string;
  onPing?: () => void;
  onClose: () => void;
  children?: Children;
}) {
  const remember = () => {
    props.onPing?.();
  };
  return (
    <div class={styles.card}>
      <span>{formatPanel(props.size, props.alpha)}</span>
      <button
        id="go"
        class={styles.btn}
        aria-label={labelOf(props.size)}
        disabled={undefined}
        onClick={() => {
          remember();
          props.onClose();
        }}
      >
        <span>{buttonCaption()}</span>
      </button>
      {props.children}
    </div>
  );
}

export function BuildFixes() {
  const { badge, setBadge, platformOk } = useBuildFixesHook();
  const [size, setSize] = createSignal(1);
  const [pings, setPings] = createSignal(0);
  const [active, setActive] = createSignal(false);
  const [pair, setPair] = createSignal(clampAndSwap(-3, 7));

  const onRun = () => {
    setSize(size() + 1);
    setActive(true);
    setBadge({ kind: "b", count: 42 });
    setPair(clampAndSwap(4, 9));
  };

  const hint = (): string | undefined => (active() ? "ready" : undefined);

  return (
    <div class={styles.page}>
      <Panel
        size={size()}
        alpha={platformOk()}
        onPing={() => setPings(pings() + 1)}
        onClose={onRun}
      >
        <div
          class={[styles.card, {
            [styles.a]: active(), [styles.b]: active(), [styles.c]: active(),
            [styles.d]: active(), [styles.e]: active(), [styles.f]: active(),
            [styles.g]: active(), [styles.h]: active(), [styles.i]: active(),
            [styles.j]: active(), [styles.k]: active(),
          }]}
        >
          <span>{formatSummary(badge(), pings(), pair())}</span>
        </div>
        <input
          class={styles.input}
          value="ok"
          aria-label={hint()}
          placeholder={hint()}
          disabled={active() ? false : undefined}
          onInput={() => {}}
        />
      </Panel>
    </div>
  );
}
