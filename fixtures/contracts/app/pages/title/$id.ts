import { Details } from "../../domain/Screens";
export const Route = createFileRoute("/title/$id")({
  component: Details, search: { from: "string?", page: "number?", preview: "boolean?" },
});
