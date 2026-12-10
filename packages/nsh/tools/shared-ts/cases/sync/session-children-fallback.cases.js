import { describe, expect, test } from "bun:test";
import { collectDirectSubtree } from "@/sync/session-children-fallback";
const session = (id, parentID) => {
  const value = { id };
  if (parentID)
    value.parentID = parentID;
  value.title = id;
  return value;
};
const ids = (result) => result && {
  descendants: result.descendants.map((s) => s.id),
  toPublish: result.toPublish.map((s) => s.id)
};
const none = () => {
  return;
};
const LISTED = [
  session("root"),
  session("c1", "root"),
  session("c2", "root"),
  session("g1", "c1"),
  session("gg1", "g1"),
  session("other", "elsewhere")
];

describe("collectDirectSubtree", () => {
  test("full tree", () => {
    expect(ids(collectDirectSubtree(LISTED, ["root"], none, 10)));
  });
  test("full result objects", () => {
    expect(collectDirectSubtree([session("a"), session("b", "a")], ["a"], none, 5));
  });
  test("depth limit hit", () => {
    expect(ids(collectDirectSubtree(LISTED, ["root"], none, 3)));
  });
  test("depth limit exactly enough", () => {
    expect(ids(collectDirectSubtree(LISTED, ["root"], none, 4)));
  });
  test("max depth zero with parents", () => {
    expect(collectDirectSubtree(LISTED, ["root"], none, 0));
  });
  test("max depth zero with no parents", () => {
    expect(ids(collectDirectSubtree(LISTED, [], none, 0)));
  });
  test("parent with no children", () => {
    expect(ids(collectDirectSubtree(LISTED, ["gg1"], none, 1)));
  });
  test("several parents", () => {
    expect(ids(collectDirectSubtree(LISTED, new Set(["c1", "c2"]), none, 10)));
  });
  test("taken over when held parent differs", () => {
    const held = new Map([["other", session("other", "old-parent")]]);
    expect(ids(collectDirectSubtree(LISTED, ["root"], (id) => held.get(id), 10)));
  });
  test("not taken over when held parent matches", () => {
    const held = new Map([["other", session("other", "elsewhere")], ["root", session("root")]]);
    expect(ids(collectDirectSubtree(LISTED, ["c1"], (id) => held.get(id), 10)));
  });
  test("cycle does not loop", () => {
    expect(ids(collectDirectSubtree([session("a", "b"), session("b", "a")], ["a"], none, 10)));
  });
  test("empty listed", () => {
    expect(ids(collectDirectSubtree([], ["root"], none, 1)));
  });
});
