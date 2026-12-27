import { cleanup, computed, signal, untracked } from "nsh";
import type { PressEvent } from "nsh";

import type { Session } from "@/lib/opencode/model";
import type { SessionTreeItemProps as ReactProps } from "@/components/session/sidebar/sessions/SessionTreeItem";
import type { SessionNodeItemProps as ReactNodeProps } from "@/components/session/sidebar/sessions/sessionNodeItemProps";
import type { DeleteSessionConfirmState } from "@/components/session/sidebar/shell/ConfirmDialogs";
import type { SessionNode } from "@/components/session/sidebar/types";
import { guardGuestPageLeave } from "@/lib/guests/page-dirty";
import { captureRuntimeInstance, getRuntimeKey } from "@/lib/runtime-switch";
import { useUIStore } from "@/stores/useUIStore";
import type { BlockingRequestKind } from "@/sync/session-request-hooks";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { SessionDeleteConfirmDialog } from "./confirm-dialogs";
import { SessionNodeItem } from "./session-node-item";
import type { SessionNodeItemProps } from "./session-node-item";
import { toast } from "./toast";

type Removal = NonNullable<DeleteSessionConfirmState>;
type RemovalSource = Parameters<ReactNodeProps["handleDeleteSession"]>[1];
type Folder = { id: string; name: string };

export type SessionTreeItemProps = Omit<ReactProps, "startSessionWorktreeMenuLoad"> & {
  underMachine?: boolean;
  startSessionWorktreeMenuLoad?: ReactProps["startSessionWorktreeMenuLoad"];
  listedChildrenFor?: (node: SessionNode) => readonly SessionNode[];
  resolveDescendantIds?: (node: SessionNode, hardDelete: boolean) => string[] | null | Promise<string[] | null>;
  onRemoveSession?: (removal: Removal) => void | Promise<void>;
  onRestoreSession?: (session: Session) => void | Promise<void>;
  onRenameSession?: (sessionId: string, title: string) => void | Promise<void>;
  selectSession?: (sessionId: string, directory: string | null) => void | Promise<void>;
  expandParentFolder?: (parentId: string) => void;
  createFolder?: (scopeKey: string, title: string, parentId?: string | null) => Folder;
  /** Called once per row with the row's own props: what React's SessionNodeItem reads through its hooks. */
  rowBindings?: (row: SessionTreeItemProps) => SessionRowBindings;
  testID?: string;
};

export type SessionRowBindings = Partial<Pick<SessionNodeItemProps, "actionLayout" | "liveNode" | "liveState" | "menuSupport" | "place" | "rowContext" | "showsOpenHiddenSession" | "updatedLabel" | "compactUpdatedLabel" | "work" | "isPinnedSession" | "turnDuration" | "folderGoneLabel" | "selectionModeEnabled" | "isRowSelected" | "readAhead">> & {
  selectRow?: (event: PressEvent, openSession: (sessionId: string, directory: string | null) => void) => void;
  openBlockingRequest?: (kind: BlockingRequestKind, openSession: (sessionId: string, directory: string) => void) => void;
};

const EMPTY_EDITING = new Set<string>();

export function SessionTreeItem(props: SessionTreeItemProps) {
  const showDeletionDialog = select(useUIStore, (state) => state.showDeletionDialog);
  const rowKey = () => props.rowKey ?? `${props.renderContext ?? "project"}:${props.archivedBucket ? "archived" : "active"}:${props.node.session.id}`;
  const listedChildren = computed(() => props.listedChildrenFor?.(props.node) ?? props.node.children);
  const bindings = untracked(() => props.rowBindings?.(props));
  const confirmation = signal<{ row: string; sessionId: string; runtimeKey: string; removal: Removal } | null>(null);
  const currentConfirmation = () => {
    const state = confirmation();
    return state?.row === rowKey() && state.sessionId === props.node.session.id && state.runtimeKey === getRuntimeKey() ? state.removal : null;
  };
  const setConfirmation = (removal: DeleteSessionConfirmState) => {
    confirmation.set(removal ? { row: rowKey(), sessionId: props.node.session.id, runtimeKey: getRuntimeKey(), removal } : null);
  };
  const latestRemoval = new Map<string, number>();
  let mounted = true;
  cleanup(() => { mounted = false; });

  const handleDeleteSession = async (session: Session, source?: RemovalSource) => {
    const request = (latestRemoval.get(session.id) ?? 0) + 1;
    latestRemoval.set(session.id, request);
    const remove = props.onRemoveSession;
    const asks = showDeletionDialog() && !source?.skipConfirm;
    const isCurrentRuntime = captureRuntimeInstance();
    const occurrence = rowKey();
    const node = props.node;
    const archivedBucket = source?.hardDelete === true || (source?.archivedBucket === true && Boolean(session.time?.archived));
    let descendantIds: string[] | null;
    try {
      const resolved = props.resolveDescendantIds ? props.resolveDescendantIds(node, archivedBucket) : node.children.length ? null : [];
      descendantIds = resolved instanceof Promise ? await resolved : resolved;
    } catch {
      descendantIds = null;
    }
    if (latestRemoval.get(session.id) !== request || !isCurrentRuntime()) return;
    if (!descendantIds) {
      toast.error(t(archivedBucket ? "sessions.sidebar.session.delete.error" : "sessions.sidebar.session.archive.error"));
      return;
    }
    const removal = { session, descendantIds, archivedBucket };
    if (!asks) await remove?.(removal);
    else if (mounted && rowKey() === occurrence && props.node.session.id === node.session.id) setConfirmation(removal);
  };

  const cancelEdit = () => {
    props.setEditingId(null);
    props.setEditingRowKey(null);
    props.setEditTitle("");
  };
  const saveEdit = async (override?: string) => {
    if (props.editingId !== props.node.session.id || props.editingRowKey !== rowKey()) return;
    const title = (override ?? props.editTitle).trim();
    const sessionId = props.node.session.id;
    cancelEdit();
    if (!title) return;
    try {
      await (props.onRenameSession ?? snapshot(useSessionUIStore).updateSessionTitle)(sessionId, title);
    } catch (error) {
      toast.error(t("sessions.sidebar.session.rename.error", { detail: error instanceof Error ? error.message : String(error) }));
    }
  };
  const selectSession = (sessionId: string, directory: string | null) => {
    guardGuestPageLeave(() => {
      const ui = snapshot(useUIStore);
      ui.closeMainSurfaces();
      if (props.mobileVariant) ui.setSessionSwitcherOpen(false);
      if (snapshot(useSessionUIStore).currentSessionId === sessionId) {
        if (props.allowReselect) props.onSessionSelected?.(sessionId);
        return;
      }
      void (props.selectSession ?? snapshot(useSessionUIStore).setCurrentSession)(sessionId, directory);
      props.onSessionSelected?.(sessionId);
    });
  };

  return (
    <>
      <SessionNodeItem
        {...bindings}
        node={props.node} depth={props.depth ?? 0} ownsWork={props.ownsWork ?? true}
        groupDirectory={props.groupDirectory} projectId={props.projectId} folderOwnerKey={props.folderOwnerKey}
        ownerProjectId={props.ownerProjectId} selectionScopeKey={props.selectionScopeKey} archivedBucket={props.archivedBucket}
        secondaryMeta={props.secondaryMeta} underMachine={props.underMachine} renderContext={props.renderContext} detailed={props.detailed} repeat={props.repeat}
        testID={props.testID} rowKey={rowKey()} dragKey={props.dragKey ?? props.rowKey ?? props.node.session.id}
        pinnedSessionIds={props.pinnedSessionIds} expandedParents={props.expandedParents} hasListedChildren={listedChildren().length > 0}
        editingId={props.editingId} editingRowKey={props.editingRowKey} setEditingId={props.setEditingId} setEditingRowKey={props.setEditingRowKey}
        editTitle={props.editTitle} setEditTitle={props.setEditTitle} handleSaveEdit={saveEdit} handleCancelEdit={cancelEdit}
        toggleParent={props.toggleParent} handleSessionSelect={selectSession}
        selectRow={bindings?.selectRow ? (event: PressEvent) => bindings.selectRow?.(event, selectSession) : undefined}
        onOpenBlockingRequest={(kind: BlockingRequestKind) => bindings?.openBlockingRequest?.(kind, selectSession)}
        handleSessionDoubleClick={(sessionId: string, title: string) => { props.setEditingId(sessionId); props.setEditingRowKey(rowKey()); props.setEditTitle(title); }}
        openSidebarMenuKey={props.openSidebarMenuKey} setOpenSidebarMenuKey={props.setOpenSidebarMenuKey}
        startSessionWorktreeMenuLoad={props.startSessionWorktreeMenuLoad}
        createFolderAndStartRename={(scope: string, parent?: string | null) => {
          if (!scope || !props.createFolder) return null;
          if (parent) props.expandParentFolder?.(parent);
          const folder = props.createFolder(scope, t("sessions.sidebar.folders.newFolderTitle"), parent);
          props.startFolderRename(scope, folder);
          return folder;
        }}
        handleDeleteSession={handleDeleteSession} handleRestoreSession={async (session: Session) => {
          if (props.onRestoreSession) return props.onRestoreSession(session);
          const restored = await snapshot(useSessionUIStore).unarchiveSession(session.id);
          if (restored) toast.success(t("sessions.sidebar.session.restore.success"));
          else toast.error(t("sessions.sidebar.session.restore.error"));
        }}
        mobileVariant={props.mobileVariant} alwaysShowActions={props.alwaysShowActions}
        subtreeContainsEditing={props.renderExtras?.subtreeContainsEditing ?? EMPTY_EDITING}
        menuOpenSessionId={props.renderExtras?.menuOpenSessionId ?? null} nodeStructureKey={props.renderExtras?.nodeStructureKey ?? ""}
        blockingBadgeSessionScopes={props.renderExtras?.blockingBadgeSessionScopes} relativeTimeTick={props.renderExtras?.relativeTimeTick}
      >
        {props.renderChildren !== false ? (
          <Each of={listedChildren()} key={(child) => child.session.id}>
            {(child) => (
              <SessionTreeItem
                node={child()} depth={(props.depth ?? 0) + 1} ownsWork={false}
                groupDirectory={props.node.session.directory ?? props.groupDirectory} projectId={props.projectId}
                folderOwnerKey={props.folderOwnerKey} ownerProjectId={props.ownerProjectId} selectionScopeKey={props.selectionScopeKey}
                archivedBucket={props.archivedBucket} renderContext={props.renderContext}
                pinnedSessionIds={props.pinnedSessionIds} expandedParents={props.expandedParents} toggleParent={props.toggleParent}
                editingId={props.editingId} editingRowKey={props.editingRowKey} setEditingId={props.setEditingId} setEditingRowKey={props.setEditingRowKey}
                editTitle={props.editTitle} setEditTitle={props.setEditTitle}
                openSidebarMenuKey={props.openSidebarMenuKey} setOpenSidebarMenuKey={props.setOpenSidebarMenuKey}
                allowReselect={props.allowReselect} onSessionSelected={props.onSessionSelected}
                startFolderRename={props.startFolderRename} startSessionWorktreeMenuLoad={props.startSessionWorktreeMenuLoad} mobileVariant={props.mobileVariant} alwaysShowActions={props.alwaysShowActions}
                renderExtras={props.renderExtras?.childRenderExtrasFor?.(child())}
                listedChildrenFor={props.listedChildrenFor} resolveDescendantIds={props.resolveDescendantIds}
                onRemoveSession={props.onRemoveSession} onRestoreSession={props.onRestoreSession} onRenameSession={props.onRenameSession}
                selectSession={props.selectSession} createFolder={props.createFolder} expandParentFolder={props.expandParentFolder}
                rowBindings={props.rowBindings} testID={props.testID ? `${props.testID}-${child().session.id}` : undefined}
              />
            )}
          </Each>
        ) : null}
      </SessionNodeItem>
      {currentConfirmation() ? (
        <SessionDeleteConfirmDialog
          value={currentConfirmation()} setValue={setConfirmation} showDeletionDialog={showDeletionDialog()}
          setShowDeletionDialog={(show: boolean) => snapshot(useUIStore).setShowDeletionDialog(show)}
          onConfirm={async () => {
            const value = currentConfirmation();
            if (!value) return;
            setConfirmation(null);
            await props.onRemoveSession?.(value);
          }}
        />
      ) : null}
    </>
  );
}
