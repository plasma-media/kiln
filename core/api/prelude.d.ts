/// <reference path="./css.d.ts" />
import type * as Kiln from "./index.d.ts";
declare global {
  const Box: typeof Kiln.Box;
  const Button: typeof Kiln.Button;
  const Input: typeof Kiln.Input;
  const Scroll: typeof Kiln.Scroll;
  const VirtualList: typeof Kiln.VirtualList;
  const Overlay: typeof Kiln.Overlay;
  const FocusGroup: typeof Kiln.FocusGroup;
  const Loading: typeof Kiln.Loading;
  const Errored: typeof Kiln.Errored;
}
