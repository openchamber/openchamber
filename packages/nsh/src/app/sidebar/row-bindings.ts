import type { Accessor, PressEvent } from "nsh";

import { sessionExpansionKey } from "@/components/session/sidebar/sessionSidebarRowModel";
import { toggleSessionRead } from "@/components/session/sessionReadActions";
import { openSessionInSidePanel } from "@/components/session/sessionSidePanel";
import type { SessionRowOrderEntry } from "@/components/session/sidebar/sessions/sessionRowOrder";
import { selectBlockingBadgeSessions } from "@/components/session/sidebar/sessions/sessionNodeItemUtils";
import { useFolderGoneLabel } from "@/components/session/sidebar/sessions/useFolderGoneLabel";
import { useSessionRowContext } from "@/components/session/sidebar/sessions/useSessionRowContext";
import { useSessionRowLiveState } from "@/components/session/sidebar/sessions/useSessionRowLiveState";
import { useSessionRowPlace } from "@/components/session/sidebar/sessions/useSessionRowPlace";
import { useShowsOpenHiddenSession } from "@/components/session/sidebar/sessions/useShowsOpenHiddenSession";
import { useSessionRowWork } from "@/components/session/sidebar/sessions/useSessionRowWork";
import { useI18n } from "@/lib/i18n/useI18n";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import { useSessionActivityStartedAt } from "@/sync/session-activity-timing";
import { findBlockingRequestTarget, openBlockingRequestTarget } from "@/sync/session-request-hooks";
import { useHasSessionTurnDuration, useSessionFinishedTurnDurationMs } from "@/sync/session-turn-duration";

import { useSessionRowInteractions } from "../../ported/components/session/sidebar/sessions/useSessionRowInteractions";
import { useHook } from "../../state/hooks/use-hook";
import type { ReadOnPress } from "./read-ahead";
import type { SessionRowBindings, SessionTreeItemProps } from "../../ui/session-tree-item";

type TreeItemFolders = Required<Pick<SessionTreeItemProps, "createFolder" | "expandParentFolder">>;
type LiveState = ReturnType<typeof useSessionRowLiveState>;
export type SidebarRowOrder = () => { entries: readonly SessionRowOrderEntry[]; descendantIds: readonly string[] };
export type NativeTurnActivity = Accessor<(sessionId: string) => LiveState["turnActivity"]>;

// React's SessionNodeItem reads a row's place, context, live state and work through its hooks; the NSH
// row takes them as props. The place gives the row its directory and folder authority, which
// the session menu's Move to folder needs; the work gives Track as in work, Mark done and the
// pinned-out-of-work item.
//
// NSH's sync bridge never feeds the global session status store the live state reads, so a
// running turn comes from the native rows' busy flag (with its parents as "subagent"), as the
// session switcher reads it: the store's activity first, the native one when it has none. The
// row then derives the rest of its live state from that activity with React's formulas.
export function sidebarRowBindings(nativeActivity: NativeTurnActivity, getRowOrder: SidebarRowOrder, readAhead: ReadOnPress): (row: SessionTreeItemProps) => SessionRowBindings {
  return (row) => {
    const hooked = useHook(() => {
      const { t } = useI18n();
      const node = row.node;
      const sessionId = node.session.id;
      const archivedBucket = row.archivedBucket ?? false;
      const place = useSessionRowPlace({
        session: node.session,
        groupDirectory: row.groupDirectory,
        projectId: row.projectId,
        ownerProjectId: row.ownerProjectId,
        selectionScopeKey: row.selectionScopeKey,
        folderOwnerKey: row.folderOwnerKey,
      });
      const rowContext = useSessionRowContext({
        node,
        projectId: row.projectId,
        secondaryMeta: row.secondaryMeta,
        renderContext: row.renderContext ?? "project",
        archivedBucket,
        isVSCode: false,
        sessionDirectory: place.sessionDirectory,
        sessionProjectId: place.sessionProjectId,
        projectRootDirectory: place.projectRootDirectory,
      });
      const showSubagentSessions = useSessionDisplayStore((state) => state.showSubagentSessions);
      const isExpanded = row.expandedParents.has(sessionExpansionKey(row.renderContext ?? "project", archivedBucket, sessionId));
      const showsOpenHiddenSession = useShowsOpenHiddenSession(node, isExpanded, showSubagentSessions, place.chatCovered);
      const stored = useSessionRowLiveState({
        node,
        sessionDirectory: place.sessionDirectory,
        isExpanded,
        showSubagentSessions,
        isActive: place.isActive,
        timelineBadgeSessionScopes: row.renderExtras?.blockingBadgeSessionScopes,
      });
      const turnActivity = stored.turnActivity ?? nativeActivity()(sessionId);
      const isStreaming = turnActivity !== null;
      const hasActivityDuration = useHasSessionTurnDuration(sessionId, isStreaming);
      const startedAt = useSessionActivityStartedAt(sessionId);
      const settledMs = useSessionFinishedTurnDurationMs(sessionId);
      const liveState: LiveState = stored.turnActivity === turnActivity ? stored : {
        ...stored,
        turnActivity,
        isStreaming,
        isFailed: false,
        showUnreadStatus: false,
        showStatusMarker: true,
        showActivityDuration: hasActivityDuration,
      };
      const work = useSessionRowWork({
        node,
        ownsWork: row.ownsWork ?? true,
        archivedBucket,
        groupDirectory: row.groupDirectory,
        pinnedSessionIds: row.pinnedSessionIds,
        sessionDirectory: place.sessionDirectory,
        isStreaming,
      });
      const selection = useSessionRowInteractions({
        node,
        sessionDirectory: place.sessionDirectory,
        sessionTitle: node.session.title || t("sessions.sidebar.session.untitled"),
        sessionRowKey: row.rowKey ?? sessionExpansionKey(row.renderContext ?? "project", archivedBucket, sessionId),
        selectionScopeKey: place.selectionScopeKey,
        needsAttention: stored.needsAttention,
        getRowOrder,
        toggleSessionRead: (id, unread) => toggleSessionRead(id, unread, t),
        openSessionInSidePanel,
      });
      const folderGoneLabel = useFolderGoneLabel(archivedBucket ? null : node.session.directory);
      return { place, rowContext, showsOpenHiddenSession, liveState, work, selection, folderGoneLabel, turnDuration: { startedAt, settledMs } };
    });
    return {
      get place() { return hooked().place; },
      get rowContext() { return hooked().rowContext; },
      get showsOpenHiddenSession() { return hooked().showsOpenHiddenSession; },
      get liveState() { return hooked().liveState; },
      get work() { return hooked().work; },
      get folderGoneLabel() { return hooked().folderGoneLabel; },
      get turnDuration() { return hooked().turnDuration; },
      get selectionModeEnabled() { return hooked().selection.selectionModeEnabled; },
      get isRowSelected() { return hooked().selection.isRowSelected; },
      selectRow: ({ modifiers }: PressEvent, openSession) => hooked().selection.handleRowSelect(openSession, {
        shiftKey: modifiers.shift, altKey: modifiers.alt, ctrlKey: modifiers.control,
      }),
      readAhead: () => {
        if (!hooked().selection.selectionModeEnabled) readAhead({ id: row.node.session.id, directory: hooked().place.sessionDirectory });
      },
      openBlockingRequest: (kind, openSession) => {
        const isExpanded = row.expandedParents.has(sessionExpansionKey(row.renderContext ?? "project", row.archivedBucket ?? false, row.node.session.id));
        const badgeSessions = row.renderExtras?.blockingBadgeSessionScopes
          ?.flatMap(({ directory, sessionIDs }) => sessionIDs.map((sessionID) => ({ sessionID, directory })))
          ?? selectBlockingBadgeSessions(row.node, isExpanded, hooked().place.sessionDirectory, useSessionDisplayStore.getState().showSubagentSessions);
        const target = findBlockingRequestTarget(badgeSessions, kind);
        if (target) openBlockingRequestTarget(target, openSession);
      },
    };
  };
}

// React's SessionTreeItem creates a row's inline folder with the folder store, unfolding the
// parent folder first when it is folded.
export const sessionTreeItemFolders: TreeItemFolders = {
  createFolder: (scopeKey, title, parentId) => useSessionFoldersStore.getState().createFolder(scopeKey, title, parentId),
  expandParentFolder: (parentId) => {
    const folders = useSessionFoldersStore.getState();
    if (folders.collapsedFolderIds.has(parentId)) folders.toggleFolderCollapse(parentId);
  },
};
