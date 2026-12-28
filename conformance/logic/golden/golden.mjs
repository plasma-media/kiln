import { int as __kiln_int, intAdd as __kiln_intAdd, kilnJsonDecode as __kiln_kilnJsonDecode, kilnJsonExpectField as __kiln_kilnJsonExpectField, kilnJsonExpectInt as __kiln_kilnJsonExpectInt, kilnJsonExpectObject as __kiln_kilnJsonExpectObject, kilnJsonExpectString as __kiln_kilnJsonExpectString } from "@plasma-media/kiln-runtime-web";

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
  step = (step ?? (__kiln_int(1)));
  return __kiln_intAdd(p, step);
}

export function pageDelta(a, b) {
  return __kiln_intAdd(a, b);
}

export function parseTitle(raw) {
  const res = __kiln_kilnJsonDecode(raw, (__jv) => ((__jo_1) => ({ "page": __kiln_kilnJsonExpectInt(__kiln_kilnJsonExpectField(__jo_1, "page", ("$" + ".page")), ("$" + ".page")), "title": __kiln_kilnJsonExpectString(__kiln_kilnJsonExpectField(__jo_1, "title", ("$" + ".title")), ("$" + ".title")) }))(__kiln_kilnJsonExpectObject(__jv, "$")));
  if (res.ok) {
    const __kiln_destr_1 = res.value;
    const title = __kiln_destr_1.title;
    return title;
  }
  return res.error;
}

