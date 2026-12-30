import { render } from "@solidjs/web";
import {
  createBrowserRouter,
  createDomFocus,
  getDomVirtualList,
  restoreDomVirtualRowBack,
  setKilnActiveRouter,
} from "@plasma-media/kiln-runtime-web";
import { screens } from "virtual:kiln/screens";

export function mountUi(root: HTMLElement) {
  const Home = screens["screens/Home.tsx#Home"];
  const Trace = screens["screens/Trace.tsx#Trace"];
  const Controls = screens["screens/Controls.tsx#Controls"];
  const entries: [string, number][] = [];
  const dispose = render(() => <Trace label="Kiln" record={(name: string, value: number) => entries.push([name, value])} />, root);
  const ids = ["advance", "noise"];
  let focus: ReturnType<typeof createDomFocus> | undefined;
  Object.assign(window, {
    kilnUiEntries: entries,
    kilnUiDispose: dispose,
    kilnUiHome: () => render(() => <Home label="Kiln" />, root),
    kilnUiControls: () => render(() => <Controls label="Kiln" image="" />, root),
    kilnUiMountDuplicates: async () => {
      const prims = await import("../build/kiln/dom/dom/ui-primitives.tsx");
      const errors: string[] = [];
      const orig = console.error;
      console.error = (...args: unknown[]) => errors.push(args.join(" "));
      let d: (() => void) | undefined;
      try {
        d = render(() => (
          <div>
            <prims.For each={["dup", "dup"]} keyed={(x: string) => x} fallback={<span id="for-dup-fb">for-fallback</span>}>
              {(item: () => string) => <span>{item()}</span>}
            </prims.For>
            <prims.VirtualList items={["vdup", "vdup"]} keyed={(x: string) => x} fallback={<span id="vlist-dup-fb">vlist-fallback</span>}>
              {(item: () => string) => <span>{item()}</span>}
            </prims.VirtualList>
          </div>
        ), root);
      } finally {
        console.error = orig;
      }
      return { errors, dispose: d };
    },
    kilnUiMountBoundaries: async () => {
      const prims = await import("../build/kiln/dom/dom/ui-primitives.tsx");
      const solid = await import("solid-js");
      const [loading, setLoading] = solid.createSignal(true);
      const [keepPrev, setKeepPrev] = solid.createSignal(true);
      const [err, setErr] = solid.createSignal<string | null>(null);
      let resets = 0;
      const d = render(() => (
        <prims.Errored
          error={err()}
          onReset={() => { resets++; setErr(null); }}
          fallback={(msg: string, reset: () => void) => <button id="dom-err-reset" onClick={reset}>{"ERR:" + msg}</button>}
        >
          <prims.Loading when={loading()} keepPrevious={keepPrev()} fallback={<span id="dom-loading-fb">loading</span>}>
            <span id="dom-loaded-body">loaded</span>
          </prims.Loading>
        </prims.Errored>
      ), root);
      Object.assign(window, {
        kilnBoundarySetLoading: setLoading,
        kilnBoundarySetKeepPrev: setKeepPrev,
        kilnBoundarySetErr: setErr,
        kilnBoundaryResets: () => resets,
        kilnBoundaryDispose: d,
      });
    },
    kilnUiMountInput: async () => {
      const prims = await import("../build/kiln/dom/dom/ui-primitives.tsx");
      const submitted: string[] = [];
      const d = render(() => (
        <prims.Input id="dom-input" value="hello" onSubmit={(v: string) => submitted.push(v)} />
      ), root);
      Object.assign(window, { kilnInputSubmitted: submitted, kilnInputDispose: d });
    },
    kilnUiRunReviewProbes: async () => {
      const prims = await import("../build/kiln/dom/dom/ui-primitives.tsx");
      const solid = await import("solid-js");
      const mount = (component: any, props: any) => render(() => solid.createComponent(component, props), root);
      const element = (tag: string, text: string) => Object.assign(document.createElement(tag), { textContent: text });

      // R3: Loading keepPrevious does not call onCleanup while refreshing
      root.replaceChildren();
      const [pending, setPending] = solid.createSignal(false);
      let cleaned = 0;
      const disposeLoading = mount(prims.Loading, {
        get when() { return pending(); },
        fallback: element("p", "pending"),
        get children() {
          solid.onCleanup(() => cleaned++);
          return element("button", "loaded");
        },
      });
      const loadingBtn = root.querySelector("button")!;
      loadingBtn.focus();
      setPending(true);
      solid.flush();
      const loading = { cleaned, sameNode: loadingBtn === root.querySelector("button"), focused: loadingBtn === document.activeElement };
      disposeLoading();
      const loadingCleanedAfterDispose = cleaned;

      // R5b: Errored allows same error message again after clearing
      root.replaceChildren();
      const [error, setError] = solid.createSignal<string | null>("boom");
      const disposeErrored = mount(prims.Errored, {
        get error() { return error(); },
        get children() { return element("p", "loaded"); },
        fallback(message: string, reset: () => void) {
          const b = element("button", message);
          b.onclick = reset;
          return b;
        },
      });
      root.querySelector("button")!.click();
      solid.flush();
      setError(null);
      solid.flush();
      setError("boom");
      solid.flush();
      const errored = root.textContent;
      disposeErrored();

      // R1 & R7: VirtualList fixed itemSize + live horizontal scroll + focused node retention
      const mountVirtual = (itemWidth: number) => {
        root.replaceChildren();
        const cleanedFn = mount(prims.VirtualList, {
          id: "probe-list",
          items: Array.from({ length: 20 }, (_, i) => String(i)),
          keyed: (v: string) => v,
          direction: "horizontal",
          itemSize: 100,
          overscan: 0,
          prefetch: 0,
          get children() {
            return (item: () => string) => {
              const b = element("button", item());
              b.style.width = itemWidth + "px";
              return b;
            };
          },
        });
        const list = root.querySelector<HTMLElement>("#probe-list")!;
        list.style.width = "200px";
        list.style.overflowAnchor = "none";
        return { list, cleaned: cleanedFn };
      };
      const fixed = mountVirtual(40);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const virtualWidth = fixed.list.querySelector("[data-kiln-item-key]")!.getBoundingClientRect().width;
      fixed.cleaned();

      const live = mountVirtual(100);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const item = live.list.querySelector<HTMLElement>("[data-kiln-item-key]")!;
      const btn = item.querySelector("button")!;
      btn.focus();
      // The runtime watches the focused card from its next frame on: a scroll in the same task would be undone.
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const layout = {
        width: live.list.clientWidth,
        scrollWidth: live.list.scrollWidth,
        keys: [...live.list.querySelectorAll<HTMLElement>("[data-kiln-item-key]")].map(n => n.dataset.kilnItemKey),
      };
      live.list.scrollLeft = 900;
      const requestedScroll = live.list.scrollLeft;
      live.list.dispatchEvent(new Event("scroll"));
      await new Promise(r => requestAnimationFrame(r));
      const retained = {
        sameNode: item.isConnected,
        scroll: live.list.scrollLeft,
        offset: Math.round(item.getBoundingClientRect().x - live.list.getBoundingClientRect().x + live.list.scrollLeft),
      };
      live.cleaned();

      // R7 prepend at max scroll with browser scroll anchoring disabled
      root.replaceChildren();
      const [prependItems, setPrependItems] = solid.createSignal(Array.from({ length: 20 }, (_, i) => String(i)));
      const disposePrepend = mount(prims.VirtualList, {
        id: "r7-prepend-list",
        get items() { return prependItems(); },
        keyed: (v: string) => v,
        direction: "horizontal",
        itemSize: 100,
        overscan: 0,
        prefetch: 0,
        get children() {
          return (it: () => string) => {
            const b = element("button", it());
            b.style.width = "100px";
            return b;
          };
        },
      });
      const prependEl = root.querySelector<HTMLElement>("#r7-prepend-list")!;
      prependEl.style.width = "200px";
      prependEl.style.overflowAnchor = "none";
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      prependEl.scrollLeft = 1800;
      prependEl.dispatchEvent(new Event("scroll"));
      await new Promise(r => requestAnimationFrame(r));
      setPrependItems(["pre", ...prependItems()]);
      solid.flush();
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const r7Prepend = {
        scrollLeft: prependEl.scrollLeft,
        scrollWidth: prependEl.scrollWidth,
      };
      disposePrepend();

      // N2: focusKey returns key ONLY when physical DOM focus actually moves (disabled button returns null)
      root.replaceChildren();
      const disposeN2 = mount(prims.VirtualList, {
        id: "n2-list",
        items: ["0", "1", "2"],
        keyed: (v: string) => v,
        direction: "horizontal",
        itemSize: 100,
        overscan: 2,
        get children() {
          return (it: () => string) => {
            const b = element("button", it()) as HTMLButtonElement;
            b.id = "n2-btn-" + it();
            if (it() === "1") b.disabled = true;
            return b;
          };
        },
      });
      const n2El = root.querySelector<HTMLElement>("#n2-list")!;
      n2El.style.width = "300px";
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      (document.getElementById("n2-btn-0") as HTMLButtonElement).focus();
      const n2Handle = getDomVirtualList("n2-list")!;
      const n2DisabledResult = n2Handle.focusKey("1");
      const n2ActiveAfterDisabled = (document.activeElement as HTMLElement | null)?.id ?? "";
      const n2EnabledResult = n2Handle.focusKey("2");
      const n2ActiveAfterEnabled = (document.activeElement as HTMLElement | null)?.id ?? "";
      disposeN2();

      // R2: Live nested VirtualList Back restoration via real createBrowserRouter navigation + Back (no direct helper call)
      root.replaceChildren();
      const nestedRoutes = [
        { path: "/", parent: null, params: [], search: {}, history: true },
        { path: "/details", parent: null, params: [], search: {}, history: true },
      ];
      const savedPath = window.location.pathname + window.location.search;
      window.history.replaceState(null, "", "/");
      const nestedRouter = createBrowserRouter(nestedRoutes, window);
      setKilnActiveRouter(nestedRouter);
      const [nestedEntry, setNestedEntry] = solid.createSignal(nestedRouter.current);
      const unsubNested = nestedRouter.subscribe(next => setNestedEntry(next));
      const [disableC4, setDisableC4] = solid.createSignal(false);
      const disposeNested = render(() => (
        <solid.Show when={nestedEntry()} keyed>{(cur: any) => (
          cur.destination.to === "/details"
            ? <div id="nested-details">details</div>
            : <prims.VirtualList
                id="outer-rows"
                items={["r0", "r1", "r2"]}
                keyed={(r: string) => r}
                direction="vertical"
                itemSize={100}
                overscan={0}
              >
                {(rowKey: () => string) => (
                  <prims.VirtualList
                    id={"inner-" + rowKey()}
                    items={["c0", "c1", "c2", "c3", "c4", "c5"]}
                    keyed={(c: string) => c}
                    direction="horizontal"
                    itemSize={100}
                    overscan={0}
                  >
                    {(cardKey: () => string) => (
                      <button
                        id={rowKey() + "-" + cardKey()}
                        disabled={rowKey() === "r2" && cardKey() === "c4" && disableC4()}
                      >
                        {rowKey() + ":" + cardKey()}
                      </button>
                    )}
                  </prims.VirtualList>
                )}
              </prims.VirtualList>
        )}</solid.Show>
      ), root);
      const styleOuter = () => {
        const el = root.querySelector<HTMLElement>("#outer-rows");
        if (el) {
          el.style.height = "100px";
          el.style.width = "200px";
        }
      };
      styleOuter();
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      styleOuter();
      // Scroll to r2 and c4, focus #r2-c4
      getDomVirtualList("outer-rows")!.scrollToKey("r2");
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      getDomVirtualList("inner-r2")!.scrollToKey("c4");
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      (document.getElementById("r2-c4") as HTMLButtonElement).focus();
      // Navigate forward to /details, then perform REAL router.back()
      nestedRouter.navigate({ to: "/details" });
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      nestedRouter.back();
      for (let i = 0; i < 20 && (document.activeElement as HTMLElement | null)?.id !== "r2-c4"; i++) {
        styleOuter();
        await new Promise(r => requestAnimationFrame(r));
      }
      const nestedActiveAfterRealBack = (document.activeElement as HTMLElement | null)?.id ?? "";
      // Now disable r2-c4 and navigate forward + back again: N2 fallback must physically focus a neighbor (not report c4)
      setDisableC4(true);
      nestedRouter.navigate({ to: "/details" });
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      nestedRouter.back();
      for (let i = 0; i < 20 && !((document.activeElement as HTMLElement | null)?.id?.startsWith("r2-")); i++) {
        styleOuter();
        await new Promise(r => requestAnimationFrame(r));
      }
      const nestedDisabledFallbackActive = (document.activeElement as HTMLElement | null)?.id ?? "";
      const nestedDisabledResult = await restoreDomVirtualRowBack("outer-rows", "r2", "inner-r2", "c4");
      unsubNested();
      disposeNested();
      nestedRouter.dispose();
      setKilnActiveRouter(undefined);
      window.history.replaceState(null, "", savedPath);

      // R6: Reactive useQuery key cancels previous request and starts new request
      root.replaceChildren();
      const requests: string[] = [];
      const aborted: string[] = [];
      const [key, setKey] = solid.createSignal("ru");
      function QueryScreen() {
        prims.useQuery({
          get queryKey() { return ["review", key()]; },
          queryFn(signal: AbortSignal) {
            const locale = key();
            requests.push(locale);
            return new Promise((_, reject) => signal.addEventListener("abort", () => {
              aborted.push(locale);
              reject(signal.reason);
            }, { once: true }));
          },
        });
        return element("div", "mounted");
      }
      const disposeQuery = mount(QueryScreen, {});
      setKey("en");
      solid.flush();
      await new Promise(r => setTimeout(r, 30));
      disposeQuery();

      return {
        loading,
        loadingCleanedAfterDispose,
        errored,
        virtualWidth,
        layout,
        requestedScroll,
        retained,
        r7Prepend,
        n2: {
          disabledResult: n2DisabledResult,
          activeAfterDisabled: n2ActiveAfterDisabled,
          enabledResult: n2EnabledResult,
          activeAfterEnabled: n2ActiveAfterEnabled,
        },
        nestedActiveAfterRealBack,
        nestedDisabledFallbackActive,
        nestedDisabledResult,
        query: { requests, aborted },
      };
    },
    kilnUiFocus: () => {
      const targets = ids.map(id => {
        const element = root.querySelector<HTMLElement>(`#${id}`)!;
        const { x, y, width, height } = element.getBoundingClientRect();
        return { id, zone: "controls", rect: [x, y, width, height] as const };
      });
      focus = createDomFocus(root, { controls: { route: "trace", scope: "page", kind: "shelf", targets: ids, edges: {} } },
        targets, "trace", { activate: id => root.querySelector(`#${id}`)?.dispatchEvent(new Event("kiln-activate")) });
      for (const id of ids) focus.register(id, root.querySelector<HTMLElement>(`#${id}`)!);
      focus.controller.request(ids[0]);
    },
    kilnUiFocusDispose: () => { focus?.dispose(); dispose(); },
  });
}
