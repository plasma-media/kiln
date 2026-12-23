import { Text } from "@plasma-media/kiln";
import { useCatalog } from "../state/catalog";

export function Right() {
  const catalog = useCatalog();
  return <Text id="right">{catalog().data ?? ""}</Text>;
}
