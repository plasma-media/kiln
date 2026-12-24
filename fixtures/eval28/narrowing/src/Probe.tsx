import { createSignal, useTranslation } from "@plasma-media/kiln";
import { early, positiveEarly, negated, strings, chain, orElse, ternary, and } from "./use";
import { makeState, makeOut } from "./make";
import type { State } from "./types";

export function Probe() {
  const { t } = useTranslation("app");
  const [state, setState] = createSignal<State>({ kind: "idle" });
  const [text, setText] = createSignal("");
  const load = () => {
    const s = makeState(1);
    setState(s);
    switch (s.kind) {
      case "ready": setText(s.title); break;
      case "failed": setText(s.reason); break;
      case "idle": setText("-"); break;
    }
    const current = state();
    if (current.kind === "ready") setText(current.title);
    const o = makeOut(true);
    if (o.ok) { setText(o.id); return; }
    setText(o.message);
  };
  const first = makeState(2);
  return <div>
    <p>{text()}{first.kind === "ready" ? first.title : ""}{early(true)}{positiveEarly(true)}{negated(false)}{strings(1)}{chain(1)}{orElse(1)}{ternary(true)}{and(true) ? t("title") : t("title")}</p>
    <button onClick={load}><span>{t("title")}</span></button>
  </div>;
}
