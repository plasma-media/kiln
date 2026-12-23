import { createFileRoute } from "@plasma-media/kiln";
import { Main } from "../screens/Main";

export const Route = createFileRoute("/")({
  component: Main,
});