import { base } from "../app/src/api/base";
import { outer } from "./fav";

export function title(): string {
  return base() + outer();
}
