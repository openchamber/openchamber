import { describe, expect, test } from "bun:test";
import { sessionGoalMarkLabelKey, sessionGoalStatusColor, sessionGoalStatusLabelKey } from "@/lib/sessionGoalPresentation";

describe("session goal presentation tables", () => {
  test("status colors", () => {
    expect(sessionGoalStatusColor);
  });
  test("status label keys", () => {
    expect(sessionGoalStatusLabelKey);
  });
  test("mark label keys", () => {
    expect(sessionGoalMarkLabelKey);
  });
});
