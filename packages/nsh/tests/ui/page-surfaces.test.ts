import { expect, test } from "bun:test";

import { asksFor, asksForAny, pageKeeps } from "../../src/web/page/surfaces";

test("the address turns surfaces on for one load, and without it all are off", () => {
  expect(asksFor("settings", "?page-dom=settings,chat")).toBe(true);
  expect(asksFor("sidebar", "?page-dom=settings,chat")).toBe(false);
  expect(asksFor("settings", "")).toBe(false);
  expect(asksFor("shell", "")).toBe(false);
});

test("the window's frame is drawn by the page only together with its sidebar", () => {
  expect(asksFor("shell", "?page-dom=shell")).toBe(false);
  expect(asksFor("shell", "?page-dom=shell,sidebar")).toBe(true);
  expect(asksFor("sidebar", "?page-dom=sidebar")).toBe(true);
});

test("the layer starts only if some surface is drawn by the page", () => {
  for (const search of ["", "?page-dom=", "?page-dom=none", "?page-dom=shell", "?page-dom=constructor"]) expect(asksForAny(search)).toBe(false);
  expect(asksForAny("?page-dom=none,git")).toBe(true);
});

test("a surface directly in the page's frame follows its own switch, and one inside another surface follows that one", () => {
  const inFrame = { paged: true, inFrame: true };
  expect(pageKeeps("chat", inFrame, "?page-dom=shell,sidebar,chat")).toBe(true);
  expect(pageKeeps("chat", inFrame, "?page-dom=shell,sidebar")).toBe(false);
  expect(pageKeeps("git", { paged: true, inFrame: false }, "?page-dom=context")).toBe(true);
  expect(pageKeeps("git", { paged: false, inFrame: false }, "?page-dom=context")).toBe(false);
  expect(pageKeeps("git", { paged: false, inFrame: false }, "?page-dom=git")).toBe(true);
});
