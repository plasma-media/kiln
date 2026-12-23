import { useNavigate } from "@plasma-media/kiln";
export function Home() {
  const { t } = useTranslation("catalog");
  return <span>{t("home")}</span>;
}
export function Search() {
  const { t } = useTranslation("catalog");
  const navigate = useNavigate();
  return <button onClick={() => navigate({ to: "/title/$id", params: { id: "1" }, search: { from: "search" } })}><span>{t("search")}</span></button>;
}
export function Details() {
  const { t } = useTranslation("catalog");
  return <span>{t("results.count", { count: 3, name: "A" })}</span>;
}
export function Player() {
  const { t } = useTranslation("catalog");
  return <span>{t("player")}</span>;
}
export function Settings() {
  const { t } = useTranslation("catalog");
  return <span>{t("settings")}</span>;
}
