import { createFileRoute } from "@plasma-media/kiln";
import { Settings } from "../screens/Settings";

export const Route = createFileRoute("/")({
  component: Settings,
});
