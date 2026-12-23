import { createFileRoute } from "@plasma-media/kiln";
import { Float } from "../screens/Float";

export const Route = createFileRoute("/")({
  component: Float,
});