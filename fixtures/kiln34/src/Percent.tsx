import { For, VirtualList } from "@plasma-media/kiln";
import s from "./Percent.module.css";

const w = { full: "row full", half: "row half", calc: "wrap calc", left: "left", right: "right", limits: "limits", space: "padding", column: "column half", scrolled: "scrolled", high: "half high", pinned: "pinned", flow: "beside", item: "listed", corner: "corner", field: "field", pixel: "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=" };

/** A percentage under a flex item: the text at the end of a box shows how wide the box is. */
export function Percent() {
  const names = ["one", "two"];
  return <div class={s.cols}>
    <div class={s.side}>
      <div class={s.row}><div class={s.grow}><div class={s.full}><span class={s.line}>{w.full}</span></div></div></div>
      <div class={s.row}><div class={s.grow}><div class={s.half}><span class={s.line}>{w.half}</span></div></div></div>
      <div class={s.wrap}><div class={s.grow}><div class={s.calc}><span class={s.line}>{w.calc}</span></div></div></div>
      <div class={s.row}>
        <div class={s.grow}><div class={s.half}><span class={s.line}>{w.left}</span></div></div>
        <div class={s.grow}><div class={s.half}><span class={s.line}>{w.right}</span></div></div>
      </div>
      <div class={s.row}><div class={s.grow}>
        <div class={s.limits}><span class={s.line}>{w.limits}</span></div>
        <div class={s.space}><span class={s.line}>{w.space}</span></div>
        <img class={s.img} src={w.pixel} alt="" />
        <input class={s.field} aria-label={w.field} value="" />
      </div></div>
      <div class={s.row}><div class={s.grow}>
        <For each={names}>{name => <div class={s.half}><span class={s.line}>{name}</span></div>}</For>
      </div></div>
    </div>
    <div class={s.side}>
      <div class={s.plain}><div class={s.half}><span class={s.line}>{w.column}</span></div></div>
      <div class={s.row}><div class={s.scroll}><div class={s.half}><span class={s.line}>{w.scrolled}</span></div></div></div>
      <div class={s.tall}><div class={s.grow}><div class={s.halfHigh}><span class={s.line}>{w.high}</span></div></div></div>
      <div class={s.row}><div class={s.anchor}><span class={s.pin}>{w.pinned}</span></div></div>
      <div class={s.row}><div class={s.padded}><div class={s.half}><span class={s.line}>{w.flow}</span></div><span class={s.corner}>{w.corner}</span></div></div>
      <div class={s.row}><div class={s.grow}><div class={s.half}>
        <VirtualList class={s.list} direction="horizontal" items={names} keyed={(name: string) => name}>{name => <span class={s.line}>{name()}</span>}</VirtualList>
      </div></div></div>
    </div>
  </div>;
}
