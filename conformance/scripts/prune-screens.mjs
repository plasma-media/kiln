// KILN-30: a project in which everything one branch of `usePlatform()` needs is marked with its
// side. `Tv` is alive on Android, `Web` on the web platforms. Used by the Node and bundle tests
// (conformance/targets/prune.test.ts) and compiled to Kotlin with the platform screens.
import { writePlatformProject } from "./platform-screens.mjs";

/** Files which have to vanish from a build together with their side. */
export const ownFiles = side => [`${side}Screen`, `only${side}`, `deep${side}`, `cycle${side}A`, `cycle${side}B`, `helper${side}`];
export const colors = { Tv: "#ab2ab2", Web: "#ab3ab3" };
export const frameColors = { Tv: "#cd2cd2", Web: "#cd3cd3" };

const screen = side => `import { createSignal } from "@plasma-media/kiln";
import { tag${side} } from "../only${side}";
import { Pair${side} } from "./Pair";
import { barrel${side}, shared } from "../barrel";
import { helper${side} } from "./helper${side}";
import { Cycle${side}A } from "./cycle${side}A";
import s from "./Shared.module.css";

export function ${side}Screen() {
  const [mark] = createSignal("mk-${side.toLowerCase()}-signal");
  return <div class={[s.column, s.${side.toLowerCase()}]}>
    <span>{tag${side}() + barrel${side}() + shared() + helper${side}() + mark()}</span>
    <Pair${side} />
    <Cycle${side}A n={1} />
  </div>;
}
`;

const logic = side => ({
  [`only${side}.ts`]: `import { deep${side}, type Info${side} } from "./deep${side}";

export function tag${side}(): string {
  const info: Info${side} = { name: "mk-${side.toLowerCase()}-logic" };
  return info.name + deep${side}();
}
`,
  [`deep${side}.ts`]: `export type Info${side} = { name: string };
export function deep${side}(): string { return "mk-${side.toLowerCase()}-deep"; }
`,
  [`screens/cycle${side}A.tsx`]: `import { Show } from "@plasma-media/kiln";
import { Cycle${side}B } from "./cycle${side}B";
export function Cycle${side}A(props: { n: number }) {
  return <div id="mk-${side.toLowerCase()}-cycle-a"><Show when={props.n > 0}><Cycle${side}B n={props.n - 1} /></Show></div>;
}
`,
  [`screens/cycle${side}B.tsx`]: `import { Cycle${side}A } from "./cycle${side}A";
export function Cycle${side}B(props: { n: number }) {
  return <div id="mk-${side.toLowerCase()}-cycle-b"><Cycle${side}A n={props.n} /></div>;
}
`,
  [`barrel${side}.ts`]: `export function barrel${side}(): string { return "mk-${side.toLowerCase()}-barrel"; }
`,
  [`screens/helper${side}.tsx`]: `export function helper${side}(): string { return "mk-${side.toLowerCase()}-helper"; }
`,
  // The component is of this side, the function is used by the other one.
  [`screens/Mixed${side}.tsx`]: `export function Mixed${side}() { const text = "m"; return <span id="mk-${side.toLowerCase()}-mixed">{text}</span>; }
export function mixed${side}(): string { return "m${side}"; }
`,
  [`screens/${side}Screen.tsx`]: screen(side),
});

export const pruneFiles = {
  "screens/Home.tsx": `import { Show, usePlatform } from "@plasma-media/kiln";
import { TvScreen } from "./TvScreen";
import { WebScreen } from "./WebScreen";
import { MixedTv, mixedTv } from "./MixedTv";
import { MixedWeb, mixedWeb } from "./MixedWeb";
import s from "./Shared.module.css";

export function Home() {
  const platform = usePlatform();
  const android = platform === "android";
  const other = !android;
  return <div class={[s.base, { [s.web]: other, [s.tv]: android }]}>
    {android ? <TvScreen /> : <WebScreen />}
    <Show when={android} fallback={<><MixedWeb /><span>{mixedTv()}</span></>}>
      <MixedTv />
      <span>{mixedWeb()}</span>
    </Show>
  </div>;
}
`,
  "screens/Pair.tsx": `import p from "./Pair.module.css";
export function PairTv() { return <div class={p.tv} id="mk-tv-pair" />; }
export function PairWeb() { return <div class={p.web} id="mk-web-pair" />; }
`,
  "screens/Pair.module.css": `.tv { width: 4px; border-top-color: ${colors.Tv}; }
.web { width: 5px; border-top-color: ${colors.Web}; }
`,
  "screens/Shared.module.css": `.base { display: flex; }
.column { display: flex; }
.tv { color: ${colors.Tv}; animation: spin-tv 1s; }
.web { color: ${colors.Web}; animation: spin-web 1s; }
.base:focus, .web:focus { opacity: 0.5; }
.unused { width: 7px; }
@keyframes spin-tv { from { background-color: ${frameColors.Tv}; } to { opacity: 1; } }
@keyframes spin-web { from { background-color: ${frameColors.Web}; } to { opacity: 1; } }
`,
  "barrel.ts": `export { barrelTv } from "./barrelTv";
export { barrelWeb } from "./barrelWeb";
export { shared } from "./common";
`,
  "common.ts": `export function shared(): string { return "mk-common"; }
`,
  // Nobody imports it: the host may call it.
  "screens/Alone.tsx": `export function Alone() { const text = "mk-alone"; return <span>{text}</span>; }
`,
  ...logic("Tv"), ...logic("Web"),
};

export function writePruneProject(directory, files = pruneFiles) {
  writePlatformProject(directory, {}, files);
}
