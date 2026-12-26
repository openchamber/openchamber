import { expect, test } from "bun:test";

import { createTypeahead, findTyped, pageAmong, stepAmong } from "../../src/web/page/stepping";

test("the arrows go around the ends and pass over what cannot be chosen", () => {
  const enabled = [0, 2, 5];
  expect(stepAmong(enabled, 0, "next", 1)).toBe(2);
  expect(stepAmong(enabled, 5, "next", 1)).toBe(0);
  expect(stepAmong(enabled, 0, "previous", 1)).toBe(5);
  expect(stepAmong(enabled, 3, "next", 1)).toBe(5);
  expect(stepAmong(enabled, 3, "previous", 1)).toBe(2);
  expect([stepAmong(enabled, -1, "next", 1), stepAmong(enabled, -1, "previous", 1)]).toEqual([0, 5]);
  expect([stepAmong(enabled, 2, "first", 1), stepAmong(enabled, 2, "last", 1)]).toEqual([0, 5]);
  expect(stepAmong([], 0, "next", 1)).toBeUndefined();
});

test("a page counts places that can be chosen and stops at the ends", () => {
  const enabled = [0, 1, 3, 4, 6];
  expect(stepAmong(enabled, 0, "pageDown", 3)).toBe(4);
  expect(stepAmong(enabled, 4, "pageDown", 3)).toBe(6);
  expect(stepAmong(enabled, 6, "pageUp", 3)).toBe(1);
  expect(stepAmong(enabled, 1, "pageUp", 3)).toBe(0);
  expect([stepAmong(enabled, -1, "pageDown", 3), stepAmong(enabled, -1, "pageUp", 3)]).toEqual([0, 6]);
  expect([stepAmong([0, 1], 2, "pageUp", 1), stepAmong([1, 2], 0, "pageDown", 1)]).toEqual([1, 1]);
});

test("a page of a menu ends at the last item in view, then goes a view further", () => {
  const rows = (scrolled: number) => Array.from({ length: 10 }, (_, i) => ({ top: i * 20 - scrolled, bottom: i * 20 + 20 - scrolled }));
  const none = () => false;
  expect(pageAmong(rows(0), 80, none, 0, true)).toBe(3);
  expect(pageAmong(rows(0), 80, none, 3, true)).toBe(7);
  expect(pageAmong(rows(80), 80, none, 7, false)).toBe(4);
  expect(pageAmong(rows(80), 80, none, 4, false)).toBe(0);
  expect(pageAmong(rows(0), 80, (place) => place === 3, 0, true)).toBe(2);
  expect(pageAmong(rows(120), 80, none, 9, true)).toBeUndefined();
  expect(pageAmong(rows(0), 80, none, -1, true)).toBe(3);
});

test("typed letters make a prefix until a pause, and a space only goes on with one", () => {
  const typeahead = createTypeahead();
  expect(typeahead.push(" ", 0)).toBe("");
  expect(typeahead.push("N", 0)).toBe("n");
  expect(typeahead.push("e", 900)).toBe("ne");
  expect(typeahead.push(" ", 1800)).toBe("ne ");
  expect(typeahead.typing(2900)).toBe(false);
  expect(typeahead.push("z", 2900)).toBe("z");
});

test("a letter typed again goes on, a longer prefix keeps the place while it still fits", () => {
  const texts = ["Nepal", "Netherlands", undefined, "New Zealand", "Oman"];
  expect(findTyped(texts, -1, "n")).toBe(0);
  expect(findTyped(texts, 0, "nn")).toBe(1);
  expect(findTyped(texts, 3, "n")).toBe(0);
  expect(findTyped(texts, 1, "ne")).toBe(1);
  expect(findTyped(texts, 0, "new z")).toBe(3);
  expect(findTyped(texts, 0, "x")).toBeUndefined();
});
