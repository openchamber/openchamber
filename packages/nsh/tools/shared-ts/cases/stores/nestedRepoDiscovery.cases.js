import { describe, expect, test } from "bun:test";
import { selectNestedRepos, selectNestedReposCompleteness } from "@/stores/nestedRepoDiscovery";
const state = { nestedReposByRoot: new Map([
  ["/listed", { repositories: ["/listed/a", "/listed/b"], completeness: "complete" }],
  ["/partial", { repositories: [], completeness: "incomplete" }],
  ["/unknown", { repositories: ["/unknown/x"], completeness: "unknown" }],
  ["/loading", null],
  ["/old-server", "unsupported"]
]) };
const ROOTS = ["/listed", "/partial", "/unknown", "/loading", "/old-server", "/missing", ""];

describe("selectNestedRepos", () => {
  test("every root", () => {
    expect(ROOTS.map((root) => selectNestedRepos(state, root)));
  });
  test("empty map", () => {
    expect(selectNestedRepos({ nestedReposByRoot: new Map }, "/x"));
  });
});

describe("selectNestedReposCompleteness", () => {
  test("every root", () => {
    expect(ROOTS.map((root) => selectNestedReposCompleteness(state, root)));
  });
  test("empty map", () => {
    expect(selectNestedReposCompleteness({ nestedReposByRoot: new Map }, "/x"));
  });
});
