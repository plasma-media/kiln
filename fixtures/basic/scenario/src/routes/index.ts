import { createFileRoute } from "@plasma-media/kiln";
import { Catalog } from "../screens/Catalog";

export const Route = createFileRoute("/")({
  component: Catalog,
});
