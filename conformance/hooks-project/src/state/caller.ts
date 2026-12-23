import { twice } from "./loads";
import { all, defaulted, labelled } from "./session";

/** Plain logic: the web passes the signal of its own cancellation to the async functions it calls. */
export async function hidden(): Promise<string> {
  const a = await labelled("a");
  const b = await defaulted("b");
  const c = await all("c", "d");
  const d = await twice("e");
  return [a, b, c, d].join(",");
}
