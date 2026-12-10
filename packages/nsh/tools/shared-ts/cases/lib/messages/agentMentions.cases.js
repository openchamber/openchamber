import { describe, expect, test } from "bun:test";
import { parseAgentMentions } from "@/lib/messages/agentMentions";
const agents = [
  { name: "build", mode: "primary" },
  { name: "explore", mode: "subagent" },
  { name: "review-pr", mode: "all" },
  { name: "c++", mode: "subagent" },
  { name: "nomode" }
];

describe("parseAgentMentions", () => {
  test("empty text", () => {
    expect(parseAgentMentions("", agents));
  });
  test("non-string text", () => {
    expect(parseAgentMentions(undefined, agents));
  });
  test("no agents", () => {
    expect(parseAgentMentions("@explore now", []));
  });
  test("only primary or modeless agents", () => {
    expect(parseAgentMentions("@build @nomode", [{ name: "build", mode: "primary" }, { name: "nomode" }]));
  });
  test("no at sign", () => {
    expect(parseAgentMentions("explore the code", agents));
  });
  test("mention at start", () => {
    expect(parseAgentMentions("@explore find the bug", agents));
  });
  test("mention mid-sentence", () => {
    expect(parseAgentMentions("please ask @explore about it", agents));
  });
  test("case-insensitive match keeps agent name", () => {
    expect(parseAgentMentions("ask @EXPLORE", agents));
  });
  test("primary agent is ignored", () => {
    expect(parseAgentMentions("@build it", agents));
  });
  test("preceded by a word char is skipped", () => {
    expect(parseAgentMentions("mail me at bob@explore", agents));
  });
  test("boundary punctuation before", () => {
    for (const prefix of ["(", "[", "{", '"', "'", "`", ",", ".", ";", ":", "\t", `
`, ")", "]", "}"]) {
      expect([prefix, parseAgentMentions(`x${prefix}@explore`, agents)]);
    }
  });
  test("not a whole word after", () => {
    expect(parseAgentMentions("@explorer", agents));
    expect(parseAgentMentions("@explore_x", agents));
    expect(parseAgentMentions("@explore-x", agents));
  });
  test("hyphenated name", () => {
    expect(parseAgentMentions("run @review-pr on 12", agents));
  });
  test("name with regexp specials", () => {
    expect(parseAgentMentions("@c++ help", agents));
    expect(parseAgentMentions("@c++", agents));
  });
  test("first agent in list wins over earlier text position", () => {
    expect(parseAgentMentions("@review-pr then @explore", agents));
  });
  test("several mentions of one agent keep the first", () => {
    expect(parseAgentMentions("@explore and again @explore", agents));
  });
  test("skipped occurrence then a valid one", () => {
    expect(parseAgentMentions("a@explore b @explore", agents));
  });
  test("unicode around", () => {
    expect(parseAgentMentions("привіт @explore \uD83D\uDE80", agents));
    expect(parseAgentMentions("привіт@explore", agents));
  });
});
