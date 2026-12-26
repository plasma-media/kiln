import s from "./Card.module.css";

export function Card(props: { id: string }) {
  return <div id={props.id} class={s.card}><div class={s.dot} /></div>;
}
