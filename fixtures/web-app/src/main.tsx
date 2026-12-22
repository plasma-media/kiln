import "./inter.css";
import { render } from "@solidjs/web";
import { kilnRuntimeVersion } from "@plasma-media/kiln-runtime-web";
import { screens } from "virtual:kiln/screens";

const root = document.getElementById("app")!;
root.dataset.kilnRuntimeVersion = kilnRuntimeVersion;
if (import.meta.env.VITE_KILN_CONTRACTS) {
  const { mountContracts } = await import("./contracts.tsx");
  mountContracts(root);
} else if (import.meta.env.VITE_KILN_SCENARIO) {
  const { mountScenario } = await import("./scenario.tsx");
  mountScenario(root);
} else if (import.meta.env.VITE_KILN_UI) {
  const { mountUi } = await import("./ui.tsx");
  mountUi(root);
} else {
  const Home = screens["screens/Home.tsx#Home"];
  render(() => <Home label="Kiln" />, root);
}
