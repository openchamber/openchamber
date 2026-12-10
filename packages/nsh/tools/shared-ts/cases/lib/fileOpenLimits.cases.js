import { describe, expect, test } from "bun:test";
import {
  MAX_DATA_PREVIEW_BYTES,
  MAX_OFFICE_PREVIEW_BYTES,
  MAX_OPEN_FILE_BYTES,
  MAX_OPEN_FILE_LINES,
  countLinesWithLimit
} from "@/lib/fileOpenLimits";

describe("constants", () => {
  test("limits", () => {
    expect([MAX_OPEN_FILE_LINES, MAX_OPEN_FILE_BYTES, MAX_OFFICE_PREVIEW_BYTES, MAX_DATA_PREVIEW_BYTES]);
  });
});

describe("countLinesWithLimit", () => {
  test("empty content", () => {
    expect(countLinesWithLimit("", 10));
    expect(countLinesWithLimit("", 0));
  });
  test("single line", () => {
    expect(countLinesWithLimit("abc", 10));
  });
  test("trailing newline", () => {
    expect(countLinesWithLimit(`a
`, 10));
  });
  test("several lines", () => {
    expect(countLinesWithLimit(`a
b
c`, 10));
  });
  test("only newlines", () => {
    expect(countLinesWithLimit(`


`, 10));
  });
  test("CRLF and lone CR", () => {
    expect(countLinesWithLimit(`a\r
b\r
c`, 10));
    expect(countLinesWithLimit("a\rb\rc", 10));
  });
  test("stops one past the limit", () => {
    expect(countLinesWithLimit(`1
2
3
4
5
6`, 3));
  });
  test("exactly at the limit", () => {
    expect(countLinesWithLimit(`1
2
3`, 3));
  });
  test("limit zero and negative", () => {
    expect(countLinesWithLimit(`a
b`, 0));
    expect(countLinesWithLimit(`a
b`, -1));
    expect(countLinesWithLimit("ab", 0));
  });
  test("unicode lines", () => {
    expect(countLinesWithLimit(`привіт
\uD83C\uDF0D
日本`, 10));
  });
  test("long content around the file limit", () => {
    const text = `x
`.repeat(MAX_OPEN_FILE_LINES + 5);
    expect(countLinesWithLimit(text, MAX_OPEN_FILE_LINES));
    expect(countLinesWithLimit(`x
`.repeat(MAX_OPEN_FILE_LINES - 1), MAX_OPEN_FILE_LINES));
  });
});
