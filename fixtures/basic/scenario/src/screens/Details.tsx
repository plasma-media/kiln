import {
  Box,
  Button,
  Text,
  useGoBack,
  useRouteParams,
  useTranslation,
} from "@plasma-media/kiln-primitives";
import styles from "./Catalog.module.css";

export function Details() {
  const { t } = useTranslation("catalog");
  const params = useRouteParams();
  const goBack = useGoBack();
  const itemId = () => params()["id"] ?? "";

  return (
    <Box id="details-screen" class={styles.page}>
      <Text id="details-heading" heading={1} class={styles.title}>
        {t("details.heading", { id: itemId() })}
      </Text>
      <Button
        id="details-back"
        class={styles.button}
        title={t("details.back")}
        onClick={() => {
          goBack();
        }}
      />
    </Box>
  );
}
