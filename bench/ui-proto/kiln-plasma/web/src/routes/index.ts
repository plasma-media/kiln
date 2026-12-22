import { createFileRoute } from "@plasma-media/kiln";
import { Home } from "../screens/Home";

export const Route = createFileRoute("/")({
  component: Home,
});
