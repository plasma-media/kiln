import { int, intAdd } from "@plasma-media/kiln-runtime-web";

export function area(s) {
  switch (s.kind) {
    case "circle": {
      return ((3.14 * s.r) * s.r);
    }
    case "rect": {
      return (s.w * s.h);
    }
  }
}

export function nextPage(p) {
  return intAdd(p, int(1));
}

