import { useCatalog } from "../state/catalog";

export function Left() {
  const catalog = useCatalog();
  return <span id="left">{catalog().data ?? ""}</span>;
}
