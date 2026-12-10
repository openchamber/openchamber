import { describe, expect, test } from "bun:test";
import { replaceWithCaret } from "@/components/chat/composer/editor/documentEdits";
const fakeState = (doc) => ({
  doc: { length: doc.length },
  changes: ({ from, to, insert }) => ({
    from,
    to,
    insert,
    newLength: doc.length - (to - from) + insert.replace(/\r\n/g, `
`).length
  })
});

describe("replaceWithCaret", () => {
  test("insert into empty doc", () => {
    expect(replaceWithCaret(fakeState(""), 0, 0, "hello"));
  });
  test("replace a range", () => {
    expect(replaceWithCaret(fakeState("abcdef"), 1, 4, "XY"));
  });
  test("delete a range", () => {
    expect(replaceWithCaret(fakeState("abcdef"), 2, 5, ""));
  });
  test("CRLF insert is normalized", () => {
    expect(replaceWithCaret(fakeState("ab"), 1, 1, `x\r
y\r
z`));
  });
  test("emoji insert", () => {
    expect(replaceWithCaret(fakeState("hi"), 2, 2, "\uD83D\uDC4B\uD83C\uDFFD ok"));
  });
  test("explicit caret inside", () => {
    expect(replaceWithCaret(fakeState("abcdef"), 0, 6, "xyz", { anchor: 1, head: 2 }));
  });
  test("explicit caret clamped high", () => {
    expect(replaceWithCaret(fakeState("abcdef"), 0, 6, "xyz", { anchor: 99, head: 50 }));
  });
  test("explicit caret clamped low", () => {
    expect(replaceWithCaret(fakeState("abc"), 0, 0, "", { anchor: -5, head: -1 }));
  });
  test("insert at end", () => {
    expect(replaceWithCaret(fakeState("abc"), 3, 3, `
`));
  });
});
