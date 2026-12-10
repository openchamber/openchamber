import { describe, expect, test } from "bun:test";
import { mergeGitStatus } from "@/stores/gitStatusMerge";
const status = (patch = {}) => ({
  current: "main",
  tracking: null,
  ahead: 0,
  behind: 0,
  files: [],
  isClean: true,
  ...patch
});
const stats = { staged: { "a.ts": { insertions: 1, deletions: 2 } }, working: {} };
const comparison = { remote: "origin", ahead: 1, behind: 0 };

describe("mergeGitStatus", () => {
  test("no previous", () => {
    expect(mergeGitStatus(null, status({ ahead: 3 }), true));
  });
  test("keeps previous diff stats when next has none", () => {
    expect(mergeGitStatus(status({ diffStats: stats }), status(), false));
  });
  test("next diff stats win", () => {
    const nextStats = { staged: {}, working: { "b.ts": { insertions: 5, deletions: 0 } } };
    expect(mergeGitStatus(status({ diffStats: stats }), status({ diffStats: nextStats }), false));
  });
  test("undefined upstream comparison keeps previous", () => {
    expect(mergeGitStatus(status({ upstreamComparison: comparison }), status(), false));
  });
  test("null upstream comparison clears previous", () => {
    expect(mergeGitStatus(status({ upstreamComparison: comparison }), status({ upstreamComparison: null }), false));
  });
  test("light read of same branch without upstream keeps ahead", () => {
    expect(mergeGitStatus(status({ ahead: 4, aheadBase: "origin/main" }), status({ ahead: 0, aheadBase: null }), true));
  });
  test("full read does not keep ahead", () => {
    expect(mergeGitStatus(status({ ahead: 4, aheadBase: "origin/main" }), status({ ahead: 0 }), false));
  });
  test("next has tracking", () => {
    expect(mergeGitStatus(status({ ahead: 4 }), status({ tracking: "origin/main", ahead: 1 }), true));
  });
  test("previous has tracking", () => {
    expect(mergeGitStatus(status({ tracking: "origin/main", ahead: 4 }), status({ ahead: 1 }), true));
  });
  test("different branch", () => {
    expect(mergeGitStatus(status({ current: "dev", ahead: 4 }), status({ current: "main", ahead: 1 }), true));
  });
  test("detached HEAD", () => {
    expect(mergeGitStatus(status({ current: "HEAD", ahead: 4 }), status({ current: "HEAD", ahead: 1 }), true));
  });
  test("previous without aheadBase", () => {
    expect(mergeGitStatus(status({ ahead: 2 }), status({ ahead: 0, aheadBase: "x" }), true));
  });
  test("result is a new object", () => {
    const next = status();
    expect(mergeGitStatus(null, next, false) === next);
  });
});
