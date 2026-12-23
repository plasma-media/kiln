import { createFileRoute } from "@plasma-media/kiln";
import { Bad } from "../screens/Bad";

export const Route = createFileRoute("/")({
  component: Bad,
});