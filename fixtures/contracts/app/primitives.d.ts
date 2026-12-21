declare namespace JSX {
  interface Element {}
  interface ElementChildrenAttribute { children: {} }
}
declare function Text(props: { children: string }): JSX.Element;
declare function useTranslation(namespace: string): { t(key: string, args?: Record<string, string | number>): string };
declare function createFileRoute(path: string): (options: {
  component: () => JSX.Element;
  search?: Record<string, string>;
  history?: boolean;
}) => unknown;
declare function navigate(destination: { to: string; params?: unknown; search?: unknown; replace?: boolean }): void;
