import { Search } from "../domain/Screens";
export const Route = createFileRoute("/search")({ component: Search, search: { q: "string?" } });
