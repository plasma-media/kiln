import { render } from "@solidjs/web";
import { Show, createSignal } from "solid-js";
import { KilnQueryClient, setKilnActiveRouter, setKilnQueryClient } from "@plasma-media/kiln-runtime-web";
import * as generated from "virtual:kiln/screens";

export function mountScenario(root: HTMLElement) {
  const { screens, createRouter, setLocale } = generated as any;
  const Catalog = screens["screens/Catalog.tsx#Catalog"];
  const Details = screens["screens/Details.tsx#Details"];
  const client = new KilnQueryClient();
  setKilnQueryClient(client);
  const router = createRouter(window);
  setKilnActiveRouter(router);

  const apiBase = new URLSearchParams(window.location.search).get("api") ?? "";
  const logs: [string, string][] = [];
  const [entry, setEntry] = createSignal(router.current);
  const unsub = router.subscribe((next: any) => setEntry(next));

  const dispose = render(() => (
    <Show when={entry()} keyed>{current =>
      current.destination.to === "/details/$id"
        ? <Details />
        : <Catalog apiBase={apiBase} onLog={(event: string, value: string) => logs.push([event, value])} />
    }</Show>
  ), root);

  Object.assign(window, {
    kilnScenarioRouter: router,
    kilnScenarioLogs: logs,
    kilnScenarioSetLocale: (loc: string) => setLocale(loc),
    kilnScenarioDispose: () => {
      unsub();
      dispose();
      router.dispose();
      setKilnActiveRouter(undefined);
    },
  });
}
