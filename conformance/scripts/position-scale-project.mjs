// KILN-80: single-value positions (`background-position`, `radial-gradient`, `transform-origin`) and `scale(0)`.
// `conformance/position-scale.mjs` runs these screens in Chromium; `CompiledPositionScaleTest` holds Android to it.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const BG_POS = {
  bg_left: "background-image: linear-gradient(#ff0000, #ff0000); background-position: left; background-size: 40px 40px; background-repeat: no-repeat; background-color: #0000ff",
  bg_right: "background-image: linear-gradient(#ff0000, #ff0000); background-position: right; background-size: 40px 40px; background-repeat: no-repeat; background-color: #0000ff",
  bg_top: "background-image: linear-gradient(#ff0000, #ff0000); background-position: top; background-size: 40px 40px; background-repeat: no-repeat; background-color: #0000ff",
  bg_bottom: "background-image: linear-gradient(#ff0000, #ff0000); background-position: bottom; background-size: 40px 40px; background-repeat: no-repeat; background-color: #0000ff",
  bg_center: "background-image: linear-gradient(#ff0000, #ff0000); background-position: center; background-size: 40px 40px; background-repeat: no-repeat; background-color: #0000ff",
  bg_px: "background-image: linear-gradient(#ff0000, #ff0000); background-position: 10px; background-size: 40px 40px; background-repeat: no-repeat; background-color: #0000ff",
  bg_pct: "background-image: linear-gradient(#ff0000, #ff0000); background-position: 25%; background-size: 40px 40px; background-repeat: no-repeat; background-color: #0000ff",
  bg_zero: "background-image: linear-gradient(#ff0000, #ff0000); background-position: 0; background-size: 40px 40px; background-repeat: no-repeat; background-color: #0000ff",
  bg_left_center: "background-image: linear-gradient(#ff0000, #ff0000); background-position: left center; background-size: 40px 40px; background-repeat: no-repeat; background-color: #0000ff",
  bg_center_top: "background-image: linear-gradient(#ff0000, #ff0000); background-position: center top; background-size: 40px 40px; background-repeat: no-repeat; background-color: #0000ff",
  bg_layers: "background-image: linear-gradient(#ff0000, #ff0000), linear-gradient(#00ff00, #00ff00); background-position: top, left; background-size: 32px 32px, 32px 32px; background-repeat: no-repeat, no-repeat; background-color: #0000ff",
  bg_shorthand_one: "background: linear-gradient(#ff0000, #ff0000) top / 40px 40px no-repeat #0000ff",
  bg_shorthand_multi: "background: linear-gradient(#ff0000, #ff0000) right / 32px 32px no-repeat, linear-gradient(#00ff00, #00ff00) bottom / 32px 32px no-repeat #0000ff",
  rad_left: "background-image: radial-gradient(circle at left, #ff0000 0%, #0000ff 100%)",
  rad_right: "background-image: radial-gradient(circle at right, #ff0000 0%, #0000ff 100%)",
  rad_top: "background-image: radial-gradient(circle at top, #ff0000 0%, #0000ff 100%)",
  rad_bottom: "background-image: radial-gradient(circle at bottom, #ff0000 0%, #0000ff 100%)",
  rad_px: "background-image: radial-gradient(circle at 16px, #ff0000 0%, #0000ff 100%)",
  rad_pct: "background-image: radial-gradient(circle at 25%, #ff0000 0%, #0000ff 100%)",
  rad_left_center: "background-image: radial-gradient(circle at left center, #ff0000 0%, #0000ff 100%)",
  rad_center_top: "background-image: radial-gradient(circle at center top, #ff0000 0%, #0000ff 100%)",
};

const POSITIONS_CSS = [
  ".screen { display: flex; flex-wrap: wrap; align-content: flex-start; gap: 8px; padding: 8px; width: 960px; height: 540px; background-color: #ffffff; }",
  ...Object.entries(BG_POS).map(([id, css]) => `.${id} { width: 80px; height: 80px; flex-shrink: 0; ${css}; }`),
];

const POSITIONS_TSX = `import s from "./positions.module.css";

export function Positions() {
  return <div class={s.screen}>
${Object.keys(BG_POS).map(id => `    <div id="${id}" class={s.${id}} />`).join("\n")}
  </div>;
}
`;

const STATIC_SCALES = {
  to_s_left: "transform-origin: left; transform: scale(0.5)",
  to_s_right: "transform-origin: right; transform: scale(0.5)",
  to_s_top: "transform-origin: top; transform: scale(0.5)",
  to_s_bottom: "transform-origin: bottom; transform: scale(0.5)",
  to_s_center: "transform-origin: center; transform: scale(0.5)",
  to_s_px: "transform-origin: 10px; transform: scale(0.5)",
  to_s_pct: "transform-origin: 25%; transform: scale(0.5)",
  to_s_left_center: "transform-origin: left center; transform: scale(0.5)",
  to_s_center_top: "transform-origin: center top; transform: scale(0.5)",
  to_r_left: "transform-origin: left; transform: rotate(30deg)",
  to_r_right: "transform-origin: right; transform: rotate(30deg)",
  to_r_top: "transform-origin: top; transform: rotate(30deg)",
  to_r_bottom: "transform-origin: bottom; transform: rotate(30deg)",
  to_r_px: "transform-origin: 10px; transform: rotate(30deg)",
  to_r_pct: "transform-origin: 25%; transform: rotate(30deg)",
  sc_zero: "transform: scale(0)",
  sc_neg_zero: "transform: scale(-0)",
  sc_zero_dot: "transform: scale(0.0)",
  sc_dot_zero: "transform: scale(.0)",
  sc_zero_one: "transform: scale(0, 1)",
  sc_one_zero: "transform: scale(1, 0)",
  sc_zero_zero: "transform: scale(0, 0)",
  sc_x_zero: "transform: scaleX(0)",
  sc_y_zero: "transform: scaleY(0)",
  sc_with_tr: "transform: translate(20px, 10px) rotate(45deg) scale(0)",
  sc_with_tr_x: "transform: translate(20px, 10px) scale(0, 1) rotate(30deg)",
  sc_before_tr: "transform: scale(0) translate(20px, 10px)",
};

const SCALES_CSS = [
  ".screen { display: flex; flex-direction: column; align-items: flex-start; width: 960px; padding: 24px; row-gap: 24px; background-color: #ffffff; }",
  ".controls { display: flex; column-gap: 16px; align-items: center; }",
  ".go { width: 80px; height: 24px; background-color: #cccccc; }",
  ".grid { display: flex; flex-wrap: wrap; gap: 36px; width: 912px; }",
  ".box { width: 80px; height: 60px; flex-shrink: 0; background-color: #3366cc; }",
  ...Object.entries(STATIC_SCALES).map(([id, css]) => `.${id} { width: 80px; height: 60px; flex-shrink: 0; background-color: #3366cc; ${css}; }`),
  ".sc_class { width: 80px; height: 60px; flex-shrink: 0; background-color: #3366cc; transform: scale(1); }",
  ".sc_class_on { transform: scale(0); }",
  ".sc_class_from0 { width: 80px; height: 60px; flex-shrink: 0; background-color: #3366cc; transform: scale(0); }",
  ".sc_class_from0_on { transform: scale(1); }",
  ".sc_trans_to0 { width: 80px; height: 60px; flex-shrink: 0; background-color: #3366cc; transform: scale(1); transition: transform 200ms linear; }",
  ".sc_trans_to0_on { transform: scale(0); }",
  ".sc_trans_from0 { width: 80px; height: 60px; flex-shrink: 0; background-color: #3366cc; transform: scale(0); transition: transform 200ms linear; }",
  ".sc_trans_from0_on { transform: scale(1); }",
  "@keyframes growFromZero { from { transform: scale(0); } to { transform: scale(1); } }",
  "@keyframes shrinkToZero { from { transform: scale(1); } to { transform: scale(0); } }",
  ".sc_kf_from0 { width: 80px; height: 60px; flex-shrink: 0; background-color: #3366cc; animation: growFromZero 200ms linear forwards; }",
  ".sc_kf_paused { width: 80px; height: 60px; flex-shrink: 0; background-color: #3366cc; animation: growFromZero 200ms linear both paused; }",
  ".sc_kf_to0 { width: 80px; height: 60px; flex-shrink: 0; background-color: #3366cc; animation: shrinkToZero 200ms linear forwards; }",
  ".sc_leaving { width: 80px; height: 60px; flex-shrink: 0; background-color: #3366cc; transform: scale(1); transition: transform 200ms linear; }",
  ".sc_leaving:leaving { transform: scale(0); }",
  ".sc_btn { width: 80px; height: 40px; flex-shrink: 0; background-color: #cc3333; transform: scale(0); }",
  ".label { font-size: 16px; color: #000000; }",
];

const SCALES_TSX = `import { createSignal, Show } from "@plasma-media/kiln";
import s from "./scales.module.css";

export function Scales() {
  const [on, setOn] = createSignal(false);
  const [clicks, setClicks] = createSignal(0);
  const [focused, setFocused] = createSignal(false);
  const status = () => clicks() * 10 + (focused() ? 1 : 0);
  return <div class={s.screen}>
    <div class={s.controls}>
      <button id="go" class={s.go} onClick={() => setOn(value => !value)} aria-label={String("go")} />
      <button id="sc_btn" class={s.sc_btn} onClick={() => setClicks(c => c + 1)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} aria-label={String("zero")} />
      <span id="sc_status" class={s.label}>{status()}</span>
    </div>
    <div class={s.grid}>
${Object.keys(STATIC_SCALES).map(id => `      <div id="${id}" class={s.${id}} />`).join("\n")}
      <div id="sc_class" class={[s.sc_class, { [s.sc_class_on]: on() }]} />
      <div id="sc_class_from0" class={[s.sc_class_from0, { [s.sc_class_from0_on]: on() }]} />
      <div id="sc_trans_to0" class={[s.sc_trans_to0, { [s.sc_trans_to0_on]: on() }]} />
      <div id="sc_trans_from0" class={[s.sc_trans_from0, { [s.sc_trans_from0_on]: on() }]} />
      <div id="sc_kf_from0" class={s.sc_kf_from0} />
      <div id="sc_kf_paused" class={s.sc_kf_paused} />
      <div id="sc_kf_to0" class={s.sc_kf_to0} />
      <Show when={!on()}><div id="sc_leaving" class={s.sc_leaving} /></Show>
    </div>
  </div>;
}
`;

export function writePositionScaleProject(directory) {
  const source = join(directory, "src");
  mkdirSync(source, { recursive: true });
  writeFileSync(join(source, "positions.module.css"), POSITIONS_CSS.join("\n") + "\n");
  writeFileSync(join(source, "Positions.tsx"), POSITIONS_TSX);
  writeFileSync(join(source, "scales.module.css"), SCALES_CSS.join("\n") + "\n");
  writeFileSync(join(source, "Scales.tsx"), SCALES_TSX);
  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      jsx: "preserve", jsxImportSource: "@plasma-media/kiln", module: "ESNext", moduleResolution: "bundler",
      target: "ES2023", lib: ["ES2023", "DOM"], strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repo, "cli/types.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repo, "cli/jsx-runtime.d.ts")] },
    },
    include: ["src"],
  }));
  writeFileSync(join(directory, "kiln.config.json"), JSON.stringify({ sourceRoot: "src", tsconfig: "tsconfig.json" }));
  return ["Positions", "Scales"];
}
