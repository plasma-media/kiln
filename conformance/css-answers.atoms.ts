/** KILN-25: the values of the catalog a CSS answer is needed for. */
import { catalog } from "../core/style/index.ts";

const samples: Record<string, string[]> = {
  "<color>": ["#ff0000"],
  "<fraction>": ["0.5"],
  "<integer>": ["2"],
  "<nonnegative-number>": ["2"],
  "<positive-number>": ["2"],
  "<nonnegative-length>": ["10px"],
  "<length>": ["10px", "-10px"],
  "<nonnegative-length-percent>": ["10px", "10%"],
  "<nonnegative-length-percent-calc>": ["10px", "50%", "calc(100% - 100px)"],
  "<length-percent-calc>": ["10px", "50%", "calc(100% - 100px)"],
  "<text-length>": ["2px"],
  "<nonnegative-text-length>": ["20px"],
  "<font-weight-number>": ["600"],
  "<font-family-list>": ["monospace"],
  "<time>": ["100ms"],
  "<signed-time>": ["100ms"],
  "<easing>": ["linear", "ease", "ease-in-out", "cubic-bezier(0.2, 0, 0, 1)", "steps(4)"],
  "<keyframes-name>": [],
  "<interpolable-property>": ["width", "transform", "opacity", "background-color"],
  "<position>": ["center", "left top", "25% 75%"],
  "<transform-function>": ["translate(10px, 0)", "scale(1.5)", "rotate(30deg)", "skew(10deg)", "matrix(1, 0, 0, 1, 10, 0)"],
  "<shadow>": ["0 0 10px #0000ff", "inset 0 0 10px #0000ff", "0 4px 0 4px #0000ff"],
};

/** Grammars whose parts are not values on their own. */
const whole: Record<string, string[]> = {
  "animation": ["none"],
  "transition": ["none", "width 100ms linear"],
  "aspect-ratio": ["auto", "2", "4 / 3"],
  "background": ["#ff0000", "linear-gradient(90deg, #ff0000, #00ff00)"],
  "background-image": ["none", "linear-gradient(90deg, #ff0000, #00ff00)", "radial-gradient(#ff0000, #00ff00)"],
  "background-size": ["auto", "cover", "contain", "10px 10px", "50% 50%"],
  "border": ["2px solid #0000ff", "none", "0"],
  "border-top": ["4px solid #0000ff"],
  "border-left": ["4px solid #0000ff"],
  "border-bottom": ["4px solid #0000ff"],
  "clip-path": ["none", "polygon(0 0, 100% 0, 50% 100%)"],
  "filter": ["none", "brightness(50%)", "saturate(0)"],
  "flex": ["none", "auto", "1", "2 0 10px"],
  "font": ["20px monospace", "italic bold 20px/30px monospace"],
  "mask-image": ["none", "linear-gradient(to right, #000000, #00000000)"],
  "outline": ["0", "none"],
  "scroll-snap-type": ["none", "x mandatory", "y mandatory"],
  "transform": ["none", ...samples["<transform-function>"]],
  "box-shadow": ["none", ...samples["<shadow>"]],
};

export function cssValues(): [string, string][] {
  return Object.entries(catalog as Record<string, { grammar: string }>).flatMap(([property, { grammar }]) => {
    let values = whole[property];
    if (!values) {
      values = [...new Set((grammar.match(/<[a-z-]+>|[a-z][a-z0-9-]*/g) ?? [])
        .flatMap(token => token.startsWith("<") ? samples[token] ?? [`?${token}`] : [token]))];
    }
    return values.map(value => [property, value] as [string, string]);
  });
}
