import { FocusGroup, Show, createMemo, createSignal, useTranslation, useWindowClass, type ElementRef } from "@plasma-media/kiln";
import { mark, rootMode } from "../state/audit85";
import s from "./Audit.module.css";

function Payload(props: { name: string; value: string }) {
  return <span>{mark(props.name) + props.value}</span>;
}

function DerivedValue(props: { value: number }) {
  return <span id="derived-value">{String(props.value)}</span>;
}

function RootClass(props: { value: number }) {
  mark("reads.root-setup");
  return <div class={[s.column, { [s.on]: mark("reads.root-class") === "" && props.value > 0 }]}>
    <span>{mark("reads.root-child") + String("root class")}</span>
    <Payload name="reads.root-sibling" value="stable" />
  </div>;
}

function NestedClass(props: { value: number }) {
  return <div class={s.column}>
    <div class={[s.column, { [s.on]: mark("reads.nested-class") === "" && props.value > 0 }]}>
      <span>{mark("reads.nested-child") + String("nested class")}</span>
    </div>
    <Payload name="reads.nested-sibling" value="stable" />
  </div>;
}

function Attributes(props: { value: number }) {
  const ref = (_element: ElementRef) => { mark("reads.ref." + String(props.value)); };
  return <div class={s.bar}>
    <button class={s.small} id={mark("reads.id") + "id-" + String(props.value)} />
    <button class={s.small} aria-label={mark("reads.aria") + String("name ") + String(props.value)} />
    <div style={{ width: `${(mark("reads.inline") === "" ? 16 + props.value : 0)}px`, height: "8px" }} />
    <button class={s.small} ref={ref} />
    <Payload name="reads.attr-sibling" value="stable" />
  </div>;
}

function Branches(props: { value: number }) {
  return <div class={s.column}>
    <Show when={mark("reads.when") === "" && props.value > 0}>
      <Payload name="reads.branch" value={String("shown")} />
    </Show>
    <FocusGroup kind="anchor" targets={mark("reads.targets") === "" && props.value > 0 ? ["second"] : ["first"]}>
      <button class={s.small} id="first" /><button class={s.small} id="second" />
    </FocusGroup>
    <Payload name="reads.prop" value={mark("reads.prop-read") + String(props.value)} />
  </div>;
}

export function ReadAudit() {
  mark("reads.setup");
  const [value, setValue] = createSignal(0);
  return <div class={[s.column, { [s.on]: rootMode() && mark("reads.screen-root") === "" && value() > 0 }]}>
    <button class={s.small} id="read" onClick={() => setValue(1)} />
    <span id="read-value">{mark("reads.text") + String(value())}</span>
    <RootClass value={value()} />
    <NestedClass value={value()} />
    <Attributes value={value()} />
    <Branches value={value()} />
    <Payload name="reads.untouched" value="stable" />
  </div>;
}

function WidthAudit(props: { active: boolean }) {
  return <div id="moving-width" class={[s.motion, { [s.expand]: mark("motion.width-target") === "" && props.active }]}>
    <span>{mark("motion.width-child") + String("width")}</span>
  </div>;
}

function PaintAudit(props: { active: boolean }) {
  return <div id="moving-paint" class={[s.paint, { [s.paintEnd]: mark("motion.paint-target") === "" && props.active }]}>
    <span>{mark("motion.paint-child") + String("paint")}</span>
  </div>;
}

export function MotionAudit() {
  const [active, setActive] = createSignal(false);
  return <div class={[s.column, { [s.on]: rootMode() && active() }]}>
    <button class={s.small} id="motion" onClick={() => setActive(true)} />
    <WidthAudit active={active()} />
    <PaintAudit active={active()} />
    <Payload name="motion.untouched" value="stable" />
  </div>;
}

export function DerivedAudit() {
  const [value, setValue] = createSignal(1);
  const asString = () => mark("derived.compute.string") + String(value() % 2);
  const asNumber = () => mark("derived.compute.number") === "" ? value() % 2 : 0;
  const asArray = () => [mark("derived.compute.array") + String(value() % 2)];
  const asObject = () => ({ text: mark("derived.compute.object") + String(value() % 2) });
  const text = createMemo(() => asString());
  const number = createMemo(() => asNumber());
  const array = createMemo(() => asArray());
  const object = createMemo(() => asObject());
  return <div class={[s.column, { [s.on]: rootMode() && value() > 2 }]}>
    <button class={s.small} id="equal" onClick={() => setValue(3)} />
    <button class={s.small} id="different" onClick={() => setValue(4)} />
    <DerivedValue value={value()} />
    <Payload name="derived.memo.string" value={text()} />
    <Payload name="derived.memo.number" value={String(number())} />
    <Payload name="derived.memo.array" value={array().join("")} />
    <Payload name="derived.memo.object" value={object().text} />
    <Payload name="derived.plain.string" value={asString()} />
    <Payload name="derived.plain.number" value={String(asNumber())} />
    <Payload name="derived.plain.array" value={asArray().join("")} />
    <Payload name="derived.plain.object" value={asObject().text} />
  </div>;
}

function TranslatedAudit() {
  const { t } = useTranslation("audit");
  return <span id="language">{mark("env.language") + t("title", { id: "1" })}</span>;
}

function ResponsiveAudit() {
  return <div id="responsive" class={[s.column, s.responsive]}>
    <span>{mark("env.media-child") + String("media")}</span>
  </div>;
}

function WindowAudit() {
  const size = useWindowClass();
  return <span id="window-class">{mark("env.window") + size()}</span>;
}

export function EnvironmentAudit() {
  const [theme, setTheme] = createSignal<"dark" | "light">("dark");
  return <div class={s.column} data-theme={theme()}>
    <button id="theme" class={s.small} onClick={() => setTheme("light")} />
    <TranslatedAudit />
    <ResponsiveAudit />
    <WindowAudit />
    <div class={s.theme}><Payload name="env.untouched" value="stable" /></div>
  </div>;
}
