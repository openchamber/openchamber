import { describe, expect, test } from "bun:test";
import { findCurrentRowIndex } from "@/apps/mobileSidebar/mobileCurrentRow";
const node = (id, children = []) => ({ session: { id }, children, worktree: null });
const rows = [
  { kind: "project-header", section: { project: { id: "p1" } } },
  { kind: "group-header", group: { sessions: [node("g1", [node("g1a")])] } },
  { kind: "session", node: node("s1", [node("s1a", [node("s1b")])]) },
  { kind: "run", run: { key: "r1", memberIds: ["m1", "m2"] } },
  { kind: "session", node: node("s2", [node("s1b"), node("s2a")]) },
  { kind: "project-header", section: { project: { id: "p2" } } },
  { kind: "other" }
];
const at = (sessionId, runKey, projectId) => findCurrentRowIndex(rows, { sessionId, runKey, projectId });

describe("findCurrentRowIndex", () => {
  test("nothing current", () => {
    expect(at(null, null, null));
  });
  test("empty rows", () => {
    expect(findCurrentRowIndex([], { sessionId: "s1", runKey: "r1", projectId: "p1" }));
  });
  test("run key match", () => {
    expect(at("s1", "r1", "p1"));
  });
  test("run key miss falls to session", () => {
    expect(at("s1", "nope", "p1"));
  });
  test("session row", () => {
    expect(at("s2", null, null));
  });
  test("run member", () => {
    expect(at("m2", null, null));
  });
  test("nested child picks nearest holder", () => {
    expect(at("s1b", null, null));
  });
  test("deep child", () => {
    expect(at("s2a", null, null));
  });
  test("group header holds child", () => {
    expect(at("g1a", null, null));
  });
  test("group header holds root", () => {
    expect(at("g1", null, "p2"));
  });
  test("unknown session falls to project", () => {
    expect(at("zzz", null, "p2"));
  });
  test("unknown session no project", () => {
    expect(at("zzz", "zzz", null));
  });
  test("unknown project", () => {
    expect(at(null, null, "p9"));
  });
  test("empty strings", () => {
    expect(at("", "", ""));
  });
});
