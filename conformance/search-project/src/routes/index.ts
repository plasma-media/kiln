import { createFileRoute } from "@plasma-media/kiln";
import { SearchHome } from "../screens/SearchHome";

export const Route = createFileRoute("/")({
  component: SearchHome,
  search: { from: "string?", page: "number?", flag: "boolean?", "a-b": "string?", class: "string?", object: "string?", __proto__: "string?" },
});
