import { describe, expect, test } from "bun:test";
import { getPrStatusLabel } from "@/components/session/sidebar/prStatusLabel";
const t = (key) => `t:${key}`;
const pr = (visualState, extra = {}) => ({
  provider: "github",
  number: 1,
  visualState,
  prState: "open",
  draft: false,
  title: null,
  url: null,
  base: null,
  head: null,
  checks: null,
  canMerge: null,
  mergeableState: null,
  repo: null,
  ...extra
});
const checks = (state) => ({ state, total: 1, success: 0, failure: 0, pending: 0 });
const CASES = [
  ["merged", pr("merged")],
  ["open plain", pr("open")],
  ["open checks pending", pr("open", { checks: checks("pending") })],
  ["open can merge", pr("open", { canMerge: true })],
  ["open clean", pr("open", { mergeableState: "clean" })],
  ["open checks success", pr("open", { checks: checks("success") })],
  ["open blocked though can merge", pr("open", { canMerge: true, mergeableState: "blocked" })],
  ["blocked dirty", pr("blocked", { mergeableState: "dirty" })],
  ["blocked dirty with failing checks", pr("blocked", { mergeableState: "dirty", checks: checks("failure") })],
  ["blocked failing checks", pr("blocked", { checks: checks("failure") })],
  ["blocked other", pr("blocked")],
  ["draft", pr("draft")],
  ["closed", pr("closed")],
  ["unknown state", pr("weird")]
];

describe("getPrStatusLabel", () => {
  test("null pr", () => {
    expect(getPrStatusLabel(null, "pullRequest", t));
  });
  for (const term of ["pullRequest", "mergeRequest", "change"]) {
    for (const [name, value] of CASES) {
      test(`${term}: ${name}`, () => {
        expect(getPrStatusLabel(value, term, t));
      });
    }
  }
});
