import type { Movie } from "../shapes";
import { firstIds } from "../shelf";

export default function Types() {
  const movie: Movie = { id: "a", tag: { label: "new" } };
  return <span>{firstIds({ movies: [movie] }).length}</span>;
}
