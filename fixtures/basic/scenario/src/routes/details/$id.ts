import { Details } from "../../screens/Details";

declare function createFileRoute(path: string): (config: { component: unknown; history?: boolean }) => unknown;

export const Route = createFileRoute("/details/$id")({
  component: Details,
});
