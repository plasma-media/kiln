import type { Token } from "./syntax.ts";

interface Quantity {
  scalar?: number;
  dp: number;
  percent: number;
}

/**
 * The value of `calc()` as coefficients of `px` and `%`; nothing for an expression which is not a length. The one
 * arithmetic of the project: the grammar, the measurements and the targets ask it.
 */
export function calculate(tokens: Token[]): { dp: number; percent: number } | undefined {
  const result = evaluate(tokens);
  // A number is not a length, `calc(0)` included (Chromium drops the declaration).
  if (!result || result.scalar !== undefined || !Number.isFinite(result.dp) || !Number.isFinite(result.percent)) return;
  return { dp: exact(result.dp), percent: exact(result.percent) };
}

/** What is left of `100px - 100px / 3 * 3` is zero, not `1.4e-14`. */
const exact = (value: number) => Math.abs(value) < 1e-9 ? 0 : value;

/** A term of the expression: parentheses and a nested `calc()` may be a number. */
function evaluate(tokens: Token[]): Quantity | undefined {
  let index = 0;
  const scalar = (value: number): Quantity => ({ scalar: value, dp: 0, percent: 0 });
  const scale = (q: Quantity, factor: number): Quantity => q.scalar === undefined
    ? { dp: q.dp * factor, percent: q.percent * factor } : scalar(q.scalar * factor);

  function atom(): Quantity | undefined {
    const token = tokens[index++];
    if (!token) return;
    if (token.kind === "group" && ["(", "calc"].includes(token.text.toLowerCase())) return evaluate(token.children!);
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
  return result;
}
