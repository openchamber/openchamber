import { describe, expect, test } from "bun:test";
import {
  EXECUTION_FORK_DEFAULT_INSTRUCTIONS,
  EXECUTION_FORK_GOAL_INSTRUCTIONS,
  MULTIRUN_EXECUTION_FORK_PROMPT_META_TEXT,
  composeForkSessionMessage
} from "@/lib/messages/executionMeta";

describe("constants", () => {
  test("texts", () => {
    expect([MULTIRUN_EXECUTION_FORK_PROMPT_META_TEXT, EXECUTION_FORK_DEFAULT_INSTRUCTIONS, EXECUTION_FORK_GOAL_INSTRUCTIONS]);
  });
});

describe("composeForkSessionMessage", () => {
  test("default instructions", () => {
    expect(composeForkSessionMessage(EXECUTION_FORK_DEFAULT_INSTRUCTIONS, "Plan: do X"));
  });
  test("instructions are trimmed", () => {
    expect(composeForkSessionMessage(`  
 do it 
	`, "content"));
  });
  test("content is kept as is", () => {
    expect(composeForkSessionMessage("go", `  padded

content  `));
  });
  test("empty parts", () => {
    expect(composeForkSessionMessage("", ""));
  });
  test("unicode", () => {
    expect(composeForkSessionMessage("Зроби \uD83D\uDE80", "Вміст"));
  });
});
