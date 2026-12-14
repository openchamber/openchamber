import "../../../../../../src/host/install";

import { signal } from "nsh";
import { afterEach, describe, expect, test } from "nsh/test";
import { createElement } from "../../../../../../src/state/hooks/react";
import { act, createHookRoot } from "../../../../../../src/state/hooks/roots";

import type { Session } from "@/lib/opencode/model";
import type { WorktreeMetadata } from "@/types/worktree";
import type { SessionGroup, SessionNode } from "@/components/session/sidebar/types";
import {
  buildSidebarSessionProjection,
  useSessionProjectCollection,
  withArchivedChildren,
} from "../../../../../../src/ported/components/session/sidebar/list/sessionCollection";
import { useSessionGrouping } from "../../../../../../src/ported/components/session/sidebar/projects/useSessionGrouping";
import {
  bindNativeSidebarLists,
  useNativeSidebarLists,
  type NativeSessionRow,
} from "../../../../../../src/ported/components/session/sidebar/nativeSidebarLists";

type Build = ReturnType<typeof useSessionGrouping>["buildGroupedSessions"];

const session = (id: string, parentID?: string): Session => {
  const value: Session = {
    id,
    projectID: "project",
    directory: "/workspace",
    title: id,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  };
  if (parentID) value.parentID = parentID;
  return value;
};

const archived = (value: Session): Session => ({ ...value, time: { ...value.time, archived: 2 } });

const worktree = (name: string): WorktreeMetadata => ({
  source: "sdk", name, path: `/workspace/.wt/${name}`, projectDirectory: "/workspace", branch: name, label: name,
});

const collectIds = (nodes: readonly SessionNode[]): string[] => nodes.flatMap((node) => [node.session.id, ...collectIds(node.children)]);

const authorityOf = (activeSessions: readonly Session[], archivedSessions: readonly Session[] = []) => {
  const projection = buildSidebarSessionProjection({
    globalActiveSessions: [...activeSessions],
    liveSessions: [],
    knownDirectories: new Set(["/workspace"]),
    isVSCode: false,
    pinnedSessionIds: new Set(),
    sessionOrderRanks: new Map(),
  });
  const sessionById = new Map([...projection.sessionById, ...archivedSessions.map((entry) => [entry.id, entry] as const)]);
  const childrenMap = withArchivedChildren(projection.childrenMap, archivedSessions);
  const nestedSessionIds = new Set(
    [...childrenMap].filter(([parentId]) => sessionById.has(parentId)).flatMap(([, children]) => children.map((child) => child.id)),
  );
  return { sessionById, childrenMap, nestedSessionIds };
};

async function mountBuilder(
  activeSessions: readonly Session[],
  archivedSessions: readonly Session[] = [],
  gitBranches: ReadonlyMap<string, string> = new Map(),
): Promise<Build> {
  const authority = authorityOf(activeSessions, archivedSessions);
  let latest: Build | null = null;
  function Probe() {
    latest = useSessionGrouping({
      homeDirectory: null,
      worktreeMetadata: new Map(),
      pinnedSessionIds: new Set(),
      sessionOrderRanks: new Map(),
      gitBranches: new Map(gitBranches),
      isVSCode: false,
      ...authority,
    }).buildGroupedSessions;
    return null;
  }
  const root = createHookRoot(null, null);
  await act(() => { root.render(createElement(Probe, {})); });
  await act(() => { root.unmount(); });
  if (!latest) throw new Error("the grouping hook did not render");
  return latest;
}

const main = (groups: readonly SessionGroup[]) => groups.find((group) => group.isMain)?.sessions ?? [];

let unbind: (() => void) | null = null;
afterEach(() => {
  unbind?.();
  unbind = null;
});

describe("useSessionGrouping", () => {
  test("renders a deterministic cycle and orphan fallback tree without duplicate sessions", async () => {
    const sessions = [session("a", "b"), session("b", "a"), session("orphan", "missing")];
    const build = await mountBuilder(sessions);
    const ids = collectIds(main(build(sessions, "/workspace", [], null, false)));
    expect(ids).toEqual(["orphan", "a", "b"]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("worktrees follow their latest activity", async () => {
    const busy = { ...session("busy"), directory: "/workspace/.wt/zeta", time: { created: 1, updated: 99 } };
    const build = await mountBuilder([busy]);
    const labels = build([busy], "/workspace", [worktree("zeta"), worktree("alpha")], null, true)
      .filter((group) => group.worktree)
      .map((group) => group.label);
    expect(labels).toEqual(["zeta", "alpha"]);
  });

  test("keeps a worktree row named while a rebase leaves its HEAD detached", async () => {
    const alpha: WorktreeMetadata = { ...worktree("alpha"), branch: "" };
    const build = await mountBuilder([], [], new Map([["/workspace/.wt/alpha", "HEAD"]]));
    const group = build([], "/workspace", [alpha], null, true).find((entry) => entry.worktree);
    expect({ label: group?.label, branch: group?.branch }).toEqual({ label: "alpha", branch: null });
  });

  test("groups a session inside a worktree sub-folder under that worktree", async () => {
    const inSubfolder = { ...session("sub"), directory: "/workspace/.wt/alpha/ai" };
    const build = await mountBuilder([inSubfolder]);
    const groups = build([inSubfolder], "/workspace", [worktree("alpha")], null, true);
    const worktreeGroup = groups.find((group) => group.worktree);
    expect(worktreeGroup?.directory).toBe("/workspace/.wt/alpha");
    expect(collectIds(worktreeGroup?.sessions ?? [])).toEqual(["sub"]);
    expect(collectIds(main(groups))).toEqual([]);
  });

  test("shows subsessions only nested under an active parent, never in the archive or as rows of their own", async () => {
    const sessions = [
      session("active-parent"),
      session("active-child", "active-parent"),
      archived(session("archived-child-of-active", "active-parent")),
      archived(session("archived-parent")),
      archived(session("archived-child", "archived-parent")),
      session("live-child-of-archived", "archived-parent"),
      session("child-of-unloaded", "not-loaded"),
    ];
    const build = await mountBuilder(
      sessions.filter((entry) => !entry.time.archived),
      sessions.filter((entry) => Boolean(entry.time.archived)),
    );
    const groups = build(sessions, "/workspace", [], null, false);
    expect(main(groups).map((node) => node.session.id)).toEqual(["active-parent", "child-of-unloaded"]);
    expect(collectIds(main(groups))).toEqual(["active-parent", "active-child", "child-of-unloaded"]);
    expect(collectIds(groups.find((group) => group.isArchivedBucket)?.sessions ?? [])).toEqual(["archived-parent"]);
  });

  test("groups the native rows of a project into its root and its native worktrees", async () => {
    const row = (id: string, directory: string, updated: number, parentId?: string): NativeSessionRow => ({
      id, title: id, updated, busy: false, projectId: "project", directory, created: 1, cost: 0, parentId,
    });
    unbind = bindNativeSidebarLists({
      sessions: signal({ entries: [{ directory: "/workspace", items: [
        row("root-old", "/workspace", 10),
        row("in-tree", "/workspace/.wt/feature", 30),
        row("child", "/workspace", 40, "root-old"),
      ] }] }),
      git: signal({ entries: [{ directory: "/workspace", branch: "main", worktrees: [
        { path: "/workspace", branch: "main" },
        { path: "/workspace/.wt/feature", branch: "feature" },
      ] }] }),
    });
    const known = new Set(["/workspace"]);
    let groups: SessionGroup[] = [];
    function Probe() {
      const lists = useNativeSidebarLists();
      const collection = useSessionProjectCollection({ knownDirectories: known, isVSCode: false, isVisible: true, searchActive: false, projectSortOrder: "manual" });
      const { buildGroupedSessions } = useSessionGrouping({
        homeDirectory: null,
        worktreeMetadata: new Map(),
        pinnedSessionIds: collection.pinnedSessionIds,
        sessionOrderRanks: collection.sessionOrderRanks,
        gitBranches: new Map(lists.branches),
        isVSCode: false,
        sessionById: collection.sessionById,
        childrenMap: collection.childrenMap,
        nestedSessionIds: collection.nestedSessionIds,
      });
      groups = buildGroupedSessions([...collection.sessions], "/workspace", [...(lists.worktreesByProject.get("/workspace") ?? [])], "main", true);
      return null;
    }
    const root = createHookRoot(null, null);
    await act(() => { root.render(createElement(Probe, {})); });
    expect(collectIds(main(groups))).toEqual(["root-old", "child"]);
    const feature = groups.find((group) => group.directory === "/workspace/.wt/feature");
    expect(feature?.branch).toBe("feature");
    expect(collectIds(feature?.sessions ?? [])).toEqual(["in-tree"]);
    expect(groups.filter((group) => group.worktree).length).toBe(1);
    await act(() => { root.unmount(); });
  });
});
