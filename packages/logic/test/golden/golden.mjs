import { int, intAdd, kilnJsonDecode, kilnJsonExpectField, kilnJsonExpectInt, kilnJsonExpectObject, kilnJsonExpectString } from "@plasma-media/kiln-runtime-web";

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

export function nextPage(p, step = null) {
  step = (step ?? (int(1)));
  return intAdd(p, step);
}

export function pageDelta(a, b) {
  return intAdd(a, b);
}

export function parseTitle(raw) {
  const res = kilnJsonDecode(raw, (__jv) => ((__jo_1) => ({ "page": kilnJsonExpectInt(kilnJsonExpectField(__jo_1, "page", ("$" + ".page")), ("$" + ".page")), "title": kilnJsonExpectString(kilnJsonExpectField(__jo_1, "title", ("$" + ".title")), ("$" + ".title")) }))(kilnJsonExpectObject(__jv, "$")));
  if (res.ok) {
    const __kiln_destr_1 = res.value;
    const title = __kiln_destr_1.title;
    return title;
  }
  return res.error;
}

