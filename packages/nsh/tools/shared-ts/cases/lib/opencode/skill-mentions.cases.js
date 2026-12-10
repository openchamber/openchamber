import { describe, expect, test } from "bun:test";
import { matchSkillMentions } from "@/lib/opencode/skill-mentions";
const known = [
  { id: "skill-1", name: "writer" },
  { id: "skill-2", name: "reviewer" },
  { id: "writer", name: "shadow" },
  { id: "skill-3", name: "Writer" }
];

describe("matchSkillMentions", () => {
  test("empty", () => {
    expect(matchSkillMentions([], known));
    expect(matchSkillMentions(["a"], []));
  });
  test("by name", () => {
    expect(matchSkillMentions(["writer", "reviewer"], known));
  });
  test("by id", () => {
    expect(matchSkillMentions(["skill-2"], known));
  });
  test("name match wins over id match", () => {
    expect(matchSkillMentions(["writer"], known));
  });
  test("case-sensitive", () => {
    expect(matchSkillMentions(["Writer", "REVIEWER"], known));
  });
  test("unresolved names, kept in order with duplicates", () => {
    expect(matchSkillMentions(["x", "y", "x"], known));
  });
  test("duplicate attachment by id is skipped", () => {
    expect(matchSkillMentions(["reviewer", "skill-2", "reviewer"], known));
  });
  test("attachment keeps the mentioned name", () => {
    expect(matchSkillMentions(["skill-1"], known));
  });
  test("mixed", () => {
    expect(matchSkillMentions(["shadow", "nope", "skill-3", "writer", ""], known));
  });
});
