import { Text } from "@plasma-media/kiln";
import { useCatalog } from "../state/catalog";

export function Left() {
  const catalog = useCatalog();
  return <Text id="left">{catalog().data ?? ""}</Text>;
}
