import "../../src/host/install";

import { describe, expect, test } from "nsh/test";

import { sidebarSessionEntries, type SidebarSessionRow } from "../../src/app/sidebar/native-source";
import { buildSidebarSessionProjection } from "../../src/ported/components/session/sidebar/list/sessionCollection";
import { sessionOfNativeRow } from "../../src/ported/components/session/sidebar/nativeSidebarLists";

const PROJECT = "/work/nested";
const row = (id: string, updated: number, extra: Partial<SidebarSessionRow> = {}): SidebarSessionRow => ({
  id, title: id, updated, busy: false, projectId: "project", directory: PROJECT, created: 1, cost: 0, hasChildren: false, ...extra,
});
const metadata = (openchamber: Record<string, string | boolean>) => JSON.stringify({ openchamber });
const forkOf = (sessionID: string) => JSON.stringify({ sessionID, boundary: { type: "through", messageID: "msg" } });

const nested = (items: SidebarSessionRow[], ranks: ReadonlyMap<string, number> = new Map()) => {
  const [entry] = sidebarSessionEntries([{ directory: PROJECT, items }]);
  const { childrenMap, sessionById } = buildSidebarSessionProjection({
    globalActiveSessions: (entry?.items ?? []).map((item) => sessionOfNativeRow(item, PROJECT)),
    liveSessions: [], knownDirectories: new Set([PROJECT]), isVSCode: false, pinnedSessionIds: new Set(), sessionOrderRanks: ranks,
  });
  const children = childrenMap.get("nest-parent")?.map(({ id }) => id) ?? [];
  return { children, roots: [...sessionById.keys()].filter((id) => !children.includes(id)) };
};

const FAMILY = [
  row("nest-parent", 1),
  row("nest-old-subagent", 2, { parentId: "nest-parent" }),
  row("nest-review", 3, { metadata: metadata({ kind: "review", originalSessionID: "nest-parent" }) }),
  row("nest-saved-btw", 4, { metadata: metadata({ btwPromoted: true }), fork: forkOf("nest-parent") }),
  row("nest-new-subagent", 5, { parentId: "nest-parent" }),
];

describe("what nests under a session", () => {
  test("subagents, reviews and saved /btw sessions share one order, latest activity first", () => {
    expect(nested(FAMILY)).toEqual({
      children: ["nest-new-subagent", "nest-saved-btw", "nest-review", "nest-old-subagent"],
      roots: ["nest-parent"],
    });
  });

  test("a review or saved /btw session that runs again moves above newer subagents", () => {
    expect(nested(FAMILY, new Map([["nest-review", 20], ["nest-saved-btw", 10]])).children)
      .toEqual(["nest-review", "nest-saved-btw", "nest-new-subagent", "nest-old-subagent"]);
  });

  test("an ordinary fork, a fork of an unknown session and an unreadable origin stay sessions of their own", () => {
    const promoted = metadata({ btwPromoted: true });
    expect(nested([
      row("nest-parent", 1),
      row("nest-fork", 2, { fork: forkOf("nest-parent") }),
      row("nest-stray", 3, { metadata: promoted, fork: forkOf("nest-missing") }),
      row("nest-unreadable", 4, { metadata: promoted, fork: "{" }),
    ])).toEqual({ children: [], roots: ["nest-parent", "nest-fork", "nest-stray", "nest-unreadable"] });
  });
});
