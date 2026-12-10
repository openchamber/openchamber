import { describe, expect, test } from "bun:test";
import { collapseRunEntries, isRunEntry, isWorktreeEntry, mergeWorktreeEntries } from "@/components/session/sidebar/sessionSidebarEntries";
const node = (id, children = []) => ({ session: { id }, children, worktree: null });
const run = (key, memberIds) => ({ key, memberIds, title: key });
const index = (runs) => ({
  runs: new Map(runs.map((item) => [item.key, item])),
  runKeyBySessionId: new Map(runs.flatMap((item) => item.memberIds.map((id) => [id, item.key])))
});
const ids = (entries) => entries.map((entry) => {
  const value = entry;
  if ("listedWorktree" in value)
    return `wt:${value.listedWorktree.groupKey}`;
  if ("run" in value)
    return `run:${value.run.key}[${value.lanes.map((lane) => lane.session.id).join(",")}]`;
  return value.session.id;
});
const worktree = (groupKey, group) => ({
  groupKey,
  group: { id: groupKey, label: groupKey, sessions: [], worktree: null, ...group }
});
const order = (list) => new Map(list.map((id, position) => [id, position]));

describe("isRunEntry / isWorktreeEntry", () => {
  test("a session node", () => {
    expect([isRunEntry(node("a")), isWorktreeEntry(node("a"))]);
  });
  test("a run entry", () => {
    const entry = { run: run("r", ["a"]), lanes: [node("a")] };
    expect([isRunEntry(entry), isWorktreeEntry(entry)]);
  });
  test("a worktree entry", () => {
    expect(isWorktreeEntry({ listedWorktree: worktree("w", {}) }));
  });
});

describe("collapseRunEntries", () => {
  test("empty index returns nodes as they are", () => {
    expect(ids(collapseRunEntries([node("a"), node("b")], index([]), false)));
  });
  test("archived skips collapsing", () => {
    expect(ids(collapseRunEntries([node("a"), node("b")], index([run("r", ["a", "b"])]), true)));
  });
  test("lanes collapse into one entry at the first member", () => {
    expect(ids(collapseRunEntries([node("x"), node("b"), node("y"), node("a")], index([run("r", ["a", "b"])]), false)));
  });
  test("lanes sorted by memberIds order", () => {
    const result = collapseRunEntries([node("c"), node("a"), node("b")], index([run("r", ["a", "b", "c"])]), false);
    expect(ids(result));
  });
  test("session mapped to a missing run stays plain", () => {
    const runIndex = { runs: new Map, runKeyBySessionId: new Map([["a", "gone"]]) };
    expect(ids(collapseRunEntries([node("a"), node("b")], runIndex, false)));
  });
  test("two runs", () => {
    expect(ids(collapseRunEntries([node("a1"), node("b1"), node("a2"), node("b2")], index([run("ra", ["a1", "a2"]), run("rb", ["b2", "b1"])]), false)));
  });
  test("lane missing from memberIds sorts as index 0", () => {
    const runIndex = {
      runs: new Map([["r", run("r", ["a", "b"])]]),
      runKeyBySessionId: new Map([["a", "r"], ["b", "r"], ["z", "r"]])
    };
    expect(ids(collapseRunEntries([node("b"), node("a"), node("z")], runIndex, false)));
  });
  test("empty nodes", () => {
    expect(collapseRunEntries([], index([run("r", ["a"])]), false));
  });
});

describe("mergeWorktreeEntries", () => {
  const none = new Map;
  const noSpaces = new Set;
  test("no worktrees", () => {
    expect(ids(mergeWorktreeEntries([node("a"), node("b")], [], order(["a", "b"]), none, noSpaces)));
  });
  test("worktree ranked by its newest session", () => {
    const wt = worktree("w", { sessions: [node("c")] });
    expect(ids(mergeWorktreeEntries([node("a"), node("b"), node("d")], [wt], order(["a", "b", "c", "d"]), none, noSpaces)));
  });
  test("pinned worktree goes first", () => {
    const wt = worktree("w", { worktree: { pinnedAt: 5 }, sessions: [node("z")] });
    expect(ids(mergeWorktreeEntries([node("a")], [wt], order(["a", "z"]), none, noSpaces)));
  });
  test("empty live space goes first", () => {
    const wt = worktree("w", { space: { id: "s1" } });
    expect(ids(mergeWorktreeEntries([node("a")], [wt], order(["a"]), none, new Set(["s1"]))));
  });
  test("empty space not live goes last", () => {
    const wt = worktree("w", { space: { id: "s1" } });
    expect(ids(mergeWorktreeEntries([node("a")], [wt], order(["a"]), none, noSpaces)));
  });
  test("live space with an archive anchor uses the anchor", () => {
    const wt = worktree("w", { space: { id: "s1" } });
    expect(ids(mergeWorktreeEntries([node("a"), node("b")], [wt], order(["a", "b"]), new Map([["w", 0.5]]), new Set(["s1"]))));
  });
  test("archive anchor beats a later session", () => {
    const wt = worktree("w", { sessions: [node("d")] });
    expect(ids(mergeWorktreeEntries([node("a"), node("b"), node("c")], [wt], order(["a", "b", "c", "d"]), new Map([["w", 1]]), noSpaces)));
  });
  test("nested child sessions count", () => {
    const wt = worktree("w", { sessions: [node("p", [node("q", [node("a0")])])] });
    expect(ids(mergeWorktreeEntries([node("a"), node("b")], [wt], order(["a0", "a", "b", "p", "q"]), none, noSpaces)));
  });
  test("worktree with no known rank goes after unranked entries", () => {
    const wt = worktree("w", {});
    expect(ids(mergeWorktreeEntries([node("a"), node("unknown")], [wt], order(["a"]), none, noSpaces)));
  });
  test("several worktrees sorted by rank", () => {
    const list = [worktree("late", { sessions: [node("d")] }), worktree("early", { sessions: [node("b")] }), worktree("empty", {})];
    expect(ids(mergeWorktreeEntries([node("a"), node("c"), node("e")], list, order(["a", "b", "c", "d", "e"]), none, noSpaces)));
  });
  test("run entry ranked by its best lane", () => {
    const entry = { run: run("r", ["c", "a"]), lanes: [node("c"), node("a")] };
    const wt = worktree("w", { sessions: [node("b")] });
    expect(ids(mergeWorktreeEntries([entry, node("d")], [wt], order(["a", "b", "c", "d"]), none, noSpaces)));
  });
  test("no entries, only worktrees", () => {
    expect(ids(mergeWorktreeEntries([], [worktree("x", {}), worktree("y", { worktree: { pinnedAt: 1 } })], order([]), none, noSpaces)));
  });
  test("full merged output shape", () => {
    const wt = worktree("w", { sessions: [node("b")] });
    expect(mergeWorktreeEntries([node("a"), node("c")], [wt], order(["a", "b", "c"]), none, noSpaces));
  });
});
