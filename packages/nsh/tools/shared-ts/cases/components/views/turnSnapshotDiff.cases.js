import { describe, expect, test } from "bun:test";
import { statusToGitCode } from "@/components/views/turnSnapshotDiff";

describe("statusToGitCode", () => {
  test("known statuses", () => {
    expect(["added", "deleted", "modified"].map((status) => statusToGitCode(status)));
  });
  test("undefined", () => {
    expect(statusToGitCode());
  });
  test("other strings", () => {
    expect(["", "Added", "renamed", "DELETED"].map((status) => statusToGitCode(status)));
  });
});
