import { createEffect, createMemo, delay, useNavigate, useRouteParams, useSearch } from "@plasma-media/kiln";
import { orDash } from "../state/searchFormat";
import { note } from "../state/searchLog";
import styles from "./page.module.css";

export function SearchCard() {
  const params = useRouteParams();
  const search = useSearch<{ from?: string }>();
  const navigate = useNavigate();
  const key = createMemo(() => params().key);
  createEffect(() => orDash(params().key) + " " + orDash(search().from), value => { note("card " + value); });
  const leave = async () => {
    navigate({ to: "/card/$key", params: { key: "late" }, search: { from: "later" } });
    await delay(50);
    note("left " + orDash(params().key) + " " + orDash(search().from));
  };
  return <div class={styles.page}>
    <span id="key">{orDash(key())}</span>
    <span id="from">{orDash(search().from)}</span>
    <button id="other" onClick={() => navigate({ to: "/card/$key", params: { key: "two" }, search: { from: "second" } })} />
    <button id="swap" onClick={() => navigate({ to: "/card/$key", params: { key: "three" }, replace: true })} />
    <button id="leave" onClick={() => leave()} />
    <button id="home" onClick={() => navigate({ to: "/" })} />
  </div>;
}
