/// <reference path="./css.d.ts" />
import type * as Kiln from "./index.d.ts";
declare global {
  const VirtualList: typeof Kiln.VirtualList;
  const FocusGroup: typeof Kiln.FocusGroup;
  const Loading: typeof Kiln.Loading;
  const Errored: typeof Kiln.Errored;
}
