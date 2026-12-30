import { mark } from "../state/audit85";
import s from "./PseudoAudit.module.css";

function NoneButton(props: { id: string }) {
  return <button id={props.id} class={[s.button, s.none]}>
    <span class={s.face}>{mark("pseudo.text") + String("a")}</span>
    <div><span>{mark("pseudo.nested") + String("b")}</span></div>
  </button>;
}

export function PseudoNone() {
  return <div id="pseudo-ready" class={s.column}><NoneButton id="first" /><NoneButton id="second" /></div>;
}

function FvRootButton(props: { id: string }) {
  return <button id={props.id} class={[s.button, s.fvRoot]}>
    <span class={s.face}>{mark("pseudo.text") + String("a")}</span>
    <div><span>{mark("pseudo.nested") + String("b")}</span></div>
  </button>;
}

export function PseudoFvRoot() {
  return <div id="pseudo-ready" class={s.column}><FvRootButton id="first" /><FvRootButton id="second" /></div>;
}

function FvChildButton(props: { id: string }) {
  return <button id={props.id} class={[s.button, s.fvChild]}>
    <span class={s.face}>{mark("pseudo.text") + String("a")}</span>
    <div><span>{mark("pseudo.nested") + String("b")}</span></div>
  </button>;
}

export function PseudoFvChild() {
  return <div id="pseudo-ready" class={s.column}><FvChildButton id="first" /><FvChildButton id="second" /></div>;
}

function FocusRootButton(props: { id: string }) {
  return <button id={props.id} class={[s.button, s.focusRoot]}>
    <span class={s.face}>{mark("pseudo.text") + String("a")}</span>
    <div><span>{mark("pseudo.nested") + String("b")}</span></div>
  </button>;
}

export function PseudoFocusRoot() {
  return <div id="pseudo-ready" class={s.column}><FocusRootButton id="first" /><FocusRootButton id="second" /></div>;
}

function FocusChildButton(props: { id: string }) {
  return <button id={props.id} class={[s.button, s.focusChild]}>
    <span class={s.face}>{mark("pseudo.text") + String("a")}</span>
    <div><span>{mark("pseudo.nested") + String("b")}</span></div>
  </button>;
}

export function PseudoFocusChild() {
  return <div id="pseudo-ready" class={s.column}><FocusChildButton id="first" /><FocusChildButton id="second" /></div>;
}

function HoverRootButton(props: { id: string }) {
  return <button id={props.id} class={[s.button, s.hoverRoot]}>
    <span class={s.face}>{mark("pseudo.text") + String("a")}</span>
    <div><span>{mark("pseudo.nested") + String("b")}</span></div>
  </button>;
}

export function PseudoHoverRoot() {
  return <div id="pseudo-ready" class={s.column}><HoverRootButton id="first" /><HoverRootButton id="second" /></div>;
}

function HoverChildButton(props: { id: string }) {
  return <button id={props.id} class={[s.button, s.hoverChild]}>
    <span class={s.face}>{mark("pseudo.text") + String("a")}</span>
    <div><span>{mark("pseudo.nested") + String("b")}</span></div>
  </button>;
}

export function PseudoHoverChild() {
  return <div id="pseudo-ready" class={s.column}><HoverChildButton id="first" /><HoverChildButton id="second" /></div>;
}

function ActiveRootButton(props: { id: string }) {
  return <button id={props.id} class={[s.button, s.activeRoot]}>
    <span class={s.face}>{mark("pseudo.text") + String("a")}</span>
    <div><span>{mark("pseudo.nested") + String("b")}</span></div>
  </button>;
}

export function PseudoActiveRoot() {
  return <div id="pseudo-ready" class={s.column}><ActiveRootButton id="first" /><ActiveRootButton id="second" /></div>;
}

function ActiveChildButton(props: { id: string }) {
  return <button id={props.id} class={[s.button, s.activeChild]}>
    <span class={s.face}>{mark("pseudo.text") + String("a")}</span>
    <div><span>{mark("pseudo.nested") + String("b")}</span></div>
  </button>;
}

export function PseudoActiveChild() {
  return <div id="pseudo-ready" class={s.column}><ActiveChildButton id="first" /><ActiveChildButton id="second" /></div>;
}

function MixedButton(props: { id: string }) {
  return <button id={props.id} class={[s.button, s.mixed]}>
    <span class={s.face}>{mark("pseudo.text") + String("a")}</span>
    <div><span>{mark("pseudo.nested") + String("b")}</span></div>
  </button>;
}

export function PseudoMixed() {
  return <div id="pseudo-ready" class={s.column}><MixedButton id="first" /><MixedButton id="second" /></div>;
}

function SameButton(props: { id: string }) {
  return <button id={props.id} class={[s.button, s.same]}>
    <span class={s.face}>{mark("pseudo.text") + String("a")}</span>
    <div><span>{mark("pseudo.nested") + String("b")}</span></div>
  </button>;
}

export function PseudoSame() {
  return <div id="pseudo-ready" class={s.column}><SameButton id="first" /><SameButton id="second" /></div>;
}

function BorderButton(props: { id: string }) {
  return <button id={props.id} class={[s.button, s.border]}>
    <span class={s.face}>{mark("pseudo.text") + String("a")}</span>
    <div><span>{mark("pseudo.nested") + String("b")}</span></div>
  </button>;
}

export function PseudoBorder() {
  return <div id="pseudo-ready" class={s.column}><BorderButton id="first" /><BorderButton id="second" /></div>;
}

function ClearBorderButton(props: { id: string }) {
  return <button id={props.id} class={[s.button, s.clearBorder]}>
    <span class={s.face}>{mark("pseudo.text") + String("a")}</span>
    <div><span>{mark("pseudo.nested") + String("b")}</span></div>
  </button>;
}

export function PseudoClearBorder() {
  return <div id="pseudo-ready" class={s.column}><ClearBorderButton id="first" /><ClearBorderButton id="second" /></div>;
}

function DepthButton(props: { id: string }) {
  return <button id={props.id} class={[s.button, s.depth]}>
    <span class={s.face}>{mark("pseudo.text") + String("a")}</span>
    <div><span>{mark("pseudo.nested") + String("b")}</span></div>
  </button>;
}

export function PseudoDepth() {
  return <div id="pseudo-ready" class={s.column}><DepthButton id="first" /><DepthButton id="second" /></div>;
}

function TvButton(props: { id: string }) {
  return <button id={props.id} class={[s.button, s.tv]}>
    <span class={s.face}>{mark("pseudo.text") + String("a")}</span>
    <div><span>{mark("pseudo.nested") + String("b")}</span></div>
  </button>;
}

export function PseudoTv() {
  return <div id="pseudo-ready" class={s.column}><TvButton id="first" /><TvButton id="second" /></div>;
}

function OffsetButton(props: { id: string }) {
  return <button id={props.id} class={[s.button, s.offset]}>
    <span class={s.face}>{mark("pseudo.text") + String("a")}</span>
    <div><span>{mark("pseudo.nested") + String("b")}</span></div>
  </button>;
}

export function PseudoOffset() {
  return <div id="pseudo-ready" class={s.column}><OffsetButton id="first" /><OffsetButton id="second" /></div>;
}

function StretchButton(props: { id: string }) {
  return <button id={props.id} class={[s.button, s.stretch]}>
    <span class={s.face}>{mark("pseudo.text") + String("a")}</span>
    <div><span>{mark("pseudo.nested") + String("b")}</span></div>
  </button>;
}

export function PseudoStretch() {
  return <div id="pseudo-ready" class={s.column}><StretchButton id="first" /><StretchButton id="second" /></div>;
}
