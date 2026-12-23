/**
 * Проверочная третья цель (KILN-18-7): печатает дерево экрана текстом.
 * Поддерживает только `Box`, `Text`, `Show`, `For`; остальное объявляет
 * неподдержанным. Файлов `core` не меняет — доказательство контракта.
 */
import { capabilities, type Capability, type KilnTarget, type SupportStatus, type TargetInput } from "@plasma-media/kiln-core/target";
import { safeIdentifier } from "@plasma-media/kiln-core/ir";
import type { UiNode } from "@plasma-media/kiln-core/parse";

const supported = new Set<Capability>(["Box", "Text", "Show", "For"]);

function textOf(node: Extract<UiNode, { kind: "tag" }>): string {
  const parts: string[] = [];
  const walk = (child: UiNode): void => {
    if (child.kind === "value" && child.expression.kind === "stringLiteral") parts.push(child.expression.value);
    else if (child.kind === "tag" || child.kind === "fragment") child.children.forEach(walk);
  };
  node.children.forEach(walk);
  return parts.join("");
}

function render(node: UiNode, depth: number, lines: string[]): void {
  const pad = "  ".repeat(depth);
  switch (node.kind) {
    case "tag":
      lines.push(`${pad}${node.name}${node.name === "Text" && textOf(node) ? ` "${textOf(node)}"` : ""}`);
      node.children.forEach(child => render(child, depth + 1, lines));
      break;
    case "fragment": node.children.forEach(child => render(child, depth, lines)); break;
    case "conditional":
      lines.push(`${pad}Conditional`);
      render(node.yes, depth + 1, lines);
      render(node.no, depth + 1, lines);
      break;
    case "callback": render(node.body, depth + 1, lines); break;
    case "slot": lines.push(`${pad}Slot ${node.name}`); break;
    case "value": break;
  }
}

export const outline: KilnTarget = {
  id: "outline",
  capabilities: Object.fromEntries(
    capabilities.map(capability => [capability,
      supported.has(capability) ? "implemented" as SupportStatus
        : { unsupported: "цель outline печатает только Box, Text, Show, For" }]),
  ) as Record<Capability, SupportStatus>,
  cssSupport: () => "implemented",
  check: () => [],
  emit(input: TargetInput): Map<string, string> {
    const outputs = new Map<string, string>();
    for (const view of input.views) {
      for (const component of view.components) {
        const lines: string[] = [component.name];
        render(component.body, 0, lines);
        outputs.set(`outline/${safeIdentifier(component.name)}.txt`, lines.join("\n") + "\n");
      }
    }
    return outputs;
  },
};