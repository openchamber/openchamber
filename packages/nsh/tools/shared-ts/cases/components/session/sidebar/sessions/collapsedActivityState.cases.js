import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as m from "@/components/session/sidebar/sessions/collapsedActivityState";

const session = (id, parentID) => ({ id, title: id, time: { created: 1, updated: 1 }, ...(parentID ? { parentID } : {}) });
const node = (id, children = [], parentID) => ({ session: session(id, parentID), children, worktree: null });
const group = (id, sessions, isArchivedBucket = false) => ({ id, label: id, sessions, isArchivedBucket });
const ids = (nodes) => nodes.map((n) => n.session.id);

const render = (hook) => {
  let out;
  const Probe = () => {
    out = hook();
    return null;
  };
  try {
    renderToString(React.createElement(Probe));
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  return out;
};

describe("components/session/sidebar/sessions/collapsedActivityState", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });

  test("collectGroupActivityNodes skips the archived bucket and what was moved out", () => {
    const groups = [
      group("main", [node("a"), node("b", [node("b1", [], "b")])]),
      group("archive", [node("old")], true),
      group("feature", [node("c"), node("d")]),
    ];
    expect(ids(m.collectGroupActivityNodes(groups)));
    expect(ids(m.collectGroupActivityNodes([])));
    expect(ids(m.collectGroupActivityNodes(groups, { projectId: "p1", movedSessionIds: new Set(["a", "d"]), movedGroupKeys: new Set() })));
    expect(ids(m.collectGroupActivityNodes(groups, { projectId: "p1", movedSessionIds: new Set(), movedGroupKeys: new Set(["p1:feature"]) })));
    expect(ids(m.collectGroupActivityNodes(groups, { projectId: "p2", movedSessionIds: new Set(), movedGroupKeys: new Set(["p1:feature"]) })));
    expect(m.collectGroupActivityNodes(groups)[1].children.length);
  });

  test("collectWorkEntryActivityNodes flattens sessions and groups and skips drafts", () => {
    expect(ids(m.collectWorkEntryActivityNodes([
      { kind: "session", item: { node: node("s1") } },
      { kind: "draft" },
      { kind: "group", group: group("g", [node("g1"), node("g2")]) },
      { kind: "group", group: group("empty", []) },
      { kind: "session", item: { node: node("s2", [node("s2a", [], "s2")]) } },
    ])));
    expect(ids(m.collectWorkEntryActivityNodes([])));
    expect(ids(m.collectWorkEntryActivityNodes([{ kind: "draft" }])));
  });

  test("getSessionNodesActivityState ranks active over unread and reads unread only on roots", () => {
    const tree = [node("a", [node("a1", [], "a")]), node("b")];
    const state = (active, unread, nodes = tree) => m.getSessionNodesActivityState(nodes, new Set(active), new Set(unread));
    expect([
      state([], []),
      state(["b"], []),
      state(["a1"], []),
      state([], ["a"]),
      state([], ["a1"]),
      state(["b"], ["a"]),
      state([], [], []),
    ]);
  });

  // Rendered with renderToString, every store hook reads its initial state (the
  // server snapshot) in Bun, while NSH reads live state, so the stores stay
  // untouched and the cases record the result with no activity anywhere.
  test("useCollapsedSessionActivityState with no live activity", () => {
    const tree = [node("a", [node("a1", [], "a")]), node("b")];
    expect([
      render(() => m.useCollapsedSessionActivityState({ nodes: tree })),
      render(() => m.useCollapsedSessionActivityState({ nodes: tree, enabled: false })),
      render(() => m.useCollapsedSessionActivityState({ nodes: [] })),
      render(() => m.useCollapsedSessionActivityState({ nodes: tree, blockingSessionIds: ["a", "z"] })),
      render(() => m.useCollapsedSessionActivityState({ nodes: tree, blockingSessionIds: [] })),
    ]);
  });
});
