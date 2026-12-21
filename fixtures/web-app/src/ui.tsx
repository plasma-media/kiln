import { render } from "@solidjs/web";
import { createDomFocus } from "@plasma-media/kiln-runtime-web";
import { screens } from "virtual:kiln/screens";

export function mountUi(root: HTMLElement) {
  const Home = screens["screens/Home.tsx#Home"];
  const Trace = screens["screens/Trace.tsx#Trace"];
  const entries: [string, number][] = [];
  const dispose = render(() => <Trace label="Kiln" record={(name: string, value: number) => entries.push([name, value])} />, root);
  const ids = ["advance", "noise"];
  let focus: ReturnType<typeof createDomFocus> | undefined;
  Object.assign(window, {
    kilnUiEntries: entries,
    kilnUiDispose: dispose,
    kilnUiHome: () => render(() => <Home label="Kiln" />, root),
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
