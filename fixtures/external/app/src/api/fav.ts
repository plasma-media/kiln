import { outer } from "@lib/fav";

export function inner(): string {
  return outer();
}
