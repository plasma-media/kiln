import { useSearch } from "@plasma-media/kiln";
import { badge, orDash } from "../state/searchFormat";
import type { Origin } from "../state/searchTypes";

export function SearchBadge(props: { tag?: string }) {
  const search = useSearch<Origin>();
  return <span id={badge(props.tag)}>{orDash(search().from)}</span>;
}
