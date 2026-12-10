import { describe, expect, test } from "bun:test";
import { PANEL_COMMAND_LENGTH, commandPreview, labelPreview } from "@/lib/opencode/toolRowPreview";

describe("constants", () => {
  test("panel length", () => {
    expect(PANEL_COMMAND_LENGTH);
  });
});

describe("commandPreview", () => {
  test("short single line", () => {
    expect(commandPreview("ls -la"));
  });
  test("first line only", () => {
    expect(commandPreview(`echo a
echo b
echo c`));
  });
  test("leading newline", () => {
    expect(commandPreview(`
second`));
  });
  test("empty", () => {
    expect(commandPreview(""));
  });
  test("CRLF keeps the CR", () => {
    expect(commandPreview(`a\r
b`));
  });
  test("cut at default max", () => {
    const out = commandPreview("x".repeat(500));
    expect([out.length, out.slice(-3)]);
    expect(commandPreview("y".repeat(400)).length);
  });
  test("custom max", () => {
    expect(commandPreview("abcdefghij", 5));
    expect(commandPreview("abcde", 5));
    expect(commandPreview("abcdef", PANEL_COMMAND_LENGTH));
  });
  test("does not split a surrogate pair", () => {
    expect(commandPreview("abcd\uD83D\uDE80efg", 5));
    expect(commandPreview("abc\uD83D\uDE80efg", 5));
    expect(commandPreview(`${"a".repeat(399)}\uD83D\uDE80tail`));
  });
  test("max one", () => {
    expect(commandPreview("abc", 1));
    expect(commandPreview("\uD83D\uDE80", 1));
  });
});

describe("labelPreview", () => {
  test("short", () => {
    expect(labelPreview("Read file"));
  });
  test("empty", () => {
    expect(labelPreview(""));
  });
  test("long is cut to 100", () => {
    const out = labelPreview("L".repeat(150));
    expect(out.length);
    expect(labelPreview("z".repeat(100)).length);
  });
  test("keeps newlines", () => {
    expect(labelPreview(`a
b`));
  });
  test("may split a surrogate pair", () => {
    expect(labelPreview(`${"a".repeat(99)}\uD83D\uDE80`));
  });
});
