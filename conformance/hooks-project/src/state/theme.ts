import { createContext, createSignal, useContext } from "@plasma-media/kiln";
import type { Accessor } from "@plasma-media/kiln";

export type Favorites = { count: Accessor<number>; add: () => void };

export const FavoritesContext = createContext<Favorites>();
export const ThemeContext = createContext<string>("light");
export const PairContext = createContext<[Accessor<number>, () => void]>();
export const LabelContext = createContext<{ label: string }>();

export function createFavorites(start: number): Favorites {
  const [count, setCount] = createSignal(start);
  return { count, add: () => setCount(value => value + 1) };
}

export function useFavorites() {
  const favorites = useContext(FavoritesContext);
  const theme = useContext(ThemeContext);
  return { favorites, theme };
}
