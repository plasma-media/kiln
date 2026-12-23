declare function useTranslation(namespace: string): { t(key: string, args?: Record<string, string | number>): string };
declare function createFileRoute(path: string): (options: {
  component: () => JSX.Element;
  search?: Record<string, string>;
  history?: boolean;
}) => unknown;

