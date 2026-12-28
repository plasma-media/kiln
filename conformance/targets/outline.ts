/**
 * Проверочная третья цель (KILN-18-7): печатает дерево экрана текстом.
 * Поддерживает только `Box`, `Text`, `Show`, `For`; остальное объявляет
 * неподдержанным. Файлов `core` не меняет — доказательство контракта.
 */
import type { KilnTarget, TargetInput } from "@plasma-media/kiln-core/target";
import { safeIdentifier } from "@plasma-media/kiln-core/ir";
import type { UiNode } from "@plasma-media/kiln-core/parse";

const UNSUPPORTED = { unsupported: "цель outline печатает только Box, Text, Show, For" };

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
  platforms: ["outline"],
  capabilities: {
    Box: "implemented", Text: "implemented", Image: UNSUPPORTED, Svg: UNSUPPORTED, Button: UNSUPPORTED,
    Input: UNSUPPORTED, Scroll: UNSUPPORTED, Overlay: UNSUPPORTED,
    Show: "implemented", Switch: UNSUPPORTED, Match: UNSUPPORTED, For: "implemented",
    Loading: UNSUPPORTED, Errored: UNSUPPORTED,
    useQuery: UNSUPPORTED, useInfiniteQuery: UNSUPPORTED, useTranslation: UNSUPPORTED,
    useNavigate: UNSUPPORTED, useGoBack: UNSUPPORTED, useBackHandler: UNSUPPORTED, useKeyHandler: UNSUPPORTED,
    useRouteParams: UNSUPPORTED, useSearch: UNSUPPORTED, useRouteContext: UNSUPPORTED, logFrame: UNSUPPORTED,
    routes: UNSUPPORTED, translations: UNSUPPORTED, timers: UNSUPPORTED,
    virtualList: UNSUPPORTED, focus: UNSUPPORTED, inlineStyle: UNSUPPORTED, placeholder: UNSUPPORTED, fontFace: UNSUPPORTED,
    usePlatform: UNSUPPORTED, useTvMode: UNSUPPORTED, useWindowClass: UNSUPPORTED, setTvMode: UNSUPPORTED,
    createContext: UNSUPPORTED, useContext: UNSUPPORTED, useQueryClient: UNSUPPORTED,
  },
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