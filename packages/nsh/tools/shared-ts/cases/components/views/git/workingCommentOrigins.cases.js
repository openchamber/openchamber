import { describe, expect, test } from "bun:test";
import { STAGED_ORIGIN, WORKING_ORIGIN } from "@/components/views/git/workingCommentOrigins";

describe("working comment origins", () => {
  test("values", () => {
    expect({ WORKING_ORIGIN, STAGED_ORIGIN });
  });
});
