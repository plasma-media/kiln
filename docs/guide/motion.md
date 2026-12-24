# Motion

Kiln adds no movement of its own. Everything you see move — duration, delay, order, fade, smooth scroll — is written in the screen. That is how both targets stay alike.

To stage a change, delay parts of it:

```json file=strings/en/app.json
{ "details": "Details", "body": "Text" }
```

```css
.panel { opacity: 1; transform: translate(0, 0); transition: opacity 200ms 80ms, transform 280ms 80ms; }
.panel:leaving { opacity: 0; transform: translate(0, 12px); transition: opacity 120ms, transform 120ms; }
@starting-style { .panel { opacity: 0; transform: translate(0, 12px); } }
@media (prefers-reduced-motion: reduce) { .panel { transition: opacity 0ms, transform 0ms; } }
```

```tsx
import { Show, createSignal, useTranslation } from "@plasma-media/kiln";
import styles from "./Example.module.css";

export function Example() {
  const { t } = useTranslation("app");
  const [open, setOpen] = createSignal(false);
  return <div>
    <button onClick={() => setOpen(!open())}>{t("details")}</button>
    <Show when={open()}><div class={styles.panel}><span>{t("body")}</span></div></Show>
  </div>;
}
```

- Animate `transform` and `opacity`, not sizes.
- Use the same `transform` functions in every state.
- `@keyframes` are for loops such as a skeleton pulse.

Rules and errors: [styling reference](reference/styling.md).
