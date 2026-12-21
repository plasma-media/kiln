import { render } from "@solidjs/web";
import { createDomFocus } from "@plasma-media/kiln-runtime-web";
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
