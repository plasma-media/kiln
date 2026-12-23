// KILN-24: screens whose motion is described by them alone, for both targets. Compose compiles them
// with generate-compiled-behaviour.mjs, Chromium with conformance/behaviour.mjs.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const screens = {
  // Item 1: `onLoad` once per `src`, also for a picture from the cache.
  Pictures: `import { Box, Image, Show } from "@plasma-media/kiln";
import s from "./Behaviour.module.css";
export function Pictures(props: { src: string; shown: boolean; onLoaded: (src: string) => void }) {
  return <Box id="root" class={s.root}>
    <Show when={props.shown}><Image src={props.src} alt="" class={s.picture} onLoad={() => props.onLoaded(props.src)} /></Show>
  </Box>;
}
`,
};

export const css = `
.root { width: 500px; height: 300px; }
.picture { width: 100px; height: 60px; }
`;

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

/** A whole Kiln project: `kiln.config.json`, `tsconfig.json` and the screens. */
export function writeBehaviourScreens(directory) {
  const target = join(directory, "src/screens");
  mkdirSync(target, { recursive: true });
  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", module: "ESNext", moduleResolution: "Bundler", jsx: "preserve", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repoRoot, "core/api/index.d.ts")] },
    },
    include: ["src/**/*", join(repoRoot, "core/api/css.d.ts")],
  }));
  writeFileSync(join(directory, "kiln.config.json"), JSON.stringify({
    version: 1, sourceRoot: "src", tsconfig: "tsconfig.json", outDir: "out",
  }));
  for (const [name, source] of Object.entries(screens)) writeFileSync(join(target, `${name}.tsx`), source);
  writeFileSync(join(target, "Behaviour.module.css"), css);
}
