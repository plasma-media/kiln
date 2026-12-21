import { render } from "@solidjs/web";
import { createSignal, Show } from "solid-js";
import { createDomFocus, focusId, restoreRouteFocus } from "@plasma-media/kiln-runtime-web";
import { createRouter, RouteLink, RouteOutlet, setLocale, useTranslation } from "virtual:kiln/screens";

const [inputOwnsBack, setInputOwnsBack] = createSignal(false);
const [rail, setRail] = createSignal(false);
let homeFromRail = false;
const [modal, setModal] = createSignal(false);
const [exitCount, setExitCount] = createSignal(0);
const router = createRouter(window, {
  systemBack() {
    if (!inputOwnsBack()) return false;
    setInputOwnsBack(false);
    return true;
  },
  onExit() {
    setExitCount(count => count + 1);
    return true;
  },
});
let focus: ReturnType<typeof createDomFocus> | undefined;

function Page(props) {
  const entry = props.entry;
  const id = focusId(entry.id, "cards", "chosen", "button");
  const { t } = useTranslation("catalog");
  const [count, setCount] = createSignal(1);
  const [input, setInput] = createSignal(entry.context.input?.query ?? "");
  let panel: HTMLElement;
  let button: HTMLButtonElement;
  router.useBackHandler(() => {
    if (panel.dataset.history === "true") return false;
    if (!rail()) {
      setRail(true);
      return true;
    }
    if (entry.destination.to !== "/") {
      homeFromRail = true;
      router.navigate({ to: "/", replace: true });
      return true;
    }
    if (homeFromRail) {
      setExitCount(count => count + 1);
      return true;
    }
    return false;
  });
  router.useBackHandler(() => {
    if (panel.dataset.inner !== "open") return false;
    delete panel.dataset.inner;
    return true;
  }, 1);
  const attach = (root: HTMLElement) => {
    queueMicrotask(() => {
      if (!root.isConnected) return;
      focus?.dispose();
      focus = createDomFocus(root, {
        cards: { route: entry.id, scope: "page", kind: "shelf", targets: [id] },
      }, [{ id, zone: "cards" }], entry.id, { back: router.back });
      restoreRouteFocus(focus.controller, entry, anchor => { panel.scrollTop = Number(anchor); });
      focus.register(id, button);
      const pending = focus.controller.pending;
      if (pending) focus.controller.placed(pending);
    });
  };
  return <section ref={attach} data-entry={entry.id} data-route={entry.destination.to}>
    <div id="message">{t("results.count", { count: count(), name: "A" })}</div>
    <div id="rail">{String(rail())}</div>
    <div id="exit">{exitCount()}</div>
    <div id="modal">{String(modal())}</div>
    <div id="system">{String(inputOwnsBack())}</div>
    <input id="query" value={input()} onInput={event => setInput(event.currentTarget.value)} />
    <div id="panel" ref={panel!} style={{ height: "90px", overflow: "auto" }}>
      <div style={{ height: "500px" }}><button id="chosen" ref={button!}>Chosen</button></div>
    </div>
    <RouteOutlet router={router} />
    <RouteLink router={router} destination={{ to: "/title/$id", params: { id: "я +/%" }, search: { preview: true, page: 2 } }}>Open</RouteLink>
    <button id="save" onClick={() => router.saveContext({
      focusKey: id, scrollAnchor: String(panel.scrollTop), input: { query: input() },
    })}>Save</button>
    <button id="inner" onClick={() => { panel.dataset.inner = "open"; }}>Inner</button>
    <button id="arm" onClick={() => {
      setModal(true);
      setInputOwnsBack(true);
      router.openLayer(() => setModal(false));
    }}>Layer</button>
    <button id="back" onClick={() => router.back()}>Back</button>
    <button id="clear-rail" onClick={() => setRail(false)}>Reset rail</button>
    <button id="settings" onClick={() => router.navigate({ to: "/settings", replace: true })}>Settings</button>
    <button id="settings-push" onClick={() => router.navigate({ to: "/settings" })}>Settings push</button>
    <button id="search" onClick={() => router.navigate({ to: "/search" })}>Search</button>
    <button id="player" onClick={() => router.navigate({ to: "/player" })}>Player</button>
    <button id="player-replace" onClick={() => router.navigate({ to: "/player", replace: true })}>Player replace</button>
    <button id="home" onClick={() => router.navigate({ to: "/" })}>Home</button>
    <button id="count" onClick={() => setCount(Number(panel.dataset.count))}>Set count</button>
    <button id="locale" onClick={() => setLocale(panel.dataset.locale)}>Set locale</button>
  </section>;
}

export function mountContracts(root: HTMLElement) {
  render(() => <Show when={router.entry()} keyed>{entry => <Page entry={entry} />}</Show>, root);
}
