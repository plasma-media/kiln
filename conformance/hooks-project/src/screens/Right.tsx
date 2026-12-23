import { useCatalog } from "../state/catalog";

export function Right() {
  const catalog = useCatalog();
  return <span id="right">{catalog().data ?? ""}</span>;
}
