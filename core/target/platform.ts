import type { TargetInput } from "./index.ts";

/** Подставляет платформу сборки. */
export function foldPlatform(input: TargetInput, platform: string): TargetInput {
  return { ...input, platform };
}
