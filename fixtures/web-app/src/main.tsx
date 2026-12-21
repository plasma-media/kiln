import { render } from "@solidjs/web";
import { kilnRuntimeVersion } from "@plasma-media/kiln-runtime-web";
import { screens } from "virtual:kiln/screens";

const Home = screens["screens/Home.tsx#Home"];
const root = document.getElementById("app")!;
root.dataset.kilnRuntimeVersion = kilnRuntimeVersion;
render(() => <Home />, root);
