import { createSignal } from "@plasma-media/kiln";
import {
  opt,
  optAlias,
  optImpExp,
  dep,
  runCb,
  sumRest,
  arrowAdd,
  arrowImpExp,
  asyncTag,
} from "../logic/re";
import {
  useCounter,
  useArrowCounter,
  useCounterAlias,
  useCounterImpExp,
} from "../logic/hooks-re";
import styles from "./Main.module.css";

function ComputeView(props: {
  id: string;
  compute: (x: number) => number;
  input: number;
}) {
  return <span id={props.id}>{String(props.compute(props.input))}</span>;
}

export function Kiln83Main() {
  const cDef = useCounter();
  const cExplicitUndef = useCounter(undefined, 3);
  const cCustom = useCounterAlias(20, 5);
  const cImpExp = useCounterImpExp();
  const arrowVal = useArrowCounter();
  const arrowCustom = useArrowCounter(9);
  const [asyncOut, setAsyncOut] = createSignal("idle");

  const runAsync = async (): Promise<void> => {
    const a = await asyncTag(1);
    const b = await asyncTag(2, undefined, "z");
    setAsyncOut(a + "|" + b);
  };

  return (
    <div class={styles.box}>
      <span id="opt-omit">{String(opt(1))}</span>
      <span id="opt-undef">{String(opt(1, undefined))}</span>
      <span id="opt-full">{String(opt(1, 10, 20))}</span>
      <span id="opt-alias">{String(optAlias(2))}</span>
      <span id="opt-impexp">{String(optImpExp(3))}</span>
      <span id="dep-vals">{String(dep(3)) + String("|") + String(dep(3, 5))}</span>
      <span id="cb-vals">{runCb() + String("|") + runCb(() => "ok") + String("|") + runCb(() => undefined)}</span>
      <span id="rest-vals">{String(sumRest()) + String("|") + String(sumRest(undefined, 2, 3)) + String("|") + String(sumRest(5, 1))}</span>
      <span id="arrow-vals">{String(arrowAdd(4)) + String("|") + String(arrowImpExp(4, 3))}</span>
      <ComputeView id="val-opt" compute={opt} input={5} />
      <ComputeView id="val-arrow" compute={arrowAdd} input={5} />
      <span id="hook-def">{String(cDef.count())}</span>
      <span id="hook-undef">{String(cExplicitUndef.count())}</span>
      <span id="hook-alias">{String(cCustom.count())}</span>
      <span id="hook-impexp">{String(cImpExp.count())}</span>
      <span id="hook-arrow">{String(arrowVal()) + String("|") + String(arrowCustom())}</span>
      <span id="async-out">{asyncOut()}</span>
      <button id="inc-btn" class={styles.box} onClick={() => { cDef.inc(); cExplicitUndef.inc(); cCustom.inc(); }}>
        <span>{String("Inc")}</span>
      </button>
      <button id="async-btn" class={styles.box} onClick={async () => { await runAsync(); }}>
        <span>{String("Async")}</span>
      </button>
    </div>
  );
}
