import s from "./RootChain.module.css";

const w = { a: "chain" };

export function ChainLeaf() {
  return <div class={s.leaf}><span>{w.a}</span></div>;
}
export function ChainOne() {
  return <ChainLeaf />;
}
export function ChainTwo() {
  return <ChainOne />;
}
export function RootChain() {
  return <ChainTwo />;
}
