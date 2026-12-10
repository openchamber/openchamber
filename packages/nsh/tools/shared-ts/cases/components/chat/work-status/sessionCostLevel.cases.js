import { describe, expect, test } from "bun:test";
import { SESSION_COST_LEVEL_COLOR, sessionCostLevel, sessionCostLevelRank } from "@/components/chat/work-status/sessionCostLevel";
const thresholds = { warn: 1, critical: 5 };

describe("SESSION_COST_LEVEL_COLOR", () => {
  test("table", () => {
    expect(SESSION_COST_LEVEL_COLOR);
  });
});

describe("sessionCostLevel", () => {
  test("below warn", () => {
    expect(sessionCostLevel(0.5, thresholds));
  });
  test("zero", () => {
    expect(sessionCostLevel(0, thresholds));
  });
  test("negative", () => {
    expect(sessionCostLevel(-1, thresholds));
  });
  test("exactly warn", () => {
    expect(sessionCostLevel(1, thresholds));
  });
  test("between", () => {
    expect(sessionCostLevel(4.99, thresholds));
  });
  test("exactly critical", () => {
    expect(sessionCostLevel(5, thresholds));
  });
  test("above critical", () => {
    expect(sessionCostLevel(100, thresholds));
  });
  test("critical below warn", () => {
    expect(sessionCostLevel(2, { warn: 3, critical: 1 }));
  });
  test("zero thresholds", () => {
    expect(sessionCostLevel(0, { warn: 0, critical: 0 }));
  });
  test("NaN cost", () => {
    expect(sessionCostLevel(Number.NaN, thresholds));
  });
  test("Infinity cost", () => {
    expect(sessionCostLevel(Number.POSITIVE_INFINITY, thresholds));
  });
});

describe("sessionCostLevelRank", () => {
  test("critical", () => {
    expect(sessionCostLevelRank("critical"));
  });
  test("warn", () => {
    expect(sessionCostLevelRank("warn"));
  });
  test("null", () => {
    expect(sessionCostLevelRank(null));
  });
  test("undefined", () => {
    expect(sessionCostLevelRank(undefined));
  });
});
