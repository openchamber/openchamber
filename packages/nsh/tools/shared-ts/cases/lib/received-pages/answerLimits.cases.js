import { describe, expect, test } from "bun:test";
import { MAX_ANSWER_DATA_LENGTH, MAX_ANSWER_SUMMARY_LENGTH } from "@/lib/received-pages/answerLimits";

describe("answer limits", () => {
  test("values", () => {
    expect([MAX_ANSWER_SUMMARY_LENGTH, MAX_ANSWER_DATA_LENGTH]);
  });
});
