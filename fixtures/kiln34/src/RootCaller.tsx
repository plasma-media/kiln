import { RootShared } from "./RootShared";
import s from "./RootCaller.module.css";

export function RootCaller() {
  return <div class={s.box}><RootShared /></div>;
}
