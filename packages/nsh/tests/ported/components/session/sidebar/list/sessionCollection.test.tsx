import "../../../../../../src/host/install";

import { signal } from "nsh";
import { afterEach, describe, expect, test } from "nsh/test";
import { createElement } from "../../../../../../src/state/hooks/react";
import { act, createHookRoot } from "../../../../../../src/state/hooks/roots";

import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import {
  buildActiveSessionNode,
  buildSidebarSessionProjection,
  getDescendantIds,
  listedAsRoot,
  partitionSidebarSessions,
  projectSidebarActiveSessions,
  useSessionProjectCollection,
} from "../../../../../../src/ported/components/session/sidebar/list/sessionCollection";
import {
  bindNativeSidebarLists,
  type NativeDirectorySessions,
  type NativeHome,
  type NativeSessionRow,
} from "../../../../../../src/ported/components/session/sidebar/nativeSidebarLists";

const session = (id: string, directory: string, parentID?: string, archived?: number): Session => {
  const value: Session = {
    id,
    projectID: "project",
    directory,
    title: id,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  };
  if (parentID) value.parentID = parentID;
  if (archived) value.time.archived = archived;
  return value;
};

const row = (id: string, directory: string, updated: number, extra: Partial<NativeSessionRow> = {}): NativeSessionRow => ({
  id, title: id, updated, busy: false, projectId: "project", directory, created: 1, cost: 0, ...extra,
});

const HOME: NativeHome = {
  home: "/Users/me",
  roots: {
    configured: "/Users/me/.openchamber/chats",
    legacy: "/Users/me/openchamber-chats",
    canonicalConfigured: "/Users/me/.openchamber/chats",
    canonicalLegacy: "/Users/me/openchamber-chats",
  },
};

let unbind: (() => void) | null = null;
afterEach(() => {
  unbind?.();
  unbind = null;
});

const seed = (entries: NativeDirectorySessions[], home: NativeHome = null) => {
  const sessions = signal({ entries });
  const homeSignal = signal(home);
  unbind = bindNativeSidebarLists({ sessions, home: homeSignal });
  return sessions;
};

type Collection = ReturnType<typeof useSessionProjectCollection>;

async function mountCollection(knownDirectories: Set<string>) {
  let latest: Collection | null = null;
  function Probe() {
    latest = useSessionProjectCollection({
      knownDirectories,
      isVSCode: false,
      isVisible: true,
      searchActive: false,
      projectSortOrder: "manual",
    });
    return null;
  }
  const root = createHookRoot(null, null);
  await act(() => { root.render(createElement(Probe, {})); });
  return {
    read: (): Collection => {
      if (!latest) throw new Error("the collection hook did not render");
      return latest;
    },
    unmount: () => act(() => { root.unmount(); }),
  };
}

describe("projectSidebarActiveSessions", () => {
  test("admits project descendants but not sibling prefixes or differently cased host paths", () => {
    expect(projectSidebarActiveSessions({
      globalActiveSessions: [session("child", "/Kept/subdir"), session("sibling", "/Kept-other"), session("case", "/kept")],
      liveSessions: [], knownDirectories: new Set(["/Kept"]), isVSCode: false,
    }).map((entry) => entry.id)).toEqual(["child"]);
  });

  test("keeps a subsession in an unknown folder under a parent it shows, and only there", () => {
    expect(projectSidebarActiveSessions({
      globalActiveSessions: [session("parent", "/workspace"), session("child", "/elsewhere", "parent"), session("stray", "/elsewhere", "missing")],
      liveSessions: [], knownDirectories: new Set(["/workspace"]), isVSCode: false,
    }).map((entry) => entry.id)).toEqual(["parent", "child"]);
  });
});

describe("partitionSidebarSessions", () => {
  test("keeps sessions under the server's chat roots in Chats and out of the VS Code sidebar", () => {
    seed([], HOME);
    const sessions = [session("chat", "/Users/me/.openchamber/chats/one"), session("work", "/workspace")];
    const partition = partitionSidebarSessions(sessions, false);
    expect(partition.chatSessions.map((entry) => entry.id)).toEqual(["chat"]);
    expect(partition.projectSessions.map((entry) => entry.id)).toEqual(["work"]);
    expect(partitionSidebarSessions(sessions, true).chatSessions).toEqual([]);
  });
});

describe("buildSidebarSessionProjection", () => {
  test("orders by latest activity and nests children right after their parent", () => {
    const older = { ...session("older", "/workspace"), time: { created: 1, updated: 10 } };
    const newer = { ...session("newer", "/workspace"), time: { created: 2, updated: 20 } };
    const child = { ...session("child", "/workspace", "older"), time: { created: 3, updated: 30 } };
    const projection = buildSidebarSessionProjection({
      globalActiveSessions: [older, child, newer], liveSessions: [], knownDirectories: new Set(["/workspace"]),
      isVSCode: false, pinnedSessionIds: new Set(), sessionOrderRanks: new Map(),
    });
    expect(projection.orderedSessions.map((entry) => entry.id)).toEqual(["newer", "older", "child"]);
    expect(projection.childrenMap.get("older")?.map((entry) => entry.id)).toEqual(["child"]);
  });
});

describe("getDescendantIds and buildActiveSessionNode", () => {
  test("walk a subtree depth first, cut cycles and archived children", () => {
    const children = new Map<string, Session[]>([
      ["root", [session("a", "/w", "root"), session("gone", "/w", "root", 5)]],
      ["a", [session("b", "/w", "a")]],
      ["b", [session("root", "/w", "b")]],
    ]);
    expect(getDescendantIds(children, "root")).toEqual(["a", "b", "gone"]);
    const node = buildActiveSessionNode(children, session("root", "/w"));
    expect(node.children.map((child) => child.session.id)).toEqual(["a"]);
    expect(node.children[0]?.children.map((child) => child.session.id)).toEqual(["b"]);
    expect(node.children[0]?.children[0]?.children).toEqual([]);
  });
});

describe("listedAsRoot", () => {
  test("a nested session never becomes a root, and subagent sessions only while shown", () => {
    const subagent = session("sub", "/w", "missing");
    expect(listedAsRoot(subagent, new Set(), true)).toBe(true);
    expect(listedAsRoot(subagent, new Set(), false)).toBe(false);
    expect(listedAsRoot(session("plain", "/w"), new Set(["plain"]), true)).toBe(false);
  });
});

describe("useSessionProjectCollection", () => {
  test("lists the native rows of known directories, newest first, with children nested", async () => {
    seed([
      { directory: "/workspace", items: [row("b", "/workspace", 20), row("a", "/workspace", 10), row("old", "/workspace", 5, { archived: 6 })] },
      { directory: "/elsewhere", items: [row("x", "/elsewhere", 30), row("kid", "/elsewhere", 40, { parentId: "a" })] },
    ]);
    const mounted = await mountCollection(new Set(["/workspace"]));
    const collection = mounted.read();
    expect(collection.sessions.map((entry) => entry.id)).toEqual(["b", "a", "kid"]);
    expect(collection.rootSessions.map((entry) => entry.id)).toEqual(["b", "a"]);
    expect([...collection.nestedSessionIds]).toEqual(["kid"]);
    expect(collection.archivedSessions).toEqual([]);
    expect(collection.getDescendantIds("a", { includeArchived: false })).toEqual(["kid"]);
    await mounted.unmount();
  });

  test("is authoritative only while the global session list is complete, whatever the native list has loaded", async () => {
    seed([{ directory: "/workspace", items: [row("a", "/workspace", 10)] }]);
    useGlobalSessionsStore.getState().resetForRuntimeSwitch();
    const mounted = await mountCollection(new Set(["/workspace"]));
    expect(mounted.read().hasAuthoritativeGlobalSessions).toBe(false);
    await act(() => useGlobalSessionsStore.getState().applySnapshot([], []));
    expect(mounted.read().hasAuthoritativeGlobalSessions).toBe(true);
    await act(() => useGlobalSessionsStore.setState({ status: "error" }));
    expect(mounted.read().hasAuthoritativeGlobalSessions).toBe(false);
    await mounted.unmount();
    useGlobalSessionsStore.getState().resetForRuntimeSwitch();
  });

  test("follows the native list", async () => {
    const sessions = seed([{ directory: "/workspace", items: [row("a", "/workspace", 10)] }]);
    const mounted = await mountCollection(new Set(["/workspace", "/second"]));
    await act(() => {
      sessions.set({ entries: [
        { directory: "/workspace", items: [row("a", "/workspace", 10)] },
        { directory: "/second", items: [row("s", "/second", 50)] },
      ] });
    });
    expect(mounted.read().sessions.map((entry) => entry.id)).toEqual(["s", "a"]);
    await mounted.unmount();
  });
});
