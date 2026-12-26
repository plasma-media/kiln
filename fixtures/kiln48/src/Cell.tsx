import s from "./Cell.module.css";

export function Cell(props: { id: string }) {
  return <div class={s.cell}><div class={s.dot} /></div>;
}
