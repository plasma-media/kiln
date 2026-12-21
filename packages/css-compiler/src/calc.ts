import type { Token } from "./syntax.ts";

interface Quantity {
  scalar?: number;
  dp: number;
  percent: number;
}

export function calculate(tokens: Token[]): { dp: number; percent: number } | undefined {
  let index = 0;
  const scalar = (value: number): Quantity => ({ scalar: value, dp: 0, percent: 0 });
  const scale = (q: Quantity, factor: number): Quantity => q.scalar === undefined
    ? { dp: q.dp * factor, percent: q.percent * factor } : scalar(q.scalar * factor);

  function atom(): Quantity | undefined {
    const token = tokens[index++];
    if (!token) return;
    if (token.kind === "group" && token.text === "(") return calculate(token.children!);
    if (token.kind === "number") return scalar(token.value!);
    if (token.unit === "px") return { dp: token.value!, percent: 0 };
    if (token.unit === "%") return { dp: 0, percent: token.value! };
  }

  function product(): Quantity | undefined {
    let left = atom();
    while (left && ["*", "/"].includes(tokens[index]?.text)) {
      const operator = tokens[index++].text;
      const right = atom();
      if (!right) return;
      if (operator === "/") {
        if (!right.scalar) return;
        left = scale(left, 1 / right.scalar);
      } else if (right.scalar !== undefined) {
        left = scale(left, right.scalar);
      } else if (left.scalar !== undefined) {
        left = scale(right, left.scalar);
      } else return;
    }
    return left;
  }

  let result = product();
  while (result && index < tokens.length) {
    const operator = tokens[index++];
    const factor = operator.text === "+" ? 1 : -1;
    if (!["+", "-"].includes(operator.text) || !operator.gap || !tokens[index]?.gap) return;
    const right = product();
    if (!right || (result.scalar === undefined) !== (right.scalar === undefined)) return;
    result = result.scalar === undefined
      ? { dp: result.dp + factor * right.dp, percent: result.percent + factor * right.percent }
      : scalar(result.scalar + factor * right.scalar!);
  }
  if (!result || (result.scalar !== undefined && result.scalar !== 0)
    || !Number.isFinite(result.dp) || !Number.isFinite(result.percent)) return;
  return { dp: result.dp, percent: result.percent };
}
