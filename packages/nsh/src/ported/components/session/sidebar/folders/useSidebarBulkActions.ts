import { useCallback, useEffect, useRef } from "react";
import { keymap } from "nsh";
import type { Dispatch, SetStateAction } from "react";

import type { SessionRowLifecycle, SessionRowOrderWork } from "@/components/session/sidebar/sessions/sessionRowOrder";
import type { BulkDeleteSessionsConfirmState } from "@/components/session/sidebar/shell/ConfirmDialogs";
import type { FinishWorktreeWorkOutcome } from "@/components/session/sidebar/works/workActions";
import type { Session } from "@/lib/opencode/model";
import { normalizePath } from "@/lib/pathNormalization";
import { isSessionInWork } from "@/lib/sessionWorkMetadata";
import type { SessionFolder } from "@/stores/useSessionFoldersStore";
import { useKeybinds } from "@/hooks/useKeybind";
import { useSessionMultiSelectStore } from "@/stores/useSessionMultiSelectStore";
import { takeSessionActionFailure } from "@/sync/session-action-failures";

import { focusedField } from "../../../../../host/focus";
import { t } from "../../../../../lib/i18n";
import { toast } from "../../../../../ui/toast";
import { onUnclaimedEscape } from "../../../../../ui/tooltip-escape";

type RowOrder = {
  getSessionsById: () => ReadonlyMap<string, Session>;
  getLifecycleById: () => ReadonlyMap<string, SessionRowLifecycle>;
  getWorks: () => readonly SessionRowOrderWork[];
};

export type SidebarBulkActionsArgs = {
  isInlineEditing: boolean;
  showDeletionDialog: boolean;
  foldersMap: Record<string, SessionFolder[]>;
  getFolderScopesForProject: (projectId: string) => readonly { scopeKey: string; directory: string | null }[];
  folderOwnerKeyBySessionId: ReadonlyMap<string, string>;
  addSessionsToFolder: (scopeKey: string, folderId: string, sessionIds: string[]) => void;
  removeSessionsFromFolders: (scopeKey: string, sessionIds: string[]) => void;
  createFolderAndStartRename: (scopeKey: string, parentId?: string | null) => { id: string } | null;
  archiveSessions: (ids: string[]) => Promise<{ archivedIds: string[]; failedIds: string[] }>;
  unarchiveSessions: (ids: string[]) => Promise<{ restoredIds: string[]; failedIds: string[] }>;
  deleteSessions: (ids: string[]) => Promise<{ deletedIds: string[]; failedIds: string[] }>;
  markSessionsDone: (sessions: Session[]) => Promise<{ doneIds: string[]; failedIds: string[] } | null>;
  finishWork: (work: SessionRowOrderWork, doneIds: ReadonlySet<string>) => Promise<FinishWorktreeWorkOutcome> | null;
  sessionWorkEnabled: boolean;
  bulkDeleteConfirm: BulkDeleteSessionsConfirmState;
  setBulkDeleteConfirm: Dispatch<SetStateAction<BulkDeleteSessionsConfirmState>>;
  rowOrderRegistry?: RowOrder | null;
  unavailable?: string | null;
  expandDestructiveSelection?: (ids: string[], hardDelete: boolean) => Promise<string[] | null>;
  getSelectAll?: (scope: string | null) => { ids: string[]; scopeKey: string | null } | null;
  describeFailure?: (error: Error) => string;
  notifyFinishWorkOutcome?: (outcome: FinishWorktreeWorkOutcome, label: string) => void;
};

const EMPTY_SESSIONS: ReadonlyMap<string, Session> = new Map();
const EMPTY_LIFECYCLE: ReadonlyMap<string, SessionRowLifecycle> = new Map();

export function resolveSelectionFolderScopes(selectionScope: string | null, getScopes: SidebarBulkActionsArgs["getFolderScopesForProject"]): string[] {
  if (!selectionScope) return [];
  const scopes = getScopes(selectionScope);
  return scopes.length ? scopes.map(({ scopeKey }) => scopeKey) : [selectionScope];
}

export function resolveSelectionFolderIds(
  sessionIds: readonly string[],
  ownerKey: string | null,
  owners: ReadonlyMap<string, string>,
): string[] {
  if (!ownerKey) return [];
  const ids: string[] = [];
  for (const id of sessionIds) {
    const owner = owners.get(id);
    if (!owner) return [];
    if (owner === ownerKey) ids.push(id);
  }
  return ids;
}

function isNewlyCompletable(session: Session): boolean {
  return !session.parentID && !session.time?.archived && isSessionInWork(session);
}

export function selectSessionsToMarkDone(ids: Iterable<string>, sessionsById: ReadonlyMap<string, Session>): Session[] {
  const sessions: Session[] = [];
  for (const id of ids) {
    const session = sessionsById.get(id);
    if (session && isNewlyCompletable(session)) sessions.push(session);
  }
  return sessions;
}

function allArchived(ids: readonly string[], lifecycle: ReadonlyMap<string, SessionRowLifecycle>): boolean {
  return ids.length > 0 && ids.every((id) => {
    const state = lifecycle.get(id);
    return state?.archived ?? Boolean(state?.time?.archived);
  });
}

export function resolveBulkDeleteConfirmation(
  value: NonNullable<BulkDeleteSessionsConfirmState>,
  lifecycle: ReadonlyMap<string, SessionRowLifecycle>,
): { ready: true; value: NonNullable<BulkDeleteSessionsConfirmState> }
  | { ready: false; value: BulkDeleteSessionsConfirmState } {
  const sessionIds = value.sessionIds.filter((id) => lifecycle.has(id));
  if (!sessionIds.length) return { ready: false, value: null };
  const archivedBucket = value.archivedBucket || allArchived(sessionIds, lifecycle);
  return {
    ready: sessionIds.length === value.sessionIds.length && archivedBucket === value.archivedBucket,
    value: { sessionIds, sessionCount: sessionIds.length, archivedBucket },
  };
}

type WorkSnapshot = { work: SessionRowOrderWork; directory: string; ids: string[]; label: string };

function snapshotWorks(works: readonly SessionRowOrderWork[]): WorkSnapshot[] {
  const snapshots: WorkSnapshot[] = [];
  for (const work of works) {
    const { group } = work;
    const directory = normalizePath(group.directory ?? null);
    if (!directory || group.worktree?.pinnedAt !== undefined) continue;
    const nodes = [...group.sessions];
    const ids: string[] = [];
    while (nodes.length > 0) {
      const node = nodes.pop();
      if (!node) continue;
      if (isNewlyCompletable(node.session)) ids.push(node.session.id);
      nodes.push(...node.children);
    }
    if (ids.length) snapshots.push({
      work, ids, directory,
      label: group.worktree?.title?.trim() || group.branch?.trim() || group.worktree?.branch?.trim() || group.label,
    });
  }
  return snapshots;
}

const RESULTS = {
  archive: ["sessions.sidebar.bulkActions.archivedSingle", "sessions.sidebar.bulkActions.archivedPlural", "sessions.sidebar.bulkActions.failedArchiveSingle", "sessions.sidebar.bulkActions.failedArchivePlural"],
  delete: ["sessions.sidebar.bulkActions.deletedSingle", "sessions.sidebar.bulkActions.deletedPlural", "sessions.sidebar.bulkActions.failedDeleteSingle", "sessions.sidebar.bulkActions.failedDeletePlural"],
  restore: ["sessions.sidebar.bulkActions.restoredSingle", "sessions.sidebar.bulkActions.restoredPlural", "sessions.sidebar.bulkActions.failedRestoreSingle", "sessions.sidebar.bulkActions.failedRestorePlural"],
  done: ["sessions.sidebar.bulkActions.markedDoneSingle", "sessions.sidebar.bulkActions.markedDonePlural", "sessions.sidebar.bulkActions.failedMarkDoneSingle", "sessions.sidebar.bulkActions.failedMarkDonePlural"],
} as const;

function reportResult(kind: keyof typeof RESULTS, success: string[], failed: string[], describe?: SidebarBulkActionsArgs["describeFailure"]) {
  const [single, plural, failedSingle, failedPlural] = RESULTS[kind];
  if (success.length) toast.success(t(success.length === 1 ? single : plural, { count: success.length }));
  if (!failed.length) return;
  const error = takeSessionActionFailure(failed);
  const description = error ? (describe?.(error) ?? (error.message || t("sessions.sidebar.session.action.noDetails"))) : undefined;
  toast.error(t(failed.length === 1 ? failedSingle : failedPlural, { count: failed.length }), { description });
}

export function useSidebarBulkActions(args: SidebarBulkActionsArgs) {
  const selectionModeEnabled = useSessionMultiSelectStore((state) => state.enabled);
  const selectedIds = useSessionMultiSelectStore((state) => state.selectedIds);
  const derivedSelectionScope = useSessionMultiSelectStore((state) => state.scopeKey);
  const store = useSessionMultiSelectStore.getState;
  const { rowOrderRegistry, unavailable = null, foldersMap } = args;
  const ids = Array.from(selectedIds);
  const hasSelection = ids.length > 0 && !unavailable;
  const lifecycle = () => rowOrderRegistry?.getLifecycleById() ?? EMPTY_LIFECYCLE;
  const marked = () => selectSessionsToMarkDone(ids, rowOrderRegistry?.getSessionsById() ?? EMPTY_SESSIONS);
  const bulkScopeIsArchived = allArchived(ids, lifecycle());
  const bulkShowsMarkDone = args.sessionWorkEnabled && !bulkScopeIsArchived;
  const folderIds = resolveSelectionFolderIds(ids, derivedSelectionScope, args.folderOwnerKeyBySessionId);
  const scopes = resolveSelectionFolderScopes(derivedSelectionScope, args.getFolderScopesForProject);
  const root = scopes[0];

  const moveToFolder = (scope: string, folderId: string) => {
    if (folderIds.length === 0) return;
    for (const previous of scopes) if (previous !== scope) args.removeSessionsFromFolders(previous, folderIds);
    args.addSessionsToFolder(scope, folderId, folderIds);
  };
  const executeBulkDelete = async (targets: string[], hard: boolean) => {
    if (!targets.length) return;
    if (hard) {
      const { deletedIds, failedIds } = await args.deleteSessions(targets);
      reportResult("delete", deletedIds, failedIds, args.describeFailure);
      store().removeMany(deletedIds);
    } else {
      const { archivedIds, failedIds } = await args.archiveSessions(targets);
      reportResult("archive", archivedIds, failedIds, args.describeFailure);
      store().removeMany(archivedIds);
    }
  };
  const requestBulkDestructive = async (hard: boolean) => {
    if (!hasSelection) return;
    const targets = args.expandDestructiveSelection ? await args.expandDestructiveSelection(ids, hard) : ids;
    if (!targets) {
      toast.error(t(hard ? "sessions.sidebar.session.delete.error" : "sessions.sidebar.session.archive.error"));
      return;
    }
    if (!args.showDeletionDialog) await executeBulkDelete(targets, hard);
    else args.setBulkDeleteConfirm({ sessionIds: targets, sessionCount: targets.length, archivedBucket: hard });
  };
  const handleBulkDelete = () => { void requestBulkDestructive(bulkScopeIsArchived); };

  const selectionKeysApply = useCallback(
    (): boolean => !(args.isInlineEditing || args.bulkDeleteConfirm) && focusedField() === null,
    [args.isInlineEditing, args.bulkDeleteConfirm],
  );
  useEffect(() => {
    if (!selectionModeEnabled) return;
    const leave = () => {
      if (selectionKeysApply()) store().disable();
    };
    const unbind = keymap.bind("escape", leave, { when: "notEditing", overFocused: true });
    const unlisten = onUnclaimedEscape(leave);
    return () => {
      unlisten();
      unbind();
    };
  }, [selectionModeEnabled, selectionKeysApply, store]);
  useKeybinds(selectionModeEnabled ? {
    sessions_bulk_delete: () => {
      if (!selectionKeysApply()) return false;
      handleBulkDelete();
    },
    sessions_select_all: () => {
      if (!selectionKeysApply()) return false;
      const selection = args.getSelectAll?.(store().scopeKey);
      if (!selection) return false;
      store().replaceAll(selection.ids, selection.scopeKey);
    },
  } : {});

  const runningDone = useRef(false);
  return {
    selectionModeEnabled,
    hasSelection,
    selectedIdsSize: ids.length,
    bulkScopeIsArchived,
    derivedSelectionScope,
    bulkScopeFolders: root ? foldersMap[root] ?? [] : [],
    bulkCanMoveToFolder: folderIds.length > 0,
    bulkCanRemoveFromFolder: hasSelection && scopes.some((scope) =>
      foldersMap[scope]?.some((folder) => folder.sessionIds.some((id) => selectedIds.has(id)))),
    bulkShowsMarkDone,
    bulkCanMarkDone: bulkShowsMarkDone && hasSelection && marked().length > 0,
    unavailable,
    handleToggleSelectionMode: () => store().toggleMode(),
    handleExitSelectionMode: () => store().disable(),
    handleBulkMoveToFolder: (folderId: string) => {
      if (!hasSelection) return;
      const scope = scopes.find((key) => foldersMap[key]?.some((folder) => folder.id === folderId));
      if (scope) moveToFolder(scope, folderId);
    },
    handleBulkCreateFolderAndMove: () => {
      if (!root || !hasSelection || !folderIds.length) return;
      const folder = args.createFolderAndStartRename(root);
      if (folder) moveToFolder(root, folder.id);
    },
    handleBulkRemoveFromFolder: () => {
      if (hasSelection && folderIds.length) for (const scope of scopes) args.removeSessionsFromFolders(scope, folderIds);
    },
    handleBulkDelete,
    handleBulkArchive: () => { void requestBulkDestructive(false); },
    handleBulkHardDelete: () => { void requestBulkDestructive(true); },
    handleBulkRestore: async () => {
      if (!hasSelection || !bulkScopeIsArchived) return;
      const { restoredIds, failedIds } = await args.unarchiveSessions(ids);
      reportResult("restore", restoredIds, failedIds, args.describeFailure);
      store().removeMany(restoredIds);
    },
    handleBulkMarkDone: async () => {
      if (runningDone.current || unavailable) return;
      const sessions = marked();
      if (!sessions.length) return;
      const works = snapshotWorks(rowOrderRegistry?.getWorks() ?? []);
      runningDone.current = true;
      try {
        const result = await args.markSessionsDone(sessions);
        if (!result) return;
        const { doneIds, failedIds } = result;
        reportResult("done", doneIds, failedIds, args.describeFailure);
        const failed = new Set(failedIds);
        store().removeMany(ids.filter((id) => !failed.has(id)));
        const done = new Set(doneIds);
        const seen = new Set<string>();
        await Promise.all(works.map(async ({ ids: workIds, directory, work, label }) => {
          if (seen.has(directory) || !workIds.every((id) => done.has(id))) return;
          seen.add(directory);
          const pending = args.finishWork(work, done);
          if (pending) {
            const outcome = await pending;
            args.notifyFinishWorkOutcome?.(outcome, label);
          }
        }));
      } finally {
        runningDone.current = false;
      }
    },
    confirmBulkDelete: async () => {
      if (!args.bulkDeleteConfirm) return;
      const resolution = resolveBulkDeleteConfirmation(args.bulkDeleteConfirm, lifecycle());
      if (!resolution.ready) {
        args.setBulkDeleteConfirm(resolution.value);
        return;
      }
      args.setBulkDeleteConfirm(null);
      await executeBulkDelete(resolution.value.sessionIds, resolution.value.archivedBucket);
    },
  };
}
