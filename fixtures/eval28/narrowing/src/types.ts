export type Out = { ok: true; id: string } | { ok: false; message: string };
export type State = { kind: "ready"; title: string } | { kind: "failed"; reason: string } | { kind: "idle" };
export type Duo = { kind: "a"; left: string } | { kind: "b"; right: string };
