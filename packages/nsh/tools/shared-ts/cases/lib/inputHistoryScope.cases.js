import { describe, expect, test } from "bun:test";
import {
  DEFAULT_INPUT_HISTORY_LIMIT,
  DEFAULT_INPUT_HISTORY_SCOPE,
  MAX_INPUT_HISTORY_LIMIT,
  MIN_INPUT_HISTORY_LIMIT,
  isInputHistoryLimit,
  isInputHistoryScope
} from "@/lib/inputHistoryScope";

describe("constants", () => {
  test("defaults and bounds", () => {
    expect([DEFAULT_INPUT_HISTORY_SCOPE, DEFAULT_INPUT_HISTORY_LIMIT, MIN_INPUT_HISTORY_LIMIT, MAX_INPUT_HISTORY_LIMIT]);
  });
});

describe("isInputHistoryScope", () => {
  test("valid", () => {
    expect([isInputHistoryScope("global"), isInputHistoryScope("session")]);
  });
  test("invalid", () => {
    expect(["", "Global", " session", "project", null, undefined].map((v) => isInputHistoryScope(v)));
  });
});

describe("isInputHistoryLimit", () => {
  test("bounds", () => {
    expect([0, 1, 2, 40, 99, 100, 101, -1].map((v) => [v, isInputHistoryLimit(v)]));
  });
  test("non-integers", () => {
    expect([1.5, 99.999, Number.NaN, Number.POSITIVE_INFINITY, -0].map((v) => isInputHistoryLimit(v)));
  });
  test("null and undefined", () => {
    expect([isInputHistoryLimit(null), isInputHistoryLimit(undefined)]);
  });
});
