import { createSignal } from "@plasma-media/kiln";

export function useCounter(initial = 10, step?: number): {
  count: () => number;
  inc: () => void;
} {
  const [count, setCount] = createSignal(initial);
  const inc = (): void => {
    setCount(c => c + (step ?? 1));
  };
  return { count, inc };
}

export const useArrowCounter = (initial = 5): () => number => {
  const [count] = createSignal(initial);
  return count;
};
