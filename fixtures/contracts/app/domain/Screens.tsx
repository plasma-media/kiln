import { Text, Button, useNavigate } from "@plasma-media/kiln";
export function Home() {
  const { t } = useTranslation("catalog");
  return <Text>{t("home")}</Text>;
}
export function Search() {
  const { t } = useTranslation("catalog");
  const navigate = useNavigate();
  return <Button onClick={() => navigate({ to: "/title/$id", params: { id: "1" }, search: { from: "search" } })}><Text>{t("search")}</Text></Button>;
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
