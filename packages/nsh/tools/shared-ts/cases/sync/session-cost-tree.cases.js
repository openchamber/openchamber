import { describe, expect, test } from "bun:test";
import {
  countSessionCostMembershipBuilds,
  readDirectorySession,
  withDirectorySessions,
  withUnloadedChildren
} from "@/sync/session-cost-tree";
const session = (id, parentID, extra = {}) => {
  const value = { id };
  if (parentID)
    value.parentID = parentID;
  value.title = id;
  return { ...value, ...extra };
};
const globalTree = (sessions, children = {}) => ({
  readSession: (id) => sessions.find((s) => s.id === id),
  childIdsOf: (id) => children[id]
});

describe("readDirectorySession", () => {
  test("finds across directories", () => {
    const a = [session("a1"), session("a2", "a1")];
    const b = [session("b1")];
    const slices = [["/rd-a", a], ["/rd-b", b]];
    expect([readDirectorySession("a2", slices), readDirectorySession("b1", slices), readDirectorySession("zz", slices)]);
  });
  test("no slices", () => {
    expect(readDirectorySession("x", []));
  });
  test("first directory wins on duplicate ids", () => {
    expect(readDirectorySession("dup", [["/rd-c", [session("dup", undefined, { title: "first" })]], ["/rd-d", [session("dup", undefined, { title: "second" })]]]));
  });
});

describe("membership builds", () => {
  test("same slice, equal slice, changed slice", () => {
    const start = countSessionCostMembershipBuilds();
    const slice = [session("m1"), session("m2", "m1")];
    readDirectorySession("m1", [["/mb", slice]]);
    readDirectorySession("m1", [["/mb", slice]]);
    const afterSame = countSessionCostMembershipBuilds() - start;
    readDirectorySession("m1", [["/mb", [session("m1", undefined, { title: "renamed" }), session("m2", "m1")]]]);
    const afterEqual = countSessionCostMembershipBuilds() - start;
    readDirectorySession("m1", [["/mb", [session("m1"), session("m2", "m1", { time: { archived: 5 } })]]]);
    const afterArchived = countSessionCostMembershipBuilds() - start;
    readDirectorySession("m1", [["/mb", [session("m1"), session("m2", "other")]]]);
    const afterReparent = countSessionCostMembershipBuilds() - start;
    readDirectorySession("m1", [["/mb", [session("m1")]]]);
    const afterShrink = countSessionCostMembershipBuilds() - start;
    readDirectorySession("m1", [["/mb", [session("m3")]]]);
    const afterIdChange = countSessionCostMembershipBuilds() - start;
    expect([afterSame, afterEqual, afterArchived, afterReparent, afterShrink, afterIdChange]);
  });
  test("equal slice still returns the new slice's session", () => {
    readDirectorySession("e1", [["/eq", [session("e1", undefined, { title: "old" })]]]);
    expect(readDirectorySession("e1", [["/eq", [session("e1", undefined, { title: "new" })]]]));
  });
});

describe("withDirectorySessions", () => {
  const slices = [
    ["/wd-a", [
      session("p"),
      session("k1", "p"),
      session("k2", "p", { cost: 1 }),
      session("k3", "p", { time: { archived: 9 } }),
      session("listedKid", "p")
    ]],
    ["/wd-b", [session("k4", "p"), session("k1", "p")]]
  ];
  const global = globalTree([session("g", undefined, { title: "global" })], { p: ["gk"], g: ["k1"] });
  const tree = withDirectorySessions(global, (id) => id === "listedKid", slices, new Map([["k2", 7], ["g", 99]]));
  test("readSession from global", () => {
    expect(tree.readSession("g"));
  });
  test("readSession from slice with live cost", () => {
    expect(tree.readSession("k2"));
  });
  test("readSession from slice without live cost", () => {
    expect(tree.readSession("k1"));
  });
  test("readSession missing", () => {
    expect(tree.readSession("nope"));
  });
  test("childIdsOf merges global and unlisted, skipping archived and duplicates", () => {
    expect(tree.childIdsOf("p"));
  });
  test("childIdsOf with only global", () => {
    expect(tree.childIdsOf("g"));
  });
  test("childIdsOf with nothing", () => {
    expect(tree.childIdsOf("k1"));
  });
  test("childIdsOf with only slice children", () => {
    const local = withDirectorySessions(globalTree([]), () => false, [["/wd-c", [session("r"), session("c", "r")]]]);
    expect([local.childIdsOf("r"), local.readSession("c")]);
  });
  test("child already in global list is not repeated", () => {
    const local = withDirectorySessions(globalTree([], { r: ["c"] }), () => false, [["/wd-d", [session("r"), session("c", "r")]]]);
    expect(local.childIdsOf("r"));
  });
  test("no slices", () => {
    const local = withDirectorySessions(globalTree([], { r: ["x"] }), () => false, []);
    expect([local.childIdsOf("r"), local.readSession("x")]);
  });
});

describe("withUnloadedChildren", () => {
  const base = globalTree([session("p"), session("loaded")], { p: ["loaded"] });
  test("adds unloaded children not readable", () => {
    const tree = withUnloadedChildren(base, (id) => id === "p" ? ["loaded", "u1", "u2"] : []);
    expect(tree.childIdsOf("p"));
  });
  test("nothing unloaded returns held", () => {
    const tree = withUnloadedChildren(base, () => []);
    expect([tree.childIdsOf("p"), tree.childIdsOf("loaded")]);
  });
  test("unloaded with no held list", () => {
    const tree = withUnloadedChildren(base, () => ["u9"]);
    expect(tree.childIdsOf("loaded"));
  });
  test("readSession passes through", () => {
    const tree = withUnloadedChildren(base, () => []);
    expect([tree.readSession("p"), tree.readSession("u1"), tree.readSession === base.readSession]);
  });
});
