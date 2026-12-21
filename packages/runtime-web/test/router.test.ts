import assert from "node:assert/strict";
import test from "node:test";
import { createBrowserRouter, matchRoute, routeHref, type RouteSpec } from "../src/router.ts";

const routes: RouteSpec[] = [
  { path: "/", parent: null, params: [], search: {}, history: true },
  {
    path: "/title/$id",
    parent: "/",
    params: ["id"],
    search: {
      from: { kind: "string", optional: true },
      page: { kind: "number", optional: true },
      preview: { kind: "boolean", optional: true },
    },
    history: true,
  },
];

test("matchRoute rejects invalid numbers, hex literals, empty values, invalid booleans, and duplicate search params", () => {
  for (const invalid of [
    "https://example.com/title/abc?page=NaN",
    "https://example.com/title/abc?page=Infinity",
    "https://example.com/title/abc?page=-Infinity",
    "https://example.com/title/abc?page=1e309",
    "https://example.com/title/abc?page=",
    "https://example.com/title/abc?page=%20%20",
    "https://example.com/title/abc?page=0x10",
    "https://example.com/title/abc?page=0b10",
    "https://example.com/title/abc?page=0o10",
    "https://example.com/title/abc?page=1.0d",
    "https://example.com/title/abc?preview=yes",
    "https://example.com/title/abc?page=1&page=2",
    "https://example.com/unknown",
    "https://example.com/title/",
    "https://example.com/title/%E0%A4%A",
  ]) {
    assert.equal(matchRoute(routes, new URL(invalid)), undefined, invalid);
  }
  for (const [raw, expected] of [
    ["16", 16],
    ["-3.5", -3.5],
    [".5", 0.5],
    ["5.", 5],
    ["1e2", 100],
    ["%2042%20", 42],
  ] as const) {
    const matched = matchRoute(routes, new URL(`https://example.com/title/abc?page=${raw}`));
    assert.equal(matched?.search?.page, expected, raw);
  }
});

test("routeHref rejects non-finite numbers and round-trips path encoding with matchRoute", () => {
  for (const bad of [NaN, Infinity, -Infinity]) {
    assert.throws(() => routeHref(routes, { to: "/title/$id", params: { id: "a" }, search: { page: bad } }), RangeError);
  }
  for (const badId of ["", ".", ".."]) {
    assert.throws(() => routeHref(routes, { to: "/title/$id", params: { id: badId } }), RangeError);
  }
  const encoded = routeHref(routes, { to: "/title/$id", params: { id: "я +/%" }, search: { from: "a+b", page: 2, preview: true } });
  assert.equal(encoded, "/title/%D1%8F%20%2B%2F%25?from=a%2Bb&page=2&preview=true");
  const matched = matchRoute(routes, new URL(encoded, "https://example.com"));
  assert.equal(matched?.to, "/title/$id");
  assert.deepEqual({ ...matched?.params }, { id: "я +/%" });
  assert.deepEqual({ ...matched?.search }, { from: "a+b", page: 2, preview: true });
  assert.equal(matchRoute(routes, new URL("https://example.com/title/a+b"))?.params?.id, "a+b");
  const root = matchRoute(routes, new URL("https://example.com"));
  assert.equal(root?.to, "/");
  assert.deepEqual({ ...root?.params }, {});
  assert.deepEqual({ ...root?.search }, {});
});

test("createBrowserRouter rejects invalid initial URLs", () => {
  const fakeWindow = (href: string) => ({
    location: { href },
    history: { replaceState() {}, pushState() {}, go() {} },
    crypto: globalThis.crypto,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as Window;
  assert.throws(() => createBrowserRouter(routes, fakeWindow("https://example.com/title/abc?page=NaN")), RangeError);
  assert.throws(() => createBrowserRouter(routes, fakeWindow("https://example.com/title/abc?page=Infinity")), RangeError);
  assert.throws(() => createBrowserRouter(routes, fakeWindow("https://example.com/unknown")), RangeError);
});
