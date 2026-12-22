import { Home } from "../screens/Home";

declare function createFileRoute(path: string): (config: { component: unknown; history?: boolean }) => unknown;

export const Route = createFileRoute("/")({
  component: Home,
});
