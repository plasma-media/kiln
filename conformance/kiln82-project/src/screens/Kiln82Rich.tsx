import {
  createContext,
  createMemo,
  createSignal,
  useContext,
  type ElementRef,
} from "@plasma-media/kiln";
import styles from "./Main.module.css";

const GroupCtx = createContext<(() => string | undefined) | undefined>(undefined);

function useGroupHook(opts: { group?: () => string | undefined }): {
  getter?: () => string | undefined;
  read: () => string;
} {
  return {
    getter: opts.group,
    read: () => opts.group?.() ?? "hook-empty",
  };
}

function CtxConsumer(props: {
  nullableGroup: (() => string | undefined) | null;
  factory?: () => (() => string | undefined) | undefined;
  map?: Record<string, () => string | undefined>;
  asyncGroup?: () => Promise<string | undefined>;
  onRef?: (el: ElementRef) => void;
}) {
  const fromCtx = useContext(GroupCtx);
  const [asyncOut, setAsyncOut] = createSignal("idle");
  const runAsync = async (): Promise<void> => {
    const fn = props.asyncGroup;
    const v = fn !== undefined ? await fn() : undefined;
    setAsyncOut(v ?? "async-nil");
  };
  return (
    <div class={styles.box}>
      <span id="ctx-val">{fromCtx?.() ?? String("ctx-empty")}</span>
      <span id="null-val">{props.nullableGroup?.() ?? String("null-empty")}</span>
      <span id="factory-val">{props.factory?.()?.() ?? String("factory-empty")}</span>
      <span id="map-val">{props.map?.["k"]?.() ?? String("map-empty")}</span>
      <span id="async-val">{asyncOut()}</span>
      <button id="run-async" class={styles.box} ref={props.onRef} onClick={async () => { await runAsync(); }}>
        <span>{String("Run")}</span>
      </button>
    </div>
  );
}

export function Kiln82Rich(props: {
  initial?: () => string | undefined;
  factory?: () => (() => string | undefined) | undefined;
  map?: Record<string, () => string | undefined>;
  asyncGroup?: () => Promise<string | undefined>;
}) {
  const [sig, setSig] = createSignal<(() => string | undefined) | undefined>(props.initial);
  const memoFn = createMemo<(() => string | undefined) | undefined>(() => sig());
  const hook = useGroupHook({ group: props.initial });
  const [refHit, setRefHit] = createSignal("no");

  return (
    <GroupCtx value={sig()}>
      <div class={styles.box}>
        <span id="sig-val">{sig()?.() ?? String("sig-empty")}</span>
        <span id="memo-val">{memoFn()?.() ?? String("memo-empty")}</span>
        <span id="hook-val">{(hook.getter?.() ?? String("hook-getter-empty")) + String("|") + hook.read()}</span>
        <span id="ref-val">{refHit()}</span>
        <button id="set-fn" class={styles.box} onClick={() => setSig(_ => () => "updated")}>
          <span>{String("Set")}</span>
        </button>
        <button id="set-undef" class={styles.box} onClick={() => setSig(_ => () => undefined)}>
          <span>{String("Undef")}</span>
        </button>
        <button id="clear-fn" class={styles.box} onClick={() => setSig(undefined)}>
          <span>{String("Clear")}</span>
        </button>
        <CtxConsumer
          nullableGroup={sig() ?? null}
          factory={props.factory}
          map={props.map}
          asyncGroup={props.asyncGroup}
          onRef={el => { el.focus(); setRefHit("yes"); }}
        />
      </div>
    </GroupCtx>
  );
}
