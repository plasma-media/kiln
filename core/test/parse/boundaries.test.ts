import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { analyze, updateBoundaries, type UiNode, type UpdateBoundary } from "../../parse/index.ts";

const project = resolve(import.meta.dirname, "../../../conformance/kiln85-project");
const views = analyze(resolve(project, "kiln.config.json"), [new URL("../../../cli/types.d.ts", import.meta.url)]).ui ?? [];
const boundaries = updateBoundaries(views);

/** The places of one component, in the order of the markup. */
function places(file: string, component: string): (UpdateBoundary & { at: string })[] {
  const found = views.find(module => module.file.endsWith(file))!.components.find(item => item.name === component)!;
  const out: (UpdateBoundary & { at: string })[] = [];
  const walk = (node: UiNode): void => {
    const boundary = boundaries.get(node);
    if (boundary) out.push({ at: node.kind === "tag" ? node.name : node.kind, ...boundary });
    if (node.kind === "tag") {
      node.children.forEach(walk);
      for (const value of Object.values(node.attributes)) if (value.kind === "node") walk(value.node);
    } else if (node.kind === "fragment") node.children.forEach(walk);
    else if (node.kind === "callback") walk(node.body);
    else if (node.kind === "conditional") [node.yes, node.no].forEach(walk);
  };
  walk(found.body);
  return out;
}

/** Outside of repeated items what is due follows from what would run. */
const place = (at: string, reads: UpdateBoundary["reads"], siblings: boolean, children: boolean) =>
  ({ at, reads, siblings, children, repeated: false, own: siblings, within: children });

test("a place which reads names what would run with it", () => {
  assert.deepEqual(places("BoundaryAudit.tsx", "Held"), [
    place("Box", ["class"], false, true),
    place("Text", ["content"], true, false),
    place("value", ["content"], true, false),
    place("Text", ["content"], true, false),
  ]);
});

test("an item which holds no list is a repeated place", () => {
  assert.deepEqual(places("BoundaryAudit.tsx", "Card").map(found => found.repeated), [true, true]);
  // A row holds a list: only the items of that list are repeated.
  assert.deepEqual(places("BoundaryAudit.tsx", "Shelf").map(found => `${found.at}:${found.repeated}`),
    ["Box:false", "Text:false", "Text:true", "Text:false"].filter(Boolean));
});

test("an item pays for the frame of its root at most", () => {
  const due = (component: string) => places("BoundaryAudit.tsx", component)
    .map(found => `${found.at}:${found.repeated}:${found.own}:${found.within}`);
  assert.deepEqual(due("Tile"), ["Box:true:false:true", "Text:true:false:false"]);
  // The badge is a part of the card: neither its root nor what is in it asks for anything.
  assert.deepEqual(due("Badge"), ["Box:true:false:false", "Text:true:false:false"]);
});

test("a component with one reading place and nothing else has nothing to spare", () => {
  assert.deepEqual(places("BoundaryAudit.tsx", "Still"), [place("Text", ["content"], false, false)]);
});

test("a component which shows a plain variable is left whole", () => {
  const hooks = resolve(import.meta.dirname, "../../../conformance/hooks-project");
  const modules = analyze(resolve(hooks, "kiln.config.json"), [new URL("../../../cli/types.d.ts", import.meta.url)]).ui!;
  const body = modules.find(module => module.file.endsWith("Once.tsx"))!.components.find(item => item.name === "Body")!;
  const found = updateBoundaries(modules);
  const any = (node: UiNode): boolean => found.has(node) || node.kind === "tag" && node.children.some(any);
  assert.equal(any(body.body), false);
});
