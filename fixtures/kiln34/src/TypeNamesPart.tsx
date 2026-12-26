import type { Color } from "./typeNamesB";

export interface Dp { value: number }
export type Modifier = { kind: "thin" } | { kind: "wide"; by: number };

export function TypeNamesPart(props: { color: Color; dp: Dp; mod: Modifier }) {
  const width = () => { const m = props.mod; return m.kind === "wide" ? m.by : 0; };
  return <span>{`${props.color.name} ${props.dp.value} ${width()}`}</span>;
}
