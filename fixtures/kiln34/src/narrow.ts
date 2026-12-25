// KILN-37: values which TypeScript narrows to "not null", in a module of logic.
export interface Episode { episode: string; n: number | null; }
export type Step = { kind: "mark"; marked: Episode | null } | { kind: "idle" };
export type Holder = { f: Episode | null };

export function episode(name: string): Episode {
  return { episode: name, n: 2 };
}

export function marked(step: Step | null): string {
  if (step !== null && step.kind === "mark" && step.marked !== null) return step.marked.episode;
  return "-";
}
