import { describe, expect, test } from "bun:test";
import { FILE_TEXT_ENCODING_LABELS, parseFileTextEncoding } from "@/lib/api/files-api";

describe("FILE_TEXT_ENCODING_LABELS", () => {
  test("value", () => {
    expect(FILE_TEXT_ENCODING_LABELS);
  });
});

describe("parseFileTextEncoding", () => {
  test("known encodings", () => {
    expect(["utf-8", "windows-1252", "unknown"].map(parseFileTextEncoding));
  });
  test("null and empty", () => {
    expect([parseFileTextEncoding(null), parseFileTextEncoding("")]);
  });
  test("other spellings", () => {
    expect(["UTF-8", "utf8", "latin1", " utf-8", "windows-1251"].map(parseFileTextEncoding));
  });
});
