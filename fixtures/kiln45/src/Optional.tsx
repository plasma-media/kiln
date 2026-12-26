export function Optional(props: {
  fill?: boolean;
  count?: number;
  title?: string;
  kind?: "wide" | "narrow";
  item?: { id: string };
  rows?: readonly string[];
  onPick?: (id: string) => void;
}) {
  return <div>
    <div>{String(props.fill === undefined && props.count === undefined && props.item === undefined)}</div>
    <div>{props.title ?? ""}</div>
    <div>{props.kind ?? ""}</div>
    <div>{props.rows?.length ?? 0}</div>
    <button onClick={() => props.onPick?.("1")} aria-label={props.title} />
  </div>;
}
