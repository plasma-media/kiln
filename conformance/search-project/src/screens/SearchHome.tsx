import { For, Show, createEffect, createMemo, createSignal, useNavigate, useSearch } from "@plasma-media/kiln";
import { describe, odd, orDash, pair, shownFlag, shownNumber, withLength } from "../state/searchFormat";
import { note } from "../state/searchLog";
import type { HomeSearch, Origin } from "../state/searchTypes";
import { SearchBadge } from "./SearchBadge";
import styles from "./page.module.css";

export function useOrigin() {
  const search = useSearch<Origin>();
  return createMemo(() => search().from ?? "none");
}

export function SearchHome() {
  const search = useSearch<HomeSearch>();
  const navigate = useNavigate();
  const [open, setOpen] = createSignal(false);
  const origin = useOrigin();
  const destructured = createMemo(() => {
    const { from, page } = search();
    return pair(from, page);
  });
  createEffect(() => search().from, from => { note("home " + (from ?? "none")); });
  return <div class={styles.page}>
    <span id="from">{search().from ?? origin()}</span>
    <span id="page">{shownNumber(search().page)}</span>
    <span id="inline">{search().page === undefined ? origin() : shownNumber(search().page)}</span>
    <span id="flag">{shownFlag(search().flag)}</span>
    <span id="odd">{odd(search())}</span>
    <span id="hook">{origin()}</span>
    <span id="memo">{destructured()}</span>
    <span id="passed">{describe(search())}</span>
    <Show when={search().from} fallback={<span id="shown">{origin()}</span>}>{from => <span id="shown">{withLength(from())}</span>}</Show>
    <For each={["row"]}>{() => <span id="slot">{orDash(search().from)}</span>}</For>
    <SearchBadge />
    <Show when={open()}><dialog><span id="in-dialog">{orDash(search().from)}</span></dialog></Show>
    <button id="open" onClick={() => setOpen(!open())} />
    <button id="card" onClick={() => navigate({ to: "/card/$key", params: { key: "one" }, search: { from: "first" } })} />
    <button id="go" onClick={() => navigate({ to: "/items", search: { from: "home", id: 2, flag: false } })} />
    <button id="same" onClick={() => navigate({ to: "/", search: { from: "again", page: 0 }, replace: true })} />
    <button id="push" onClick={() => navigate({ to: "/", search: { from: "", page: -0, flag: false } })} />
    <button id="read" onClick={() => note("click " + (search().from ?? "none"))} />
  </div>;
}
