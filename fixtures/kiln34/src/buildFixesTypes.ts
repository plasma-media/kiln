export type Badge =
  | { kind: "a"; label: string }
  | { kind: "b"; count: number };

export type BigBadge =
  | { kind: "a"; label: string }
  | { kind: "b"; count: number }
  | { kind: "c"; extra: boolean };
