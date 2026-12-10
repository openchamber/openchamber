import { describe, expect, test } from "bun:test";
import { isSelectedPullRequest } from "@/components/views/git/pullRequestSelection";
const comparison = (selectedSource) => ({ selectedSource, prs: [] });
const pr = (number, owner, name) => ({ number, project: { owner, name } });
const source = (number, owner, repo) => ({ number, sourceRepo: owner === undefined ? undefined : { owner, repo } });

describe("isSelectedPullRequest", () => {
  test("nothing selected", () => {
    expect([isSelectedPullRequest(comparison(null), pr(1, "o", "r")), isSelectedPullRequest(comparison(undefined), pr(1, "o", "r"))]);
  });
  test("same number and repo", () => {
    expect(isSelectedPullRequest(comparison(source(7, "o", "r")), pr(7, "o", "r")));
  });
  test("different number", () => {
    expect(isSelectedPullRequest(comparison(source(8, "o", "r")), pr(7, "o", "r")));
  });
  test("different owner", () => {
    expect(isSelectedPullRequest(comparison(source(7, "x", "r")), pr(7, "o", "r")));
  });
  test("different repo", () => {
    expect(isSelectedPullRequest(comparison(source(7, "o", "x")), pr(7, "o", "r")));
  });
  test("no source repo", () => {
    expect(isSelectedPullRequest(comparison(source(7)), pr(7, "o", "r")));
  });
  test("owner case differs", () => {
    expect(isSelectedPullRequest(comparison(source(7, "O", "r")), pr(7, "o", "r")));
  });
});
