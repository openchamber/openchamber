import { describe, expect, test } from "bun:test";
import { makeContentCacheKey } from "@/components/views/pierreDiff/contentCacheKey";

describe("makeContentCacheKey", () => {
  test("empty", () => {
    expect(makeContentCacheKey(""));
  });
  test("short strings", () => {
    expect(["a", "b", "hello world", `line1
line2
`].map(makeContentCacheKey));
  });
  test("exactly 400 characters", () => {
    expect(makeContentCacheKey("x".repeat(399) + "y"));
  });
  test("401 characters samples head and tail", () => {
    expect(makeContentCacheKey("a".repeat(200) + "MIDDLE" + "b".repeat(195)));
  });
  test("same head and tail, different middle", () => {
    const head = "h".repeat(200);
    const tail = "t".repeat(200);
    expect([makeContentCacheKey(`${head}one${tail}`), makeContentCacheKey(`${head}two${tail}`)]);
  });
  test("Unicode and emoji", () => {
    expect([makeContentCacheKey("привіт"), makeContentCacheKey("\uD83D\uDE80\uD83D\uDE80"), makeContentCacheKey("é")]);
  });
  test("long content", () => {
    expect(makeContentCacheKey(Array.from({ length: 5000 }, (_, index) => `line ${index}`).join(`
`)));
  });
});
