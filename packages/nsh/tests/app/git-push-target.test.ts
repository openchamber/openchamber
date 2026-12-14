import { describe, expect, test } from "nsh/test";

import { dirtySwitchPushTarget } from "@/components/views/git/dirtySwitchPushTarget";

// The Git panel's dirty branch switch pushes to this target (src/ported/components/views/useGitViewModel.ts,
// dirtySwitch.onCommitAndSwitch), the same function React's GitView calls.
describe("the dirty-switch push target on remotes whose names contain a slash", () => {
  const remotes = ["team", "team/fork"];

  test("a branch tracking team/fork/feature/x pushes to remote team/fork, branch feature/x", () => {
    expect(dirtySwitchPushTarget("feature/x", "team/fork/feature/x", remotes, "team")).toEqual({
      remoteName: "team/fork",
      destinationRef: "refs/heads/feature/x",
    });
  });

  test("a branch tracking team/feature/x still pushes to remote team", () => {
    expect(dirtySwitchPushTarget("feature/x", "team/feature/x", remotes, "team")).toEqual({
      remoteName: "team",
      destinationRef: "refs/heads/feature/x",
    });
  });

  test("the remote order does not change the longest match", () => {
    expect(dirtySwitchPushTarget("feature/x", "team/fork/feature/x", ["team/fork", "team"], null)?.remoteName).toBe("team/fork");
  });

  test("an untracked branch goes to the fallback remote under its own name", () => {
    expect(dirtySwitchPushTarget("feature/x", null, remotes, "team")).toEqual({
      remoteName: "team",
      destinationRef: "refs/heads/feature/x",
    });
  });
});
