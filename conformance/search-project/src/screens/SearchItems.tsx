import { useGoBack, useNavigate, useQuery, useSearch } from "@plasma-media/kiln";
import { orDash, shownFlag, shownNumber } from "../state/searchFormat";
import { SearchBadge } from "./SearchBadge";
import styles from "./page.module.css";

export function SearchItems() {
  const search = useSearch<{ from?: string; id: number; flag: boolean }>();
  const navigate = useNavigate();
  const back = useGoBack();
  const loaded = useQuery({ queryKey: ["item", search().id], queryFn: async () => "loaded" });
  return <div class={styles.page}>
    <span id="from">{orDash(search().from)}</span>
    <span id="id">{shownNumber(search().id)}</span>
    <span id="flag">{shownFlag(search().flag)}</span>
    <span id="query">{orDash(loaded().data ?? undefined)}</span>
    <SearchBadge tag="items" />
    <button id="next" onClick={() => navigate({ to: "/items", search: { id: 1.5, flag: true } })} />
    <button id="back" onClick={() => back()} />
  </div>;
}
