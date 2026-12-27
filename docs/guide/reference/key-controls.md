# Player keys, a stepper, and a PIN

This player uses a signal and an effect cleanup to debounce the seek. The first arrow or OK
only reveals the controls. On Tizen, Kiln registers the media keys and digits named by the mounted handlers.
A Tizen app must declare the `http://tizen.org/privilege/tv.inputdevice` privilege in its `config.xml`.
Digits append to the PIN while a button has focus. A separate text input
keeps normal typing.

Use these styles for the sample layout and its exit transition.

```css file=KeyControls.module.css
.root { display: flex; flex-direction: column; width: 500px; height: 300px; }
.line { display: flex; width: 500px; height: 100px; }
.card { width: 120px; height: 100px; flex-shrink: 0; }
.sheet { display: flex; width: 300px; height: 100px; }
.keyExit { opacity: 1; transition: opacity 300ms; }
.keyExit:leaving { opacity: 0; }
```

<!-- example: key-controls -->
```tsx
import { createEffect, createSignal, FocusGroup, Show, useBackHandler, useKeyHandler } from "@plasma-media/kiln";
import type { KilnKeyEvent } from "@plasma-media/kiln";
import s from "./KeyControls.module.css";

function KeyDialogContent(props: { onLoaded: (value: string) => void }) {
  useKeyHandler(event => {
    if (event.key !== "MediaPlayPause") return false;
    props.onLoaded("dialog media");
    return true;
  });
  return <FocusGroup id="modal-keys" kind="modal" targets={["close"]} initialFocus="close">
    <button id="close" class={s.card} onClick={() => props.onLoaded("dialog click")} />
  </FocusGroup>;
}

export function Keys(props: { shown: boolean; onLoaded: (value: string) => void }) {
  return <Show when={props.shown}>
    <div class={s.keyExit}><PlayerKeys onLoaded={props.onLoaded} /></div>
  </Show>;
}

function PlayerKeys(props: { onLoaded: (value: string) => void }) {
  const [controls, setControls] = createSignal(false);
  const [dialog, setDialog] = createSignal(false);
  const [seconds, setSeconds] = createSignal(0);
  const [steps, setSteps] = createSignal(0);
  const [pin, setPin] = createSignal("");
  const [text, setText] = createSignal("");
  createEffect(() => seconds(), value => {
    if (value === 0) return;
    const timer = setTimeout(() => props.onLoaded(`seek ${value}`), 240);
    return () => clearTimeout(timer);
  });
  useKeyHandler(() => false);
  useBackHandler(() => {
    if (!dialog()) return false;
    setDialog(false);
    return true;
  });
  useKeyHandler(event => {
    if (event.key === "Delete") props.onLoaded("lower depth");
    return false;
  });
  useKeyHandler(event => {
    if (event.key === "Delete") {
      props.onLoaded("higher depth");
      return false;
    }
    if (event.key === "MediaPlayPause" || event.key === "MediaPlay" || event.key === "MediaPause") {
      props.onLoaded(event.key);
      return true;
    }
    if (!controls() && (event.key === "Enter" || event.key === "ArrowLeft" || event.key === "ArrowRight" ||
      event.key === "ArrowUp" || event.key === "ArrowDown")) {
      setControls(true);
      props.onLoaded("reveal");
      return true;
    }
    if (event.key === "Enter" && event.repeat) props.onLoaded("player repeat");
    if (event.key === "0" || event.key === "1" || event.key === "2" || event.key === "3" ||
      event.key === "4" || event.key === "5" || event.key === "6" || event.key === "7" ||
      event.key === "8" || event.key === "9") {
      const next = pin() + event.key;
      setPin(next);
      props.onLoaded(`pin ${next}`);
      return true;
    }
    return false;
  }, 2);
  useKeyHandler(event => {
    if (event.key === "Enter" && event.repeat) props.onLoaded("ok repeat");
    return false;
  }, 1);
  const scrub = (event: KilnKeyEvent) => {
    if (event.key === "Enter") event.preventDefault();
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const next = seconds() + (event.key === "ArrowLeft" ? -10 : 10);
      setSeconds(next);
      props.onLoaded(`preview ${next}`);
    }
  };
  const step = (event: KilnKeyEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next = steps() + (event.key === "ArrowLeft" ? -1 : 1);
    setSteps(next);
    props.onLoaded(`step ${next}`);
  };
  return <div id="root" class={s.root}>
    <Show when={controls()}>
      <FocusGroup id="controls" targets={["timeline"]} down="player-options" initialFocus="timeline" class={s.line}>
        <button id="timeline" class={s.card} onKeyDown={scrub}
          onKeyUp={event => { if (event.key === "Enter") props.onLoaded("timeline up"); }}
          onClick={() => props.onLoaded("timeline click")} onContextMenu={() => props.onLoaded("timeline menu")} />
      </FocusGroup>
      <FocusGroup id="player-options" targets={["options", "pin-input"]} up="controls" down="stepper-row" class={s.line}>
        <button id="options" class={s.card} onClick={() => setDialog(true)} />
        <input id="pin-input" class={s.card} value={text()}
          onInput={value => { setText(value); props.onLoaded(`input ${value}`); }} />
      </FocusGroup>
      <FocusGroup id="stepper-row" targets={["stepper"]} up="player-options" class={s.line}>
        <button id="stepper" class={s.card} onKeyDown={step} />
      </FocusGroup>
    </Show>
    <Show when={dialog()}>
      <dialog class={s.sheet}><KeyDialogContent onLoaded={props.onLoaded} /></dialog>
    </Show>
  </div>;
}
```

<!-- /example: key-controls -->
