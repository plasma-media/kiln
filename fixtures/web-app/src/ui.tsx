import { render } from "@solidjs/web";
import { createDomFocus, restoreDomVirtualRowBack } from "@plasma-media/kiln-runtime-web";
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

      // R2: Live nested VirtualList two-stage Back restoration (outer vertical -> inner horizontal -> focus)
      root.replaceChildren();
      const disposeNested = mount(prims.VirtualList, {
        id: "outer-rows",
        items: ["r0", "r1", "r2"],
        keyed: (r: string) => r,
        direction: "vertical",
        itemSize: 100,
        overscan: 0,
        get children() {
          return (rowKey: () => string) => solid.createComponent(prims.VirtualList, {
            id: "inner-" + rowKey(),
            items: ["c0", "c1", "c2", "c3", "c4", "c5"],
            keyed: (c: string) => c,
            direction: "horizontal",
            itemSize: 100,
            overscan: 0,
            get children() {
              return (cardKey: () => string) => {
                const b = element("button", rowKey() + ":" + cardKey());
                b.id = rowKey() + "-" + cardKey();
                return b;
              };
            },
          });
        },
      });
      const outerEl = root.querySelector<HTMLElement>("#outer-rows")!;
      outerEl.style.height = "100px";
      outerEl.style.width = "200px";
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const nestedRestore = await restoreDomVirtualRowBack("outer-rows", "r2", "inner-r2", "c4");
      const nestedActive = (document.activeElement as HTMLElement | null)?.id ?? "";
      disposeNested();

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
        nestedRestore,
        nestedActive,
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
