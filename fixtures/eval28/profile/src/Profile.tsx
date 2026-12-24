import { createMemo, createSignal, FocusGroup, Show, useBackHandler, useTranslation } from "@plasma-media/kiln";
import styles from "./Profile.module.css";
import { saveProfile } from "./profile";

const FORM_TARGETS = ["profile-name", "profile-email", "profile-save"];
const CONFIRM_TARGETS = ["confirm-cancel", "confirm-confirm"];

export function Profile() {
  const { t } = useTranslation("app");
  const [name, setName] = createSignal("");
  const [email, setEmail] = createSignal("");
  const [confirmOpen, setConfirmOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [savedId, setSavedId] = createSignal<string | null>(null);

  const canSave = createMemo(() => name().trim() !== "" && email().trim() !== "" && email().includes("@"));

  useBackHandler(() => {
    if (confirmOpen()) {
      setConfirmOpen(false);
      return true;
    }
    return false;
  });

  const onConfirm = async () => {
    const outcome = await saveProfile(name(), email());
    setConfirmOpen(false);
    if (outcome.ok) {
      setError(null);
      setSavedId(outcome.id);
    } else {
      setSavedId(null);
      setError(outcome.message);
    }
  };

  return <div class={styles.screen}>
    <h1 class={styles.title}>{t("title")}</h1>
    <FocusGroup id="profile-form" kind="spatial" class={styles.form} targets={FORM_TARGETS} initialFocus="profile-name">
      <div class={styles.field}>
        <p class={styles.label}>{t("fieldName")}</p>
        <input id="profile-name" class={styles.input} value={name()} onInput={setName} aria-label={t("fieldName")} />
      </div>
      <div class={styles.field}>
        <p class={styles.label}>{t("emailField")}</p>
        <input id="profile-email" class={styles.input} value={email()} onInput={setEmail} aria-label={t("emailField")} />
      </div>
      <button id="profile-save" class={styles.saveButton} disabled={!canSave()} onClick={() => setConfirmOpen(true)}>
        <span>{t("save")}</span>
      </button>
    </FocusGroup>
    <Show when={error()}>
      {message => <p class={styles.errorText}>{t("saveFailed", { message: message() })}</p>}
    </Show>
    <Show when={savedId()}>
      {id => <p class={styles.savedText}>{t("saved", { id: id() })}</p>}
    </Show>
    <Show when={confirmOpen()}>
      <dialog class={styles.dialog}>
        <FocusGroup id="profile-confirm" kind="modal" targets={CONFIRM_TARGETS} initialFocus="confirm-cancel">
          <div class={styles.dialogBody}>
            <h2 class={styles.dialogTitle}>{t("confirmTitle")}</h2>
            <p class={styles.dialogText}>{t("confirmBody")}</p>
            <div class={styles.dialogSummary}>
              <p class={styles.dialogLine}>{t("confirmName", { name: name() })}</p>
              <p class={styles.dialogLine}>{t("confirmEmail", { email: email() })}</p>
            </div>
            <div class={styles.dialogActions}>
              <button id="confirm-cancel" class={styles.dialogButton} onClick={() => setConfirmOpen(false)}>
                <span>{t("cancel")}</span>
              </button>
              <button id="confirm-confirm" class={styles.dialogButton} onClick={onConfirm}>
                <span>{t("confirm")}</span>
              </button>
            </div>
          </div>
        </FocusGroup>
      </dialog>
    </Show>
  </div>;
}
