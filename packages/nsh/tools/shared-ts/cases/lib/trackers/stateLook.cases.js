import { describe, expect, test } from "bun:test";
import {
  isSettledTrackerState,
  trackerIssueLook,
  trackerStateCategoryRank,
  trackerStateGlyph
} from "@/lib/trackers/stateLook";
const CATEGORIES = ["triage", "backlog", "todo", "in-progress", "done", "canceled"];

describe("trackerStateGlyph", () => {
  test("every category", () => {
    expect(CATEGORIES.map(trackerStateGlyph));
  });
  test("null", () => {
    expect(trackerStateGlyph(null));
  });
  test("undefined", () => {
    expect(trackerStateGlyph(undefined));
  });
});

describe("trackerIssueLook", () => {
  test("every category", () => {
    expect(CATEGORIES.map(trackerIssueLook));
  });
});

describe("isSettledTrackerState", () => {
  test("every category", () => {
    expect(CATEGORIES.map(isSettledTrackerState));
  });
  test("null", () => {
    expect(isSettledTrackerState(null));
  });
  test("undefined", () => {
    expect(isSettledTrackerState(undefined));
  });
});

describe("trackerStateCategoryRank", () => {
  test("every category", () => {
    expect(CATEGORIES.map(trackerStateCategoryRank));
  });
  test("null", () => {
    expect(trackerStateCategoryRank(null));
  });
  test("undefined", () => {
    expect(trackerStateCategoryRank(undefined));
  });
});
