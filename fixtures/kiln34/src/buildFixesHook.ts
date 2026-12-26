import { createSignal, usePlatform } from "@plasma-media/kiln";
import type { Badge } from "./buildFixesTypes";

export function useBuildFixesHook() {
  const platform = usePlatform();
  const [badge, setBadge] = createSignal<Badge | null>({ kind: "a", label: "init" });
  const platformOk = () => (platform === "android" || platform === "web" ? "plat-ok" : "plat-bad");
  return { badge, setBadge, platformOk };
}
