import s from "./SnapCenter.module.css";

export function SnapCenter() {
  return (
    <div class={s.screen}>
      <div id="box" class={s.scroll}>
      <button id="r0" class={s.row} />
      <button id="r1" class={s.row} />
      <button id="r2" class={s.row} />
      <button id="r3" class={s.row} />
      <button id="r4" class={s.row} />
      <button id="r5" class={s.row} />
      <button id="r6" class={s.row} />
      <button id="r7" class={s.row} />
      <button id="r8" class={s.row} />
      <button id="r9" class={s.row} />
      </div>
    </div>
  );
}
