import { createSignal, type Children } from "@plasma-media/kiln";
import s from "./ScrollGrow.module.css";

/** A scroller 200 px high with a 20 px head; [children] grow into the rest. */
function Box(props: { id: string; spaced?: boolean; centred?: boolean; children?: Children }) {
  return (
    <div id={props.id} class={[s.box, { [s.spaced]: props.spaced === true, [s.centred]: props.centred === true }]}>
      <div class={s.head} />
      {props.children}
    </div>
  );
}

export function ScrollGrow() {
  const [size, setSize] = createSignal(0);
  return (
    <div class={s.screen}>
      <div class={s.controls}>
        <button id="exact" class={s.button} onClick={() => setSize(1)} />
        <button id="long" class={s.button} onClick={() => setSize(2)} />
        <button id="short" class={s.button} onClick={() => setSize(0)} />
      </div>
      <div class={s.row}>
        <Box id="s1">
          <div id="c1" class={[s.centre, s.fit]}><div id="t1" class={[s.text, { [s.exact]: size() === 1, [s.long]: size() === 2 }]} /></div>
        </Box>
        <Box id="s2">
          <div id="c2" class={[s.centre, s.one]}><div id="t2" class={[s.text, { [s.exact]: size() === 1, [s.long]: size() === 2 }]} /></div>
        </Box>
        <Box id="s3">
          <div id="c3" class={[s.centre, s.auto]}><div id="t3" class={[s.text, { [s.exact]: size() === 1, [s.long]: size() === 2 }]} /></div>
        </Box>
        <Box id="s4">
          <div id="c4" class={[s.centre, s.fit]}><div class={[s.text, { [s.exact]: size() === 1, [s.long]: size() === 2 }]} /></div>
          <div id="d4" class={[s.other, s.two]}><div class={s.text} /></div>
        </Box>
        <Box id="s5">
          <div id="c5" class={[s.centre, s.fit, s.capped]}><div class={[s.text, { [s.long]: size() === 2 }]} /></div>
          <div id="d5" class={[s.other, s.fit, s.floor]} />
        </Box>
      </div>
      <div class={s.row}>
        <Box id="s6" spaced>
          <div id="c6" class={[s.centre, s.fit]}><div class={[s.text, { [s.long]: size() === 2 }]} /></div>
        </Box>
        <Box id="s7" centred>
          <div id="c7" class={[s.text, s.margin, { [s.long]: size() === 2 }]} />
        </Box>
        <Box id="s8" centred>
          <div id="c8" class={[s.text, { [s.long]: size() === 2 }]} />
        </Box>
        <Box id="s9">
          <div id="c9" class={[s.centre, s.one]}><div class={[s.percent, { [s.tallPercent]: size() === 2 }]}><div id="t9" class={s.half} /></div></div>
        </Box>
        <Box id="s10">
          <div id="c10" class={[s.centre, s.fit]}><div class={s.percent}><div class={s.half} /></div></div>
          <div id="d10" class={[s.centre, s.fit]}><div class={s.percent}><div class={s.half} /></div></div>
        </Box>
      </div>
    </div>
  );
}
