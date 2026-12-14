import { effect, Text, View } from "nsh";

import type { SessionSidebarRowModel } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { Session } from "@/lib/opencode/model";
import { useSessionMultiSelectStore } from "@/stores/useSessionMultiSelectStore";
import { useUIStore } from "@/stores/useUIStore";

import { ShortcutBridge } from "../../src/host/shortcut-bridge";
import { Button } from "../../src/ui/button";
import { Input } from "../../src/ui/input/input";
import { SessionBulkActions } from "../../src/ui/session-bulk-actions";
import type { SessionActionsView, SidebarBulkActions } from "../../src/ui/session-bulk-actions";
import { SESSION_BULK_SELECTION, sessionBulkActionsStates } from "../../src/ui/session-bulk-actions.states";
import { probe } from "../probe";

const selected = (id: string): SidebarBulkActions => ({
  selectionModeEnabled: true,
  selectedIdsSize: SESSION_BULK_SELECTION.length,
  derivedSelectionScope: null,
  bulkScopeFolders: [],
  bulkScopeIsArchived: false,
  bulkCanMoveToFolder: false,
  bulkCanRemoveFromFolder: false,
  get bulkShowsMarkDone() {
    return useUIStore.getState().sessionWorkEnabled;
  },
  bulkCanMarkDone: false,
  unavailable: null,
  handleBulkMoveToFolder: probe(`${id}:move`),
  handleBulkCreateFolderAndMove: probe(`${id}:createFolder`),
  handleBulkRemoveFromFolder: probe(`${id}:removeFromFolder`),
  handleBulkRestore: probe(`${id}:restore`),
  handleBulkMarkDone: probe(`${id}:markDone`),
  handleBulkArchive: probe(`${id}:archive`),
  handleBulkHardDelete: probe(`${id}:delete`),
  handleExitSelectionMode: probe(`${id}:exit`),
  confirmBulkDelete: probe(`${id}:confirmDelete`),
});

const session = (id: string, archived: number | null = null, parentID?: string): Session => ({
  id, title: id, directory: "/fixture/bulk-actions", projectID: "fixture", ...(parentID ? { parentID } : {}),
  time: { created: 1, updated: 1, ...(archived === null ? {} : { archived }) },
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});

const behaviorRowModel: SessionSidebarRowModel = {
  rows: [], rowIndexByKey: new Map(), stickyHeaders: [], folderDropTargets: [],
  selectionEntries: [
    { id: "active-1", rowKey: "active-1", scopeKey: "bulk-scope", archived: false },
    { id: "archived-1", rowKey: "archived-1", scopeKey: "bulk-scope", archived: true, descendantRange: [0, 1] },
    { id: "stale-1", rowKey: "stale-1", scopeKey: "bulk-scope", archived: true },
  ],
  selectionDescendantIds: ["archived-child"],
  sessionById: new Map([
    ["active-1", session("active-1")],
    ["archived-1", session("archived-1", 10)],
    ["archived-child", session("archived-child", 5, "archived-1")],
    ["stale-1", session("stale-1")],
  ]),
  folderAuthorityByOwner: new Map(), folderOwnerKeyBySessionId: new Map(), selectionWorks: [],
  search: false, searchMatchCount: 0,
};

const behaviorActions = (name: string, ids: string[]) => probe(`${name}:${ids.join(",")}`)();
const sessionActions: SessionActionsView = {
  archiveSessions: async (ids) => { behaviorActions("archive", ids); return { archivedIds: ids, failedIds: [] }; },
  unarchiveSessions: async (ids) => { behaviorActions("restore", ids); return { restoredIds: ids, failedIds: [] }; },
  deleteSessions: async (ids) => { behaviorActions("delete", ids); return { deletedIds: ids, failedIds: [] }; },
};

export function SessionBulkActionsFixture() {
  effect(() => {
    useUIStore.getState().setShortcutOverride("sessions_bulk_delete", "mod+shift+backspace");
    useUIStore.setState({ showDeletionDialog: false });
  });
  const select = (ids: string[]) => {
    useSessionMultiSelectStore.getState().enable();
    useSessionMultiSelectStore.getState().replaceAll(ids, "bulk-scope");
  };
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <ShortcutBridge />
      <View testID="bulk-behavior" class="gap-2">
        <View class="flex-row gap-1">
          <Button testID="bulk-active" variant="ghost" size="xs" onPress={() => select(["active-1"])}><Text>active</Text></Button>
          <Button testID="bulk-archived" variant="ghost" size="xs" onPress={() => select(["archived-1", "archived-child"])}><Text>archived</Text></Button>
          <Button testID="bulk-stale" variant="ghost" size="xs" onPress={() => select(["stale-1"])}><Text>stale</Text></Button>
        </View>
        <Input testID="bulk-field" />
        <SessionBulkActions
          getFolderScopesForProject={() => []}
          isInlineEditing={false}
          startFolderRename={() => undefined}
          folderOwnerKeyBySessionId={new Map()}
          rowModel={behaviorRowModel}
          sessionActions={sessionActions}
          testID="bulk-real"
        />
      </View>
      {sessionBulkActionsStates.map(({ id, width, direction }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <View testID={id}>
            <SessionBulkActions
              getFolderScopesForProject={() => []}
              isInlineEditing={false}
              startFolderRename={probe(`${id}:startFolderRename`)}
              folderOwnerKeyBySessionId={new Map()}
              useSidebarBulkActions={() => selected(id)}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
