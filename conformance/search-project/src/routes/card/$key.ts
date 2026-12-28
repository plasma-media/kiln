import { createFileRoute } from "@plasma-media/kiln";
import { SearchCard } from "../../screens/SearchCard";

export const Route = createFileRoute("/card/$key")({ component: SearchCard, search: { from: "string?" } });
