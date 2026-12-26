import { For, createSignal } from "@plasma-media/kiln";
import { paint } from "./typeNamesA";
import type { Alignment, Box, Color, KilnContext, List, Pair, Unit } from "./typeNamesA";
import type { Color as Again } from "./typeNamesA";
import { tint } from "./typeNamesB";
import type { Box as OtherBox, Color as OtherColor } from "./typeNamesB";
import type { Modifier as OtherModifier } from "./typeNamesB";
import type { Box as ReBox, Paint } from "./typeNamesRe";
import { TypeNamesPart } from "./TypeNamesPart";
import type { Dp, Modifier } from "./TypeNamesPart";

interface Row { id: string; box: Box; other: OtherBox }

function read(b: ReBox): string { return b.kind === "full" ? String(b.v) : "-"; }
function readOther(b: OtherBox): string { switch (b.kind) { case "full": return b.s; case "none": return "-"; } }

export function TypeNames() {
  const [color] = createSignal<Color>(paint(2));
  const [second] = createSignal<OtherColor>(tint("red"));
  const [mod, setMod] = createSignal<Modifier>({ kind: "thin" });
  const [rows] = createSignal<Row[]>([{ id: "a", box: { kind: "full", v: 3 }, other: { kind: "none" } }]);
  const dp: Dp = { value: 4 };
  const pair: Pair<Color> = { first: paint(5) };
  const align: Alignment = { kind: "left" };
  const context: KilnContext = { name: "n" };
  const list: List = { v: [1] };
  const unit: Unit = { u: 6 };
  const alpha: OtherModifier = { alpha: 1 };
  const summary = () => {
    const again: Again = color();
    const via: Paint = again;
    return `${via.size} ${pair.first.size} ${align.kind} ${context.name} ${list.v.length} ${unit.u} ${alpha.alpha}`;
  };
  return (
    <main>
      <button onClick={() => setMod({ kind: "wide", by: 7 })}>{summary()}</button>
      <For each={rows()}>{(row) => <p>{`${read(row.box)} ${readOther(row.other)}`}</p>}</For>
      <TypeNamesPart color={second()} dp={dp} mod={mod()} />
    </main>
  );
}
