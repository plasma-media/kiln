import { useGoBack, useRouteParams, useTranslation } from "@plasma-media/kiln";
import styles from "./Catalog.module.css";

export function Details() {
  const { t } = useTranslation("catalog");
  const params = useRouteParams();
  const goBack = useGoBack();
  const itemId = () => params()["id"] ?? "";

  return (
    <div id="details-screen" class={styles.page}>
      <h1 id="details-heading" class={styles.title}>
        {t("details.heading", { id: itemId() })}
      </h1>
      <button id="details-back" class={styles.button} onClick={() => {
          goBack();
        }}>{t("details.back")}</button>
    </div>
  );
}
