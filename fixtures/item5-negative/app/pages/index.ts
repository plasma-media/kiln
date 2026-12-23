import { createFileRoute } from "@plasma-media/kiln";
import { BadMain } from "../screens/Bad";

export const Route = createFileRoute("/")({
  component: BadMain,
});