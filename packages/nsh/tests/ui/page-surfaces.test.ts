import { expect, test } from "bun:test";

import { asksFor } from "../../src/web/page/surfaces";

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
