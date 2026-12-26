// KILN-50: screens whose styles switch while their content has to stay: the field of Plasma, the
// same wrapper around a button, and a table of conditions, colours, properties and containers.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The declaration of one property in a given colour. */
export const properties = {
  Inset: colour => `box-shadow: inset 0 0 0 2px ${colour};`,
  Outer: colour => `box-shadow: 0 0 0 2px ${colour};`,
  Background: colour => `background-color: ${colour};`,
  Border: colour => `border: 2px solid ${colour};`,
  Gradient: colour => `background-image: linear-gradient(90deg, ${colour}, #000000);`,
  Color: colour => `color: ${colour};`,
  Transition: colour => `background-color: ${colour};`,
  // No colour: the lambda of a layer is enough, with and without a theme.
  Opacity: (colour, at) => `opacity: ${[0.8, 1, 0.5][at]};`,
  Transform: (colour, at) => `transform: translateX(${at + 1}px);`,
};

/** What makes the wrapper each container of Compose: its own style, the one of its child, and the call to find. */
export const wrappers = {
  Box: { css: "position: relative; display: block; width: 200px; height: 48px;", child: "position: absolute; left: 0; top: 0; width: 40px; height: 20px;", call: /\bBox\(modifier/ },
  Row: { css: "display: flex; width: 200px; height: 48px;", child: "width: 40px; height: 20px;", call: /\bRow\(modifier/ },
  Flex: { css: "display: flex; flex-wrap: wrap; width: 200px; height: 48px;", child: "width: 40px; height: 20px;", call: /\bKilnFlex\(/ },
  Constraints: { css: "display: flex; height: 48px;", child: "width: 50%; height: 20px;", call: /\bBoxWithConstraints\(/ },
};

const names = ["a", "b", "c"];
const literal = ["#ffff00", "#ff8080", "#80ff80"];

export const cases = [1, 2, 3].flatMap(conditions => [true, false].flatMap(themed =>
  Object.keys(properties).flatMap(property => Object.keys(wrappers).map(wrapper => ({
    name: `Switch${conditions}${themed ? "Themed" : "Literal"}${property}${wrapper}`, conditions, themed, property, wrapper,
  })))));

/** The first class is the themed one, as `.focused` under `.error` in the example. */
function caseFiles({ name, conditions, themed, property, wrapper }) {
  const used = names.slice(0, conditions);
  const css = [
    `.wrapper { ${wrappers[wrapper].css} ${property === "Transition" ? "transition: background-color 100ms linear;" : ""} }`,
    `.child { ${wrappers[wrapper].child} }`,
    ...used.map((each, at) => `.${each} { ${properties[property](themed && at === 0 ? "var(--accent)" : literal[at], at)} }`),
  ].join("\n");
  const source = `import { Probe } from "./Probe";
import styles from "./${name}.module.css";
import "./themes.module.css";

export function ${name}(props: { a: boolean; b: boolean; c: boolean; made: () => void; gone: () => void }) {
  return (
    <div class={[styles.wrapper, { ${used.map(each => `[styles.${each}]: props.${each}`).join(", ")} }]}>
      <div class={styles.child}><Probe made={props.made} gone={props.gone} /></div>
    </div>
  );
}
`;
  return [[`${name}.tsx`, source], [`${name}.module.css`, css]];
}

const probe = `import { createEffect, onCleanup } from "@plasma-media/kiln";

export function Probe(props: { made: () => void; gone: () => void }) {
  createEffect(() => 0, () => { props.made(); });
  onCleanup(() => props.gone());
  return <div />;
}
`;

const themes = `:root,
[data-theme="one"] { --accent: #ffff00; }
[data-theme="two"] { --accent: #00ffff; }
`;

// The example of the defect (input-dpad-entry), with the callbacks and the theme given by the test.
const field = `import { createSignal } from "@plasma-media/kiln";
import styles from "./Field.module.css";

export function Field(props: { error?: boolean; focus: () => void; blur: () => void }) {
  const [focused, setFocused] = createSignal(false);
  const [text, setText] = createSignal("");

  return (
    <div class={[styles.field, { [styles.focused]: props.error !== true && focused(), [styles.error]: props.error === true }]}>
      <input id="field" class={styles.input} value={text()} onInput={value => setText(value)}
        onFocus={() => { setFocused(true); props.focus(); }} onBlur={() => { setFocused(false); props.blur(); }} />
    </div>
  );
}
`;

const press = `import { createSignal } from "@plasma-media/kiln";
import styles from "./Field.module.css";

export function Press(props: { error?: boolean; focus: () => void; blur: () => void }) {
  const [focused, setFocused] = createSignal(false);

  return (
    <div class={[styles.field, { [styles.focused]: props.error !== true && focused(), [styles.error]: props.error === true }]}>
      <button id="field" class={styles.input}
        onFocus={() => { setFocused(true); props.focus(); }} onBlur={() => { setFocused(false); props.blur(); }} />
    </div>
  );
}
`;

const home = (name, child) => `import { FocusGroup } from "@plasma-media/kiln";
import { ${child} } from "./${child}";
import styles from "./Field.module.css";
import "./themes.module.css";

export function ${name}(props: { theme: "one" | "two"; error?: boolean; focus: () => void; blur: () => void }) {
  return (
    <div class={styles.screen} data-theme={props.theme}>
      <FocusGroup id="top" kind="rail" class={styles.col} down="fields" targets={["a"]} initialFocus="a">
        <button id="a" class={styles.button} />
      </FocusGroup>
      <FocusGroup id="fields" kind="rail" class={styles.col} up="top" targets={["field"]}>
        <${child} error={props.error} focus={props.focus} blur={props.blur} />
      </FocusGroup>
    </div>
  );
}
`;

const fieldCss = `.screen { display: flex; flex-direction: column; row-gap: 16px; padding: 24px; width: 100%; height: 100%; background-color: #000000; color: #ffffff; }
.col { display: flex; flex-direction: column; width: 400px; }
.button { display: flex; height: 48px; background-color: #333333; }
.button:focus-visible { background-color: #008800; }
.field { display: flex; align-items: center; height: 48px; padding: 0 14px; background-color: #222222; }
.focused { box-shadow: inset 0 0 0 2px var(--accent); }
.input { flex: 1; min-width: 0; height: 32px; border: 0; background-color: transparent; color: #ffffff; }
.input:focus-visible { outline: 0; }
.error { box-shadow: inset 0 0 0 2px #ff8080; }
`;

// KILN-49: the choice with lambdas which the author writes, not one of the styles. Every form is an
// attribute of a node with content; \`chosen\` hears which function or label the node holds now.
export const choices = {
  Handlers: `onClick={props.a ? (props.b ? props.f : props.g) : props.h}`,
  Lambdas: `onClick={props.a ? (props.b ? () => props.chosen("1") : () => props.chosen("2")) : () => props.chosen("3")}`,
  Deeper: `onClick={props.a ? (props.b ? (props.c ? () => props.chosen("1") : () => props.chosen("2")) : props.g) : () => props.chosen("3")}`,
  Focus: `onClick={props.f} onFocus={props.a ? (props.b ? () => props.chosen("1") : () => props.chosen("2")) : () => props.chosen("3")}`,
  Label: `onClick={props.f} aria-label={props.a ? (props.b ? props.items.map(item => item + props.one).join() : props.items.join()) : props.items.filter(item => item !== props.one).join()}`,
  Call: `onClick={props.f} aria-label={props.a ? (props.b ? pick(() => props.one) : props.two) : pick(() => props.three)}`,
  And: `onClick={props.f} aria-label={props.a && (props.b && pick(() => props.one) === props.one || pick(() => props.two) === props.three) ? props.one : props.two}`,
  AndNested: `onClick={props.f} aria-label={props.a ? (props.b && pick(() => props.one) === props.one ? props.one : props.two) : props.three}`,
  OneCall: `onClick={props.f} aria-label={props.a ? (props.b ? pick(() => props.one) : props.two) : props.three}`,
  NullishChoice: `onClick={props.f} aria-label={props.maybe ?? (props.b ? pick(() => props.two) : props.three)}`,
  OneLambda: `onClick={props.a ? (props.b ? () => props.chosen("1") : props.g) : props.h}`,
  Nullish: `onClick={props.f} aria-label={props.a ? (props.maybe ?? pick(() => props.one)) : props.three}`,
};

const probeItems = `items: string[]; maybe?: string; one: string; two: string; three: string; f: () => void; g: () => void; h: () => void;
  chosen: (value: string) => void; a: boolean; b: boolean; c: boolean; made: () => void; gone: () => void`;

const picker = `function pick(read: () => string): string { return read(); }`;

function choiceFiles([name, attributes]) {
  const own = `import { Probe } from "./Probe";
import styles from "./Choice.module.css";

${picker}

export function Choice${name}(props: { ${probeItems} }) {
  return (
    <div class={styles.screen}>
      <button class={styles.target} id="target" ${attributes}><Probe made={props.made} gone={props.gone} /></button>
      <div class={styles.after}><Probe made={props.made} gone={props.gone} /></div>
    </div>
  );
}
`;
  return [[`Choice${name}.tsx`, own]];
}

// The same choices as the text inside a node.
export const texts = {
  Text: `{props.a ? (props.b ? pick(() => props.one) : props.two) : props.three}`,
  TextAnd: `{props.a && (props.b && pick(() => props.one) === props.one) ? props.one : props.two}`,
};

function textFiles([name, text]) {
  const own = `import { Probe } from "./Probe";
import styles from "./Choice.module.css";

${picker}

export function Choice${name}(props: { ${probeItems} }) {
  return (
    <div class={styles.screen}>
      <button class={styles.target} id="target" onClick={props.f}><Probe made={props.made} gone={props.gone} /><span>${text}</span></button>
      <div class={styles.after}><Probe made={props.made} gone={props.gone} /></div>
    </div>
  );
}
`;
  return [[`Choice${name}.tsx`, own]];
}

// The same choice as the property of a component.
const choiceProp = `import { Probe } from "./Probe";
import styles from "./Choice.module.css";

function Target(props: { pick: () => void; label: string; made: () => void; gone: () => void }) {
  return <button class={styles.target} id="target" aria-label={props.label} onClick={() => props.pick()}><Probe made={props.made} gone={props.gone} /></button>;
}

export function ChoiceProp(props: { ${probeItems} }) {
  return (
    <div class={styles.screen}>
      <Target label={props.a ? (props.b ? props.items.map(item => item).join() : props.two) : props.three}
        pick={props.a ? (props.b ? () => props.chosen("1") : props.g) : props.h}
        made={props.made} gone={props.gone} />
      <div class={styles.after}><Probe made={props.made} gone={props.gone} /></div>
    </div>
  );
}
`;

const choiceCss = `.screen { display: flex; flex-direction: column; width: 200px; height: 100px; }
.target { display: flex; height: 40px; }
.after { display: flex; height: 20px; }
`;

export const choiceNames = [...Object.keys(choices), ...Object.keys(texts), "Prop"];

export const screens = ["FieldHome", "PressHome", ...cases.map(each => each.name), ...choiceNames.map(name => `Choice${name}`)];

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

/** A whole Kiln project: `kiln.config.json`, `tsconfig.json` and the screens. */
export function writeSwitchScreens(directory) {
  const target = join(directory, "src/screens");
  mkdirSync(target, { recursive: true });
  writeFileSync(join(directory, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      target: "ES2022", module: "ESNext", moduleResolution: "Bundler", jsx: "preserve", jsxImportSource: "@plasma-media/kiln", strict: true, noEmit: true,
      paths: { "@plasma-media/kiln": [join(repoRoot, "core/api/index.d.ts")], "@plasma-media/kiln/jsx-runtime": [join(repoRoot, "core/api/jsx-runtime.d.ts")] },
    },
    include: ["src/**/*", join(repoRoot, "core/api/css.d.ts")],
  }));
  writeFileSync(join(directory, "kiln.config.json"), JSON.stringify({
    version: 1, sourceRoot: "src", tsconfig: "tsconfig.json", outDir: "out",
  }));
  const files = [["Probe.tsx", probe], ["themes.module.css", themes], ["Field.module.css", fieldCss], ["Field.tsx", field], ["Press.tsx", press],
    ["FieldHome.tsx", home("FieldHome", "Field")], ["PressHome.tsx", home("PressHome", "Press")], ...cases.flatMap(caseFiles),
    ["Choice.module.css", choiceCss], ["ChoiceProp.tsx", choiceProp], ...Object.entries(choices).flatMap(choiceFiles), ...Object.entries(texts).flatMap(textFiles)];
  for (const [file, source] of files) writeFileSync(join(target, file), source);
}
