import { createSignal, useTranslation } from "@plasma-media/kiln";
import s from "./Probe.module.css";

async function wait(value: string): Promise<string> {
  return value;
}

async function topLevel() {
  await wait("a");
}

async function topSignal(signal?: AbortSignal) {
  await wait("b");
}

function useActions() {
  const [done, setDone] = createSignal("");
  const confirm = async () => { setDone(await wait("c")); };
  const cancel = async (signal: AbortSignal) => { setDone(await wait("d")); };
  return { done, confirm, cancel };
}

function Row(props: { onPick: () => Promise<void>; onSignal: (signal: AbortSignal) => Promise<void>; onPlain: () => void }) {
  const { t } = useTranslation("app");
  return <div>
    <button onClick={props.onPick}><span>{t("title")}</span></button>
    <button onClick={props.onSignal}><span>{t("title")}</span></button>
    <button onClick={props.onPlain}><span>{t("title")}</span></button>
  </div>;
}

export function Probe() {
  const { t } = useTranslation("app");
  const actions = useActions();
  const [text, setText] = createSignal("");
  const named = async () => { setText(await wait("e")); };
  const withSignal = async (signal: AbortSignal) => { setText(await wait("f")); };
  const returning = async () => wait("g");
  async function declared() { setText(await wait("h")); }
  const onText = async (value: string) => { setText(await wait(value)); };
  const later = () => {
    setTimeout(() => setText("j"), 100);
  };
  const [open, setOpen] = createSignal(false);
  return <div class={s.root}>
    <p>{text()}{actions.done()}</p>
    <button onClick={named}><span>{t("title")}</span></button>
    <button onClick={withSignal}><span>{t("title")}</span></button>
    <button onClick={returning}><span>{t("title")}</span></button>
    <button onClick={declared}><span>{t("title")}</span></button>
    <button onClick={topLevel}><span>{t("title")}</span></button>
    <button onClick={topSignal}><span>{t("title")}</span></button>
    <button onClick={actions.confirm}><span>{t("title")}</span></button>
    <button onClick={actions.cancel}><span>{t("title")}</span></button>
    <button onClick={open() ? named : withSignal}><span>{t("title")}</span></button>
    <button onClick={later}><span>{t("title")}</span></button>
    <input value={text()} onInput={setText} aria-label={t("title")} />
    <Row onPick={named} onSignal={withSignal} onPlain={() => setText("p")} />
    <Row onPick={actions.confirm} onSignal={actions.cancel} onPlain={() => setText("q")} />
  </div>;
}
