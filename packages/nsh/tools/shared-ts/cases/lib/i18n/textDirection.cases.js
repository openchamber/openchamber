import { describe, expect, test } from "bun:test";
import { dominantTextDirection, hasRightToLeftText, isolateInsertedText, proseTextDirection } from "@/lib/i18n/textDirection";
const samples = [
  "",
  "plain English",
  "שלום עולם",
  "مرحبا بالعالم",
  "ܫܠܡܐ",
  "ދިވެހި",
  "ߒߞߏ",
  "\uD83A\uDD00\uD83A\uDD23\uD83A\uDD24\uD83A\uDD22\uD83A\uDD25",
  "ࠀࠁࠂ",
  "ࡀࡁࡂ",
  "12345 — 6",
  "Ünïcödé café",
  "日本語のテキスト",
  "emoji \uD83D\uDC4B\uD83C\uDFFD only",
  "mixed שלום and English words here",
  "عربي text عربي",
  "ZWNJ می‌خواهم"
];

describe("hasRightToLeftText", () => {
  for (const sample of samples) {
    test(JSON.stringify(sample), () => {
      expect(hasRightToLeftText(sample));
    });
  }
});

describe("isolateInsertedText", () => {
  for (const value of ["", "42", "Bohdan", "שלום", "a/b.ts", "—", "Ünï"]) {
    test(`${JSON.stringify(value)} in a left-to-right sentence`, () => {
      expect(isolateInsertedText(value, false));
    });
    test(`${JSON.stringify(value)} in a right-to-left sentence`, () => {
      expect(isolateInsertedText(value, true));
    });
  }
});

describe("dominantTextDirection", () => {
  test("no texts", () => {
    expect(dominantTextDirection());
  });
  test("null and empty texts", () => {
    expect(dominantTextDirection(null, undefined, ""));
  });
  test("each sample alone", () => {
    expect(samples.map((sample) => dominantTextDirection(sample)));
  });
  test("an even split leans right to left", () => {
    expect(dominantTextDirection("one two", "שלום עולם"));
  });
  test("a right-to-left minority", () => {
    expect(dominantTextDirection("one two three", "שלום"));
  });
  test("digits and punctuation carry no words", () => {
    expect(dominantTextDirection("123 456", "— !"));
  });
});

describe("proseTextDirection", () => {
  test("each sample", () => {
    expect(samples.map((sample) => proseTextDirection(sample)));
  });
  test("inline code and links do not count", () => {
    expect(proseTextDirection("שלום `const value = 1` https://example.com/path עולם"));
  });
  test("mostly code around one Hebrew word", () => {
    expect(proseTextDirection("`a` `b` `c` שלום"));
  });
  test("English words around Arabic", () => {
    expect(proseTextDirection("open the file مرحبا in the editor"));
  });
  test("punctuation glued to words", () => {
    expect(proseTextDirection("(שלום), [עולם]! hello."));
  });
  test("only digits", () => {
    expect(proseTextDirection("2026 12 10"));
  });
});
