import { Inner } from "./Inner";

export function Outer(props: { id?: string; focused?: (id: string) => void; group?: () => string | undefined }) {
  return <Inner id={props.id} focused={props.focused} group={props.group} />;
}
