import { computed, signal, untracked } from "nsh";

import type { SessionSidebarRowModel } from "@/components/session/sidebar/sessionSidebarRowModel";

import { mergeSessionRowLifecycle, type SessionRowLifecycle, type SessionRowOrderWork } from "@/components/session/sidebar/sessions/sessionRowOrder";
import type { BulkDeleteSessionsConfirmState } from "@/components/session/sidebar/shell/ConfirmDialogs";
import type { FinishWorktreeWorkOutcome } from "@/components/session/sidebar/works/workActions";
import type { Session } from "@/lib/opencode/model";
import type { SessionFolder } from "@/stores/useSessionFoldersStore";
import { describeSessionActionError } from "@/components/session/sidebar/sessions/sessionActionError";
import { collectSessionSubtreeIds } from "@/components/session/sidebar/sessions/sessionSubtreeActions";
import { useMachineActionUnavailable } from "@/components/session/sidebar/works/useMachineActionUnavailable";
import { toastFinishWorkOutcome } from "@/components/session/sidebar/works/useWorktreeWork";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { useNodesStore } from "@/lib/locations/nodes-store";
import { areChildSessionsWindowed } from "@/stores/childSessionsWindow";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionMultiSelectStore } from "@/stores/useSessionMultiSelectStore";
import { useUIStore } from "@/stores/useUIStore";
import { ensureLineageLoaded } from "@/sync/session-children-window";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { translateUi } from "../lib/i18n/ui-translate";
import { useSidebarBulkActions } from "../ported/components/session/sidebar/folders/useSidebarBulkActions";
import { useHook } from "../state/hooks/use-hook";
import { select } from "../state/bind";
import { BulkActionBar } from "./bulk-action-bar";
import { BulkSessionDeleteConfirmDialog } from "./confirm-dialogs";

export type SidebarBulkActionsArgs = {
  readonly isInlineEditing: boolean;
  readonly showDeletionDialog: boolean;
  readonly foldersMap: Record<string, SessionFolder[]>;
  getFolderScopesForProject: (projectId: string) => readonly { scopeKey: string; directory: string | null }[];
  readonly folderOwnerKeyBySessionId: ReadonlyMap<string, string>;
  addSessionsToFolder: (scopeKey: string, folderId: string, sessionIds: string[]) => void;
  removeSessionsFromFolders: (scopeKey: string, sessionIds: string[]) => void;
  createFolderAndStartRename: (scopeKey: string, parentId?: string | null) => { id: string } | null;
  archiveSessions: (ids: string[]) => Promise<{ archivedIds: string[]; failedIds: string[] }>;
  unarchiveSessions: (ids: string[]) => Promise<{ restoredIds: string[]; failedIds: string[] }>;
  deleteSessions: (ids: string[]) => Promise<{ deletedIds: string[]; failedIds: string[] }>;
  markSessionsDone: (sessions: Session[]) => Promise<{ doneIds: string[]; failedIds: string[] } | null>;
  finishWork: (work: SessionRowOrderWork, doneIds: ReadonlySet<string>) => Promise<FinishWorktreeWorkOutcome> | null;
  readonly sessionWorkEnabled: boolean;
  readonly bulkDeleteConfirm: BulkDeleteSessionsConfirmState;
  /** React's `Dispatch<SetStateAction<…>>`: a value, or a function of the current value. */
  setBulkDeleteConfirm: (next: BulkDeleteSessionsConfirmState | ((current: BulkDeleteSessionsConfirmState) => BulkDeleteSessionsConfirmState)) => void;
  readonly rowOrderRegistry?: {
    getSessionsById: () => ReadonlyMap<string, Session>;
    getLifecycleById: () => ReadonlyMap<string, SessionRowLifecycle>;
    getWorks: () => readonly SessionRowOrderWork[];
  } | null;
  readonly unavailable?: string | null;
  expandDestructiveSelection?: (ids: string[], hardDelete: boolean) => Promise<string[] | null>;
  describeFailure?: (error: Error) => string;
  notifyFinishWorkOutcome?: (outcome: FinishWorktreeWorkOutcome, label: string) => void;
  getSelectAll?: (scope: string | null) => { ids: string[]; scopeKey: string | null } | null;
};

export type SidebarBulkActions = {
  readonly selectionModeEnabled: boolean;
  readonly selectedIdsSize: number;
  readonly derivedSelectionScope: string | null;
  readonly bulkScopeFolders: SessionFolder[];
  readonly bulkScopeIsArchived: boolean;
  readonly bulkCanMoveToFolder: boolean;
  readonly bulkCanRemoveFromFolder: boolean;
  readonly bulkShowsMarkDone: boolean;
  readonly bulkCanMarkDone: boolean;
  readonly unavailable: string | null;
  handleBulkMoveToFolder: (folderId: string) => void;
  handleBulkCreateFolderAndMove: () => void;
  handleBulkRemoveFromFolder: () => void;
  handleBulkRestore: () => void;
  handleBulkMarkDone: () => void;
  handleBulkArchive: () => void;
  handleBulkHardDelete: () => void;
  handleExitSelectionMode: () => void;
  confirmBulkDelete: () => Promise<void> | void;
};

export type SessionFoldersView = {
  readonly foldersMap: Record<string, SessionFolder[]>;
  createFolder: (scopeKey: string, name: string) => { id: string; name: string };
  addSessionsToFolder: (scopeKey: string, folderId: string, sessionIds: string[]) => void;
  removeSessionsFromFolders: (scopeKey: string, sessionIds: string[]) => void;
};

export type SessionActionsView = {
  archiveSessions: (ids: string[]) => Promise<{ archivedIds: string[]; failedIds: string[] }>;
  unarchiveSessions: (ids: string[]) => Promise<{ restoredIds: string[]; failedIds: string[] }>;
  deleteSessions: (ids: string[]) => Promise<{ deletedIds: string[]; failedIds: string[] }>;
};

export type SessionBulkActionsProps = {
  getFolderScopesForProject: (projectId: string) => readonly { scopeKey: string; directory: string | null }[];
  isInlineEditing: boolean;
  startFolderRename: (scopeKey: string, folder: { id: string; name: string }) => void;
  folderOwnerKeyBySessionId: ReadonlyMap<string, string>;
  rowModel?: SessionSidebarRowModel;
  sessionFolders?: SessionFoldersView;
  sessionActions?: SessionActionsView;
  testID?: string;
  useSidebarBulkActions?: (args: SidebarBulkActionsArgs) => SidebarBulkActions;
  markSessionsDone?: (sessions: Session[]) => Promise<{ doneIds: string[]; failedIds: string[] } | null>;
  finishBulkDoneWork?: (work: SessionRowOrderWork, doneIds: ReadonlySet<string>, archiveOnDone: boolean) => Promise<FinishWorktreeWorkOutcome> | null;
};

const EMPTY_FOLDERS: Record<string, SessionFolder[]> = {};
const EMPTY_SESSIONS: ReadonlyMap<string, Session> = new Map();
const EMPTY_LIFECYCLE: ReadonlyMap<string, SessionRowLifecycle> = new Map();

const withLoadedSessions = (listed: ReadonlyMap<string, SessionRowLifecycle>, ids: readonly string[]): ReadonlyMap<string, SessionRowLifecycle> => {
  const { entityById } = useGlobalSessionsStore.getState();
  const unlisted = ids.flatMap((id): [string, SessionRowLifecycle][] => {
    const session = listed.has(id) ? undefined : entityById.get(id);
    return session ? [[id, session]] : [];
  });
  return unlisted.length > 0 ? new Map([...listed, ...unlisted]) : listed;
};

const selectAllInScope = (
  model: SessionSidebarRowModel | undefined,
  scope: string | null,
): { ids: string[]; scopeKey: string | null } | null => {
  const first = model?.selectionEntries[0];
  if (!first) return null;
  const scopeKey = scope ?? first.scopeKey;
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const entry of model.selectionEntries) {
    if (scopeKey && entry.scopeKey !== scopeKey) continue;
    const range = entry.descendantRange;
    const entryIds = range ? [entry.id, ...model.selectionDescendantIds.slice(range[0], range[1])] : [entry.id];
    for (const id of entryIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
  }
  return ids.length > 0 ? { ids, scopeKey } : null;
};

export function SessionBulkActions(props: SessionBulkActionsProps) {
  const bulkDeleteConfirm = signal<BulkDeleteSessionsConfirmState>(null);
  const showDeletionDialog = select(useUIStore, (state) => state.showDeletionDialog);
  const sessionWorkEnabled = select(useUIStore, (state) => state.sessionWorkEnabled);
  const lifecycle = computed(() => props.rowModel ? mergeSessionRowLifecycle(props.rowModel.selectionEntries, props.rowModel.sessionById) : EMPTY_LIFECYCLE);
  const unavailable = useHook(() => {
    const selectedIds = useSessionMultiSelectStore((state) => state.selectedIds);
    const sessions = props.rowModel?.sessionById;
    const offline = useNodesStore((state) => {
      for (const id of selectedIds) {
        const directory = sessions?.get(id)?.directory;
        const machine = nodeIdOfLocation(directory);
        if (machine && state.nodes.get(machine)?.reach !== "online") return directory;
      }
      return null;
    });
    return useMachineActionUnavailable(offline);
  });

  const args: SidebarBulkActionsArgs = {
    get isInlineEditing() {
      return props.isInlineEditing;
    },
    get showDeletionDialog() {
      return showDeletionDialog();
    },
    get foldersMap() {
      return props.sessionFolders?.foldersMap ?? EMPTY_FOLDERS;
    },
    getFolderScopesForProject: (projectId) => props.getFolderScopesForProject(projectId),
    get folderOwnerKeyBySessionId() {
      return props.folderOwnerKeyBySessionId;
    },
    addSessionsToFolder: (scopeKey, folderId, sessionIds) => props.sessionFolders?.addSessionsToFolder(scopeKey, folderId, sessionIds),
    removeSessionsFromFolders: (scopeKey, sessionIds) => props.sessionFolders?.removeSessionsFromFolders(scopeKey, sessionIds),
    createFolderAndStartRename: (scopeKey) => {
      const folder = props.sessionFolders?.createFolder(scopeKey, t("sessions.sidebar.folders.newFolderTitle"));
      if (!folder) return null;
      props.startFolderRename(scopeKey, folder);
      return folder;
    },
    rowOrderRegistry: props.rowModel ? {
      getSessionsById: () => props.rowModel?.sessionById ?? EMPTY_SESSIONS,
      getLifecycleById: () => withLoadedSessions(lifecycle(), bulkDeleteConfirm()?.sessionIds ?? []),
      getWorks: () => props.rowModel?.selectionWorks ?? [],
    } : null,
    get unavailable() {
      return unavailable();
    },
    expandDestructiveSelection: async (ids, hardDelete) => {
      if (!areChildSessionsWindowed()) return ids;
      if (!(await ensureLineageLoaded(ids))) return null;
      return [...new Set(ids.flatMap((id) => [id, ...collectSessionSubtreeIds(id, [], hardDelete)]))];
    },
    describeFailure: (error) => describeSessionActionError(error, translateUi),
    notifyFinishWorkOutcome: (outcome, label) => toastFinishWorkOutcome(outcome, label, translateUi),
    getSelectAll: (scope) => selectAllInScope(props.rowModel, scope),
    archiveSessions: (ids) => (props.sessionActions?.archiveSessions ?? useSessionUIStore.getState().archiveSessions)(ids),
    unarchiveSessions: (ids) => (props.sessionActions?.unarchiveSessions ?? useSessionUIStore.getState().unarchiveSessions)(ids),
    deleteSessions: (ids) => (props.sessionActions?.deleteSessions ?? useSessionUIStore.getState().deleteSessions)(ids),
    markSessionsDone: (sessions) => props.markSessionsDone?.(sessions) ?? Promise.resolve(null),
    finishWork: (work, doneIds) => props.finishBulkDoneWork?.(work, doneIds, useUIStore.getState().worktreeArchiveOnDoneEnabled) ?? null,
    get sessionWorkEnabled() {
      return props.markSessionsDone ? sessionWorkEnabled() : false;
    },
    get bulkDeleteConfirm() {
      return bulkDeleteConfirm();
    },
    setBulkDeleteConfirm: (next) => bulkDeleteConfirm.set(typeof next === "function" ? next(untracked(bulkDeleteConfirm)) : next),
  };

  const bulk = useHook(() => (props.useSidebarBulkActions ?? useSidebarBulkActions)(args));

  return [
    () => (bulk().selectionModeEnabled ? (
        <BulkActionBar
          testID={props.testID}
          selectedCount={bulk().selectedIdsSize}
          scopeKey={bulk().derivedSelectionScope}
          scopeFolders={bulk().bulkScopeFolders}
          archivedBucket={bulk().bulkScopeIsArchived}
          onMoveToFolder={bulk().handleBulkMoveToFolder}
          onCreateFolderAndMove={bulk().handleBulkCreateFolderAndMove}
          onRemoveFromFolder={bulk().handleBulkRemoveFromFolder}
          canFileSelection={bulk().bulkCanMoveToFolder}
          canRemoveFromFolder={bulk().bulkCanRemoveFromFolder}
          onRestore={bulk().handleBulkRestore}
          showMarkDone={bulk().bulkShowsMarkDone}
          canMarkDone={bulk().bulkCanMarkDone}
          unavailable={bulk().unavailable}
          onMarkDone={bulk().handleBulkMarkDone}
          onArchive={bulk().handleBulkArchive}
          onDelete={bulk().handleBulkHardDelete}
          onDone={bulk().handleExitSelectionMode}
        />
      ) : null),
      <BulkSessionDeleteConfirmDialog
        value={bulkDeleteConfirm()}
        setValue={(next: BulkDeleteSessionsConfirmState) => bulkDeleteConfirm.set(next)}
        showDeletionDialog={showDeletionDialog()}
        setShowDeletionDialog={(next: boolean) => useUIStore.getState().setShowDeletionDialog(next)}
        onConfirm={() => bulk().confirmBulkDelete()}
      />,
  ];
}
