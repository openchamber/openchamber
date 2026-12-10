import { describe, expect, test } from "bun:test";
import { prChecksDotColor, prChecksTooltip } from "@/components/chat/work-status/prChecks";
const t = (key, params) => `${key} ${JSON.stringify(params)}`;
const checks = (total, success, failure, pending) => ({ total, success, failure, pending });

describe("prChecksDotColor", () => {
  test("failure wins", () => {
    expect(prChecksDotColor(checks(3, 1, 1, 1)));
  });
  test("pending without failure", () => {
    expect(prChecksDotColor(checks(2, 1, 0, 1)));
  });
  test("all success", () => {
    expect(prChecksDotColor(checks(2, 2, 0, 0)));
  });
  test("no checks", () => {
    expect(prChecksDotColor(checks(0, 0, 0, 0)));
  });
  test("negative counts", () => {
    expect(prChecksDotColor(checks(0, 0, -1, -1)));
  });
});

describe("prChecksTooltip", () => {
  test("all three kinds", () => {
    expect(prChecksTooltip(checks(6, 3, 2, 1), t));
  });
  test("only success", () => {
    expect(prChecksTooltip(checks(4, 4, 0, 0), t));
  });
  test("only failure", () => {
    expect(prChecksTooltip(checks(1, 0, 1, 0), t));
  });
  test("pending and success", () => {
    expect(prChecksTooltip(checks(2, 1, 0, 1), t));
  });
  test("nothing", () => {
    expect(prChecksTooltip(checks(0, 0, 0, 0), t));
  });
});
