import { createFileRoute } from "@plasma-media/kiln";
import { SearchItems as Listing } from "../screens/SearchItems";

export const Route = createFileRoute("/items")({ component: Listing, search: { from: "string?", id: "number", flag: "boolean" } });
