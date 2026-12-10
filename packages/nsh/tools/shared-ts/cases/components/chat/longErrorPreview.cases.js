import { describe, expect, test } from "bun:test";
import { getLongErrorPreview } from "@/components/chat/longErrorPreview";

const repeat = (text, count) => text.repeat(count);
const sentence = "The provider could not complete the request. ";

describe("getLongErrorPreview", () => {
  test("short and boundary lengths are not collapsed", () => {
    expect(getLongErrorPreview(""));
    expect(getLongErrorPreview("Model unavailable"));
    expect(getLongErrorPreview(repeat("a", 1000)));
  });
  test("one character past the limit collapses to 400 characters", () => {
    expect(getLongErrorPreview(repeat("a", 1001)));
    expect(getLongErrorPreview(repeat(sentence, 30)));
  });
  test("a surrogate pair at the cut is not split", () => {
    const text = `${repeat("x", 399)}😀${repeat("y", 700)}`;
    expect(getLongErrorPreview(text));
    expect(getLongErrorPreview(text).length);
  });
  test("at most six lines, trailing space trimmed", () => {
    const lines = Array.from({ length: 40 }, (_, index) => `Failure ${index + 1}: ${sentence}`).join("\n");
    expect(getLongErrorPreview(lines));
    expect(getLongErrorPreview(`${repeat("word ", 79)}    \n${repeat("b", 1000)}`));
  });
  test("non-Latin text keeps its characters", () => {
    expect(getLongErrorPreview(repeat("تعذر إكمال الطلب. ", 70)));
    expect(getLongErrorPreview(repeat("请求失败。", 250)));
  });
});
