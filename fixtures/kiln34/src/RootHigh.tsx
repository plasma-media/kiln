import s from "./RootHigh.module.css";

const w = { a: "high" };

export function RootHigh() {
  return <div class={s.leaf}><span>{w.a}</span></div>;
}
