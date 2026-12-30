import { Show, createSignal } from "@plasma-media/kiln";
import s from "./PaintState.module.css";

function Shift(props: { id: string; on: boolean }) {
  return <button id={props.id} class={[s.box, s.narrow, s.shift, { [s.shiftOn]: props.on }]} />;
}

export function PaintStates(props: { disabled: boolean }) {
  const [theme, setTheme] = createSignal<"light" | "dark">("dark");
  const [tint, setTint] = createSignal(false);
  const [shown, setShown] = createSignal(true);
  return <div id="paint-ready" class={s.screen} data-theme={theme()}>
    <div id="cell-fill-live" class={s.cell}><button id="fill" class={[s.box, s.fill]} /></div>
    <div id="cell-fill-on" class={s.cell}><button id="fill-on" class={[s.box, s.fillOff, s.fillOn]} /></div>
    <div id="cell-fill-off" class={s.cell}><button id="fill-off" class={[s.box, s.fillOff]} /></div>
    <div id="cell-square-live" class={s.cell}><button id="square" class={[s.box, s.square]} /></div>
    <div id="cell-square-on" class={s.cell}><button id="square-on" class={[s.box, s.squareOff, s.squareOn]} /></div>
    <div id="cell-square-off" class={s.cell}><button id="square-off" class={[s.box, s.squareOff]} /></div>
    <div id="cell-ring-live" class={s.cell}><button id="ring" class={[s.box, s.ring]} /></div>
    <div id="cell-ring-on" class={s.cell}><button id="ring-on" class={[s.box, s.ringOff, s.ringOn]} /></div>
    <div id="cell-ring-off" class={s.cell}><button id="ring-off" class={[s.box, s.ringOff]} /></div>
    <div id="cell-inset-live" class={s.cell}><button id="inset" class={[s.box, s.inset]} /></div>
    <div id="cell-inset-on" class={s.cell}><button id="inset-on" class={[s.box, s.insetOff, s.insetOn]} /></div>
    <div id="cell-inset-off" class={s.cell}><button id="inset-off" class={[s.box, s.insetOff]} /></div>
    <div id="cell-swap-live" class={s.cell}><button id="swap" class={[s.box, s.swap]} /></div>
    <div id="cell-swap-on" class={s.cell}><button id="swap-on" class={[s.box, s.swapOff, s.swapOn]} /></div>
    <div id="cell-swap-off" class={s.cell}><button id="swap-off" class={[s.box, s.swapOff]} /></div>
    <div id="cell-border-live" class={s.cell}><button id="border" class={[s.box, s.border]} /></div>
    <div id="cell-border-on" class={s.cell}><button id="border-on" class={[s.box, s.borderOff, s.borderOn]} /></div>
    <div id="cell-border-off" class={s.cell}><button id="border-off" class={[s.box, s.borderOff]} /></div>
    <div id="cell-round-live" class={s.cell}><button id="round" class={[s.box, s.round]} /></div>
    <div id="cell-round-on" class={s.cell}><button id="round-on" class={[s.box, s.roundOff, s.roundOn]} /></div>
    <div id="cell-round-off" class={s.cell}><button id="round-off" class={[s.box, s.roundOff]} /></div>
    <div id="cell-fade-live" class={s.cell}><button id="fade" class={[s.box, s.fade]} /></div>
    <div id="cell-fade-on" class={s.cell}><button id="fade-on" class={[s.box, s.fadeOff, s.fadeOn]} /></div>
    <div id="cell-fade-off" class={s.cell}><button id="fade-off" class={[s.box, s.fadeOff]} /></div>
    <div id="cell-grow-live" class={s.cell}><button id="grow" class={[s.box, s.grow]} /></div>
    <div id="cell-grow-on" class={s.cell}><button id="grow-on" class={[s.box, s.growOff, s.growOn]} /></div>
    <div id="cell-grow-off" class={s.cell}><button id="grow-off" class={[s.box, s.growOff]} /></div>
    <div id="cell-turn-live" class={s.cell}><button id="turn" class={[s.box, s.turn]} /></div>
    <div id="cell-turn-on" class={s.cell}><button id="turn-on" class={[s.box, s.turnOff, s.turnOn]} /></div>
    <div id="cell-turn-off" class={s.cell}><button id="turn-off" class={[s.box, s.turnOff]} /></div>
    <div id="cell-ink-live" class={s.cell}><button id="ink" class={[s.box, s.ink]}>{String("Label")}</button></div>
    <div id="cell-ink-on" class={s.cell}><button id="ink-on" class={[s.box, s.inkOff, s.inkOn]}>{String("Label")}</button></div>
    <div id="cell-ink-off" class={s.cell}><button id="ink-off" class={[s.box, s.inkOff]}>{String("Label")}</button></div>
    <div id="cell-span-live" class={s.cell}><button id="span" class={[s.box, s.span]}><span class={s.label}>{String("Label")}</span></button></div>
    <div id="cell-span-on" class={s.cell}><button id="span-on" class={[s.box, s.spanOff]}><span class={[s.label, s.spanOn]}>{String("Label")}</span></button></div>
    <div id="cell-span-off" class={s.cell}><button id="span-off" class={[s.box, s.spanOff]}><span class={s.label}>{String("Label")}</span></button></div>
    <div id="cell-inherited-live" class={s.cell}><button id="inherited" class={[s.box, s.inherited]}><span class={s.label}>{String("Label")}</span></button></div>
    <div id="cell-inherited-on" class={s.cell}><button id="inherited-on" class={[s.box, s.inheritedOff, s.inheritedOn]}><span class={s.label}>{String("Label")}</span></button></div>
    <div id="cell-inherited-off" class={s.cell}><button id="inherited-off" class={[s.box, s.inheritedOff]}><span class={s.label}>{String("Label")}</span></button></div>
    <div id="cell-themed-live" class={s.cell}><button id="themed" class={[s.box, s.themed]} /></div>
    <div id="cell-themed-on" class={s.cell}><button id="themed-on" class={[s.box, s.themedOff, s.themedOn]} /></div>
    <div id="cell-themed-off" class={s.cell}><button id="themed-off" class={[s.box, s.themedOff]} /></div>
    <div id="cell-layered-live" class={s.cell}><button id="layered" class={[s.box, s.layered]} /></div>
    <div id="cell-layered-on" class={s.cell}><button id="layered-on" class={[s.box, s.layeredOff, s.layeredOn]} /></div>
    <div id="cell-layered-off" class={s.cell}><button id="layered-off" class={[s.box, s.layeredOff]} /></div>
    <div id="cell-masked-live" class={s.cell}><button id="masked" class={[s.box, s.masked]} /></div>
    <div id="cell-masked-on" class={s.cell}><button id="masked-on" class={[s.box, s.maskedOff, s.maskedOn]} /></div>
    <div id="cell-masked-off" class={s.cell}><button id="masked-off" class={[s.box, s.maskedOff]} /></div>
    <div id="cell-hover-live" class={s.cell}><button id="hover" class={[s.box, s.hover]} /></div>
    <div id="cell-hover-on" class={s.cell}><button id="hover-on" class={[s.box, s.hoverOff, s.hoverOn]} /></div>
    <div id="cell-hover-off" class={s.cell}><button id="hover-off" class={[s.box, s.hoverOff]} /></div>
    <div id="cell-active-live" class={s.cell}><button id="active" class={[s.box, s.active]} /></div>
    <div id="cell-active-on" class={s.cell}><button id="active-on" class={[s.box, s.activeOff, s.activeOn]} /></div>
    <div id="cell-active-off" class={s.cell}><button id="active-off" class={[s.box, s.activeOff]} /></div>
    <div id="cell-within-live" class={s.cell}><button id="within" class={[s.box, s.within]} /></div>
    <div id="cell-within-on" class={s.cell}><button id="within-on" class={[s.box, s.withinOff, s.withinOn]} /></div>
    <div id="cell-within-off" class={s.cell}><button id="within-off" class={[s.box, s.withinOff]} /></div>
    <div id="cell-disabled-live" class={s.cell}><button id="disabled" class={[s.box, s.disabled]} disabled={props.disabled} /></div>
    <div id="cell-disabled-on" class={s.cell}><button id="disabled-on" class={[s.box, s.disabledOff, s.disabledOn]} /></div>
    <div id="cell-disabled-off" class={s.cell}><button id="disabled-off" class={[s.box, s.disabledOff]} /></div>
    <div id="cell-below-live" class={s.cell}><button id="below" class={[s.box, s.below]}><div class={s.face} /></button></div>
    <div id="cell-below-on" class={s.cell}><button id="below-on" class={[s.box, s.belowOff]}><div class={[s.face, s.belowOn]} /></button></div>
    <div id="cell-below-off" class={s.cell}><button id="below-off" class={[s.box, s.belowOff]}><div class={s.face} /></button></div>
    <div id="cell-mixed-live" class={s.cell}><button id="mixed" class={[s.box, s.mixed, { [s.tinted]: tint() }]} /></div>
    <div id="cell-mixed-on" class={s.cell}><button id="mixed-on" class={[s.box, s.mixedOn, { [s.tinted]: tint() }]} /></div>
    <div id="cell-mixed-off" class={s.cell}><button id="mixed-off" class={[s.box, { [s.tinted]: tint() }]} /></div>
    <div id="cell-sqborder-live" class={s.cell}><button id="sqborder" class={[s.box, s.sqborder]} /></div>
    <div id="cell-sqborder-on" class={s.cell}><button id="sqborder-on" class={[s.box, s.sqborderOff, s.sqborderOn]} /></div>
    <div id="cell-sqborder-off" class={s.cell}><button id="sqborder-off" class={[s.box, s.sqborderOff]} /></div>
    <div id="cell-sqring-live" class={s.cell}><button id="sqring" class={[s.box, s.sqring]} /></div>
    <div id="cell-sqring-on" class={s.cell}><button id="sqring-on" class={[s.box, s.sqringOff, s.sqringOn]} /></div>
    <div id="cell-sqring-off" class={s.cell}><button id="sqring-off" class={[s.box, s.sqringOff]} /></div>
    <div id="cell-depth-live" class={s.cell}><button id="depth" class={[s.box, s.depth]} /><div class={s.over} /></div>
    <div id="cell-depth-on" class={s.cell}><button id="depth-on" class={[s.box, s.depthOff, s.depthOn]} /><div class={s.over} /></div>
    <div id="cell-depth-off" class={s.cell}><button id="depth-off" class={[s.box, s.depthOff]} /><div class={s.over} /></div>
    <div id="cell-tv-live" class={s.cell}><button id="tv" class={[s.box, s.tv]} /><div class={s.over} /></div>
    <div id="cell-tv-on" class={s.cell}><button id="tv-on" class={[s.box, s.tvOff, s.tvOn]} /><div class={s.over} /></div>
    <div id="cell-tv-off" class={s.cell}><button id="tv-off" class={[s.box, s.tvOff]} /><div class={s.over} /></div>
    <div id="cell-deep-live" class={s.cell}><button id="deep" class={[s.box, s.deep]}><div class={[s.under]} /><div class={s.over} /></button></div>
    <div id="cell-deep-on" class={s.cell}><button id="deep-on" class={[s.box, s.deepOff]}><div class={[s.under, s.deepOn]} /><div class={s.over} /></button></div>
    <div id="cell-deep-off" class={s.cell}><button id="deep-off" class={[s.box, s.deepOff]}><div class={[s.under]} /><div class={s.over} /></button></div>
    <div id="cell-first-live" class={s.cell}>
      <Show when={shown()}><button id="first" class={[s.box, s.first]} ref={element => element.focus()} /></Show>
    </div>
    <div id="cell-first-on" class={s.cell}><button id="first-on" class={[s.box, s.firstOn]} /></div>
    <div id="cell-shift-live" class={s.cell}><Shift id="shift" on={false} /></div>
    <div id="cell-shift-on" class={s.cell}><button id="shift-on" class={[s.box, s.narrow, s.shiftOn]} /></div>
    <div id="cell-shift-off" class={s.cell}><button id="shift-off" class={[s.box, s.narrow]} /></div>
    <button id="theme" class={s.face} onClick={() => setTheme(theme() === "dark" ? "light" : "dark")} />
    <button id="tint" class={s.face} onClick={() => setTint(!tint())} />
    <button id="show" class={s.face} onClick={() => setShown(!shown())} />
  </div>;
}

export function PaintAudit() {
  const [disabled, setDisabled] = createSignal(false);
  return <div>
    <PaintStates disabled={disabled()} />
    <button id="disable" class={s.face} onClick={() => setDisabled(!disabled())} />
  </div>;
}
