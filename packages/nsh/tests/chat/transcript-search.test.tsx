import { expect, test } from "nsh/test";

import { visibleMiddle } from "../../src/chat/match-hold";
import { createTranscriptSearch, placeMatch } from "../../src/stores/transcript-search";

const OWNERS: Record<string, string> = { "q:0": "q", "a:0": "a", "a:2": "a", "o:0": "o" };
const COUNTS: Record<string, number> = { "q:0": 1, "a:0": 2, "a:2": 4 };

const open = () => createTranscriptSearch({
  ownerOfPart: (partId) => OWNERS[partId],
  textPartsOf: (messageId) => Object.keys(OWNERS).filter((partId) => OWNERS[partId] === messageId),
  countMatches: (partId) => COUNTS[partId] ?? 0,
});
const locator = (part: string, order: number) => ({ key: "m:a", part, row: 0, order });

test("a search marks the text parts of the messages it matches, and the current match in its part", () => {
  const search = open();
  expect(search.partSearch("q:0")).toBe(null);
  search.paint({ messageIds: ["q", "a"], terms: ["retry"], current: locator("a:2", 1) });
  expect(search.partSearch("q:0")).toEqual({ terms: ["retry"], current: null });
  expect(search.partSearch("a:0")).toEqual({ terms: ["retry"], current: null });
  expect(search.partSearch("a:2")).toEqual({ terms: ["retry"], current: 1 });
  expect(search.partSearch("o:0")).toBe(null);
  search.paint({ messageIds: [], terms: [], current: null });
  expect(search.partSearch("q:0")).toBe(null);
});

test("a match is placed across its message's text parts, drawn or not", () => {
  const search = open();
  expect(search.place("a", ["retry"], { kind: "index", index: 0 })).toEqual({ partId: "a:0", order: 0 });
  expect(search.place("a", ["retry"], { kind: "index", index: 3 })).toEqual({ partId: "a:2", order: 1 });
  expect(search.place("a", ["retry"], { kind: "last", index: 5 })).toEqual({ partId: "a:2", order: 3 });
  expect(search.place("a", ["retry"], { kind: "next", index: 2, from: locator("a:0", 1) })).toEqual({ partId: "a:2", order: 0 });
  expect(search.place("a", ["retry"], { kind: "previous", index: 1, from: locator("a:2", 0) })).toEqual({ partId: "a:0", order: 1 });
  expect(search.place("a", ["retry"], { kind: "shown", index: 2, locator: locator("a:2", 0) })).toEqual({ partId: "a:2", order: 0 });
  expect(search.place("o", ["retry"], { kind: "index", index: 0 })).toBe(null);
});

test("with more matches counted than shown, the last one stays and a step back moves from it", () => {
  const matches = [0, 1, 2].map((order) => ({ partId: "p", order }));
  expect(placeMatch(matches, { kind: "last", index: 4 })?.order).toBe(2);
  expect(placeMatch(matches, { kind: "next", index: 4, from: locator("p", 2) })?.order).toBe(2);
  expect(placeMatch(matches, { kind: "previous", index: 3, from: locator("p", 2) })?.order).toBe(1);
  expect(placeMatch(matches, { kind: "previous", index: 0, from: locator("p", 0) })?.order).toBe(0);
  expect(placeMatch(matches, { kind: "next", index: 1, from: locator("gone", 0) })?.order).toBe(1);
});

test("the current match is measured only as laid out in its own part", async () => {
  const search = open();
  let partId = "a:0";
  search.paint({ messageIds: ["a"], terms: ["retry"], current: locator("a:0", 1) });
  expect(await search.measureMatch({ partId: "a:0", order: 1 })).toBe(null);
  search.reportLayout({ partId: () => partId, order: 1, measure: () => Promise.resolve({ top: 40, height: 20 }) });
  expect(await search.measureMatch({ partId: "a:0", order: 1 })).toEqual({ top: 40, height: 20 });
  expect(await search.measureMatch({ partId: "a:0", order: 0 })).toBe(null);
  partId = "o:0";
  expect(await search.measureMatch({ partId: "a:0", order: 1 })).toBe(null);
});

test("the middle lies between the top fade and the composer", () => {
  expect(visibleMiddle({ top: 100, height: 800 }, 700)).toBe(424);
  expect(visibleMiddle({ top: 100, height: 800 }, null)).toBe(524);
  expect(visibleMiddle({ top: 100, height: 60 }, 120)).toBe(130);
});
