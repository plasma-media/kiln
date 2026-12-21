import { Text } from "@plasma-media/kiln-primitives";
export function Home() {
  const { t } = useTranslation("catalog");
  return <Text>{t("home")}</Text>;
}
export function Search() {
  const { t } = useTranslation("catalog");
  return <Text>{t("search")}</Text>;
}
export function Details() {
  const { t } = useTranslation("catalog");
  return <Text>{t("results.count", { count: 3, name: "A" })}</Text>;
}
export function Player() {
  const { t } = useTranslation("catalog");
  return <Text>{t("player")}</Text>;
}
export function Settings() {
  const { t } = useTranslation("catalog");
  return <Text>{t("settings")}</Text>;
}
export function openTitle(id: string) {
  navigate({ to: "/title/$id", params: { id }, search: { from: "search" } });
}
