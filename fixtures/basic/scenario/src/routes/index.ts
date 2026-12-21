import { Catalog } from "../screens/Catalog";

declare function createFileRoute(path: string): (config: { component: unknown; history?: boolean }) => unknown;

export const Route = createFileRoute("/")({
  component: Catalog,
});
