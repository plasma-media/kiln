type Options = { title?: string };
type Full = { title: string; count: number };

export function Aliased(props: Options) {
  return <span>{props.title ?? ""}</span>;
}

export function Loose(props: Partial<Full>) {
  return <span>{props.count ?? 0}</span>;
}
