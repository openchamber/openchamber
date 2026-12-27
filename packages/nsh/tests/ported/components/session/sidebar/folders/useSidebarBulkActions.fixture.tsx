import "../../../../../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";

import type { SessionRowOrderWork } from "@/components/session/sidebar/sessions/sessionRowOrder";
import type { Session } from "@/lib/opencode/model";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import { useSessionMultiSelectStore } from "@/stores/useSessionMultiSelectStore";
import { recordSessionActionFailure } from "@/sync/session-action-failures";

import { installShortcutBridge } from "../../../../../../src/host/shortcut-bridge";
import { useSidebarBulkActions } from "../../../../../../src/ported/components/session/sidebar/folders/useSidebarBulkActions";
import type { SidebarBulkActionsArgs } from "../../../../../../src/ported/components/session/sidebar/folders/useSidebarBulkActions";
import { useHook } from "../../../../../../src/state/hooks/use-hook";
import { Toaster } from "../../../../../../src/ui/sonner";

export const session = (id: string, overrides: Partial<Session> = {}): Session => ({
  id, directory: "/repo", projectID: "fixture", title: id,
  time: { created: 1, updated: 1 }, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  metadata: { openchamber: { work: { state: "open", openedAt: 1, openedBy: "user" } } },
  ...overrides,
});
export const sessions = new Map([
  ["root", session("root")],
  ["btw", session("btw")],
  ["subagent", session("subagent", { parentID: "root" })],
  ["finished", session("finished", { metadata: { openchamber: { work: { state: "done", doneAt: 2 } } } })],
  ["archived", session("archived", { time: { created: 1, updated: 1, archived: 3 } })],
  ["other", session("other")],
]);

function work(id: string, ids: string[]): SessionRowOrderWork {
  return {
    projectId: "fixture",
    group: {
      id, label: id, branch: id, description: null, isMain: false, directory: `/${id}`, worktree: null,
      sessions: ids.map((sessionId) => ({ session: sessions.get(sessionId) ?? session(sessionId), children: [], worktree: null })),
    },
  };
}

function BulkActionsFixture() {
  const scenario = host.params.scenario;
  if (scenario === "chat-idle" || scenario === "chat-running") installShortcutBridge();
  const works = signal([work("whole", ["root", "btw", "finished"]), work("part", ["btw", "other"])]);
  const called = signal("");
  const finished = signal<string[]>([]);
  const selection = scenario === "disabled" || scenario === "off" ? ["finished", "subagent"]
    : scenario === "whole" || scenario === "relist" ? ["root", "btw"]
    : scenario === "stale" || scenario === "failure" ? ["root", "other"] : ["root", "btw", "subagent", "other"];
  useSessionMultiSelectStore.setState({ enabled: true, selectedIds: new Set(selection), scopeKey: "activity:work", anchorId: null, anchorRowKey: null });
  const ids = useHook(() => useSessionMultiSelectStore((state) => state.selectedIds));
  const args: SidebarBulkActionsArgs = {
    isInlineEditing: false,
    showDeletionDialog: false,
    foldersMap: {},
    getFolderScopesForProject: () => [],
    folderOwnerKeyBySessionId: new Map(),
    addSessionsToFolder: () => {},
    removeSessionsFromFolders: () => {},
    createFolderAndStartRename: () => null,
    archiveSessions: async () => ({ archivedIds: [], failedIds: [] }),
    unarchiveSessions: async () => ({ restoredIds: [], failedIds: [] }),
    deleteSessions: async () => ({ deletedIds: [], failedIds: [] }),
    markSessionsDone: async (targets) => {
      called.set(targets.map(({ id }) => id).join(","));
      if (scenario === "stale") return null;
      if (scenario === "failure") recordSessionActionFailure("other", new Error("folder is gone"));
      if (scenario === "relist") works.set([work("part", ["other"])]);
      return {
        doneIds: targets.filter(({ id }) => id !== "other").map(({ id }) => id),
        failedIds: targets.filter(({ id }) => id === "other").map(({ id }) => id),
      };
    },
    finishWork: async (entry, done) => {
      finished.update((previous) => [...previous, `${entry.group.id}:${[...done].join(",")}`]);
      return { kind: "done" };
    },
    sessionWorkEnabled: scenario !== "off",
    bulkDeleteConfirm: null,
    setBulkDeleteConfirm: () => {},
    rowOrderRegistry: { getSessionsById: () => sessions, getLifecycleById: () => sessions, getWorks: works },
  };
  const bulk = useHook(() => useSidebarBulkActions(args));
  return (
    <View>
      <View role="button" testID="done" onPress={() => { void bulk().handleBulkMarkDone(); }}><Text>Mark done</Text></View>
      <View role="button" testID="open-chat" onPress={() => { shortcutRegistry.register("abort_run", () => scenario === "chat-running"); }}><Text>Open chat</Text></View>
      <Text>{`show:${bulk().bulkShowsMarkDone} enabled:${bulk().bulkCanMarkDone}`}</Text>
      <Text>{`submitted:${called()} selected:${[...ids()].join(",")}`}</Text>
      <Text>{`finished:${finished().join(";")}`}</Text>
      <Toaster />
    </View>
  );
}

mount(BulkActionsFixture);
