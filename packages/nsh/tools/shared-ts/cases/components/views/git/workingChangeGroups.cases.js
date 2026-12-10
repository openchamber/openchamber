import { describe, expect, test } from "bun:test";
import { buildWorkingChangeGroups, entryOf, revertFileQuestion } from "@/components/views/git/workingChangeGroups";
const t = (key, params) => params ? `${key}${JSON.stringify(params)}` : key;
const file = (path) => ({ path, index: "M", working_dir: " " });
const build = (input) => {
  const calls = [];
  const groups = buildWorkingChangeGroups({
    repository: "/repo",
    repositoryName: input.repositoryName,
    staged: input.staged.map(file),
    unstaged: input.unstaged.map(file),
    reverting: new Set,
    diffStats: input.diffStats,
    t,
    onMove: (repository, paths, direction) => calls.push(["move", repository, paths, direction]),
    onRevertFile: (repository, path) => calls.push(["revert", repository, path]),
    onViewDiff: (path, staged, repository) => calls.push(["diff", path, staged, repository])
  });
  return { groups, calls };
};

describe("revertFileQuestion", () => {
  test("without repository name", () => {
    expect(revertFileQuestion({}, "src/a.ts", t));
  });
  test("with repository name", () => {
    expect(revertFileQuestion({ repositoryName: "sub" }, "src/a.ts", t));
  });
  test("empty repository name", () => {
    expect(revertFileQuestion({ repositoryName: "" }, "a", t));
  });
});

describe("entryOf", () => {
  test("staged group", () => {
    expect(entryOf({ repository: "/r", section: "staged" }, "a.ts"));
  });
  test("unstaged group", () => {
    expect(entryOf({ repository: "C:\\repo", section: "unstaged" }, "dir/b.ts"));
  });
});

describe("buildWorkingChangeGroups", () => {
  test("nothing changed", () => {
    expect(build({ staged: [], unstaged: [] }).groups);
  });
  test("only staged", () => {
    expect(build({ staged: ["a"], unstaged: [] }).groups);
  });
  test("only unstaged with repository name", () => {
    expect(build({ staged: [], unstaged: ["b"], repositoryName: "sub" }).groups);
  });
  test("both sections", () => {
    const { groups } = build({ staged: ["a"], unstaged: ["b", "c"], diffStats: { staged: {}, working: {} } });
    expect(groups.map((group) => [group.id, group.section, group.title, group.statsScope, group.actionSymbol, group.actionAllLabel, group.showRevertActions, group.accent]));
  });
  test("callbacks of the staged group", () => {
    const { groups, calls } = build({ staged: ["a"], unstaged: [] });
    const group = groups[0];
    const label = group.getActionLabel?.("a");
    group.onActionFile?.("a");
    group.onActionAll?.(["a", "b"]);
    group.onViewDiff?.("a");
    group.onRevertFile?.("a");
    expect({ label, calls });
  });
  test("callbacks of the unstaged group", () => {
    const { groups, calls } = build({ staged: [], unstaged: ["b"] });
    const group = groups[0];
    const label = group.getActionLabel?.("b");
    group.onActionFile?.("b");
    group.onActionAll?.(["b"]);
    group.onViewDiff?.("b");
    group.onRevertFile?.("b");
    expect({ label, calls });
  });
});
