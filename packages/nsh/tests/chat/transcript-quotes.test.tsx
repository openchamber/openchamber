import { signal } from "nsh";
import { expect, test } from "nsh/test";
import type { PartShownText } from "openchamber-native";
import { legacyChatQuoteAnchor } from "@/lib/chatQuoteAnchor";

import { createTranscriptQuotes, findCopied, shownPlace } from "../../src/stores/transcript-quotes";

const LIST: PartShownText = {
  text: "Added 5 locale files.English firstThen German",
  blocks: [{ at: 0, copied: 0 }, { at: 21, copied: 24 }, { at: 34, copied: 40 }],
};
const COPIED = "Added 5 locale files.\n• English first\n• Then German";

const openQuotes = () => {
  const revision = signal(0);
  const parts = new Map<string, PartShownText>([["a:0", LIST], ["a:2", { text: "Each file has the title.", blocks: [{ at: 0, copied: 0 }] }]]);
  const quotes = createTranscriptQuotes({
    revision,
    textPartsOf: (messageId) => [...parts.keys()].filter((partId) => partId.startsWith(`${messageId}:`)),
    partText: (partId) => parts.get(partId) ?? { text: "", blocks: [] },
  });
  const grow = (partId: string, text: string) => {
    parts.set(partId, { text, blocks: [{ at: 0, copied: 0 }] });
    revision.update((value) => value + 1);
  };
  return { quotes, grow };
};
const viewAt = (x: number, y: number) => ({ measure: async () => ({ pagePosition: { x, y } }) });

test("copied text is found in the shown text without its line breaks and list markers", () => {
  expect(findCopied(LIST.text, COPIED, 0)).toEqual({ start: 0, end: LIST.text.length });
  expect(findCopied(LIST.text, "5 locale ", 6)).toEqual({ start: 6, end: 15 });
  expect(findCopied(LIST.text, "not in the answer", 0)).toBe(null);
});

test("of equal passages the one the selection was made in is quoted", () => {
  expect(findCopied("one two one two one", "one", 9)).toEqual({ start: 8, end: 11 });
  expect(shownPlace(LIST, 45)).toBe(39);
});

test("a selection becomes the anchor React reads from the page, across an answer's text parts", () => {
  const { quotes } = openQuotes();
  expect(quotes.capture("a", "German\nEach file", { partId: "a:0", offset: 45 }, { partId: "a:2", offset: 9 })).toEqual({
    text: "GermanEach file",
    prefix: " locale files.English firstThen ",
    suffix: " has the title.",
    start: 39,
  });
});

test("a space selected at the end of the words is quoted, though the copied text leaves it out", () => {
  const { quotes } = openQuotes();
  expect(quotes.capture("a", "5 locale", { partId: "a:0", offset: 6 }, { partId: "a:0", offset: 15 })?.text).toBe("5 locale ");
});

test("a quote is marked in each part it covers, stays on its words as the answer grows, and goes with its comment", () => {
  const { quotes, grow } = openQuotes();
  const anchor = quotes.capture("a", "German\nEach file", { partId: "a:0", offset: 45 }, { partId: "a:2", offset: 9 });
  if (!anchor) throw new Error("no anchor");
  quotes.mark([{ id: "draft", messageId: "a", anchor, focused: false }]);
  expect(quotes.partHighlights("a:0")).toEqual([{ id: "draft", start: 39, end: 45, current: false }]);
  expect(quotes.partHighlights("a:2")).toEqual([{ id: "draft", start: 0, end: 9, current: false }]);

  grow("a:0", `First. ${LIST.text}`);
  expect(quotes.partHighlights("a:0")).toEqual([{ id: "draft", start: 46, end: 52, current: false }]);

  quotes.mark([]);
  expect(quotes.partHighlights("a:0")).toEqual([]);
  expect(quotes.partHighlights("a:2")).toEqual([]);
});

test("the mark under the pointer is found where the part is on the page", async () => {
  const { quotes } = openQuotes();
  quotes.reportLayout("a:0", viewAt(100, 50), [
    { id: "draft", left: 10, top: 0, width: 40, height: 20 },
    { id: "draft", left: 0, top: 20, width: 30, height: 20 },
  ]);
  expect(await quotes.markAt({ x: 120, y: 60 })).toEqual({ id: "draft", bounds: { origin: { x: 100, y: 50 }, size: { width: 50, height: 40 } } });
  expect(await quotes.markAt({ x: 102, y: 60 })).toBe(null);
  quotes.dropLayout("a:0");
  expect(await quotes.markAt({ x: 120, y: 60 })).toBe(null);
});

test("a quote saved without an anchor is found by its Markdown when it occurs once", () => {
  const { quotes } = openQuotes();
  expect(quotes.partOf({ messageId: "a", anchor: legacyChatQuoteAnchor("**Each file** has") })).toBe("a:2");
  expect(quotes.partOf({ messageId: "a", anchor: legacyChatQuoteAnchor("not in the answer") })).toBe(null);
});
