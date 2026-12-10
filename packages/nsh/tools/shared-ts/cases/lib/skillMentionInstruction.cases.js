import { describe, expect, test } from "bun:test";
import { buildSkillMentionInstruction } from "@/lib/skillMentionInstruction";

describe("buildSkillMentionInstruction", () => {
  test("no skills", () => {
    expect(buildSkillMentionInstruction([]));
  });
  test("one skill", () => {
    expect(buildSkillMentionInstruction(["deliver"]));
  });
  test("several skills", () => {
    expect(buildSkillMentionInstruction(["a", "b-c", "d_e"]));
  });
  test("empty and unicode names", () => {
    expect(buildSkillMentionInstruction(["", "навичка", "\uD83D\uDE42", "$x"]));
  });
});
