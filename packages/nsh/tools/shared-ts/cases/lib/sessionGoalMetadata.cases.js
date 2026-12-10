import { describe, expect, test } from "bun:test";
import { SESSION_GOAL_OBJECTIVE_CHAR_LIMIT, formatGoalTokens, getSessionGoal } from "@/lib/sessionGoalMetadata";
const withGoal = (goal) => ({ metadata: { openchamber: { goal } } });
const fullGoal = {
  id: "g1",
  objective: "  Ship the feature  ",
  objectiveFile: false,
  status: "active",
  tokenBudget: 120000.7,
  tokensUsed: 5000.9,
  turnsUsed: 3,
  statusReason: "running",
  evaluationProviderID: "p",
  evaluationModelID: "m",
  lastAccountedMessageID: "msg_1",
  createdAt: 1700000000000,
  updatedAt: 1700000001000
};

describe("getSessionGoal", () => {
  test("limit constant", () => {
    expect(SESSION_GOAL_OBJECTIVE_CHAR_LIMIT);
  });
  test("missing session or metadata", () => {
    expect([
      getSessionGoal(null),
      getSessionGoal(undefined),
      getSessionGoal({}),
      getSessionGoal({ metadata: [] }),
      getSessionGoal({ metadata: { openchamber: "x" } }),
      getSessionGoal({ metadata: { openchamber: {} } }),
      getSessionGoal(withGoal(null)),
      getSessionGoal(withGoal([fullGoal]))
    ]);
  });
  test("full goal", () => {
    expect(getSessionGoal(withGoal(fullGoal)));
  });
  test("every status", () => {
    expect(["active", "paused", "blocked", "budgetLimited", "complete", "done", "", 1].map((status) => getSessionGoal(withGoal({ ...fullGoal, status }))));
  });
  test("missing id or objective", () => {
    expect([
      getSessionGoal(withGoal({ ...fullGoal, id: "" })),
      getSessionGoal(withGoal({ ...fullGoal, id: 5 })),
      getSessionGoal(withGoal({ ...fullGoal, objective: "   " })),
      getSessionGoal(withGoal({ ...fullGoal, objective: undefined }))
    ]);
  });
  test("objective file without text", () => {
    expect([
      getSessionGoal(withGoal({ ...fullGoal, objective: "", objectiveFile: true })),
      getSessionGoal(withGoal({ ...fullGoal, objective: "", objectiveFile: "yes" }))
    ]);
  });
  test("long objective is cut", () => {
    const goal = getSessionGoal(withGoal({ ...fullGoal, objective: "я".repeat(6000) }));
    expect(goal?.objective.length);
  });
  test("token budget values", () => {
    expect([0, -5, 1.9, Number.NaN, Number.POSITIVE_INFINITY, "100", null].map((tokenBudget) => getSessionGoal(withGoal({ ...fullGoal, tokenBudget }))?.tokenBudget));
  });
  test("counts", () => {
    expect([0, -1, 2.8, Number.NaN, "3", undefined].map((value) => {
      const goal = getSessionGoal(withGoal({ ...fullGoal, tokensUsed: value, turnsUsed: value }));
      return [goal?.tokensUsed, goal?.turnsUsed];
    }));
  });
  test("minimal goal with defaults", () => {
    expect(getSessionGoal(withGoal({ id: "g", objective: "x", status: "paused" })));
  });
  test("wrong types fall back", () => {
    expect(getSessionGoal(withGoal({
      id: "g",
      objective: "x",
      status: "complete",
      statusReason: 1,
      evaluationProviderID: null,
      evaluationModelID: {},
      lastAccountedMessageID: [],
      createdAt: "1",
      updatedAt: Number.NaN
    })));
  });
});

describe("formatGoalTokens", () => {
  test("small", () => {
    expect([0, 1, 999, -5].map(formatGoalTokens));
  });
  test("thousands", () => {
    expect([1000, 1049, 1050, 9999, 9950].map(formatGoalTokens));
  });
  test("tens of thousands", () => {
    expect([1e4, 10499, 10500, 999499, 999999].map(formatGoalTokens));
  });
  test("millions", () => {
    expect([1e6, 1049999, 1050000, 25000000, 1000000000000].map(formatGoalTokens));
  });
});
