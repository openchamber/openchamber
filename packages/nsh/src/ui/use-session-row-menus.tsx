import { computed, signal } from "nsh";
import type { JSX } from "nsh";
import type { Session } from "@/lib/opencode/model";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { collectNodeDescendantSessions } from "@/components/session/sidebar/sessions/sessionNodeItemUtils";
import type { SessionNode } from "@/components/session/sidebar/types";
import type { useSessionRowMenus as useReactSessionRowMenus } from "@/components/session/sidebar/sessions/useSessionRowMenus";

import { snapshot } from "../state/bind";
import { MoveSessionDialog } from "./move-session-dialog";
import { SessionActionsMenuItems } from "./session-actions-menu-items";
import type { SessionActionsMenuItemsProps } from "./session-actions-menu-items";
import { contextSessionMenuSlots, dropdownSessionMenuSlots } from "./session-menu-slots";
import type { SessionMenuSlots } from "./session-menu-slots";
import { useSessionMarkdownExport } from "./use-session-markdown-export";

type ReactInput = Parameters<typeof useReactSessionRowMenus>[0];
type MenuKind = "overflow" | "context";

export type SessionRowMenusInput = Omit<ReactInput, "startSessionWorktreeMenuLoad"> & {
  startSessionWorktreeMenuLoad?: ReactInput["startSessionWorktreeMenuLoad"];
  isStreaming?: boolean;
  descendants?: readonly Session[];
  menuSupport?: Partial<Pick<SessionActionsMenuItemsProps, "worktreeMenu" | "folderMenu" | "shortcuts" | "canMoveToMachine" | "machineMove" | "openSessionInSidePanel" | "openMiniChatWindow" | "aiRenameAction">>;
  sessionExport?: { requestExport: (session: Session, directory: string | null, node: SessionNode) => void; dialog: JSX.Element };
  testID?: string;
};

export function useSessionRowMenus(props: SessionRowMenusInput) {
  const localContext = signal(false);
  const closingKey = signal<string | null>(null);
  const moveOpen = signal(false);
  const defaultExport = useSessionMarkdownExport();
  const exporter = () => props.sessionExport ?? defaultExport;
  let rename: { kind: MenuKind; id: string; title: string; rowKey: string } | null = null;
  let createdFolder = false;

  const openFor = (kind: MenuKind) => {
    const key = kind === "overflow" ? props.menuInstanceKey : props.contextMenuInstanceKey;
    return key === null ? localContext() : props.openSidebarMenuKey === key && closingKey() !== key;
  };

  const change = (kind: MenuKind, open: boolean) => {
    const key = kind === "overflow" ? props.menuInstanceKey : props.contextMenuInstanceKey;
    if (key === null) {
      localContext.set(open);
      return;
    }
    if (open) {
      if (kind === "overflow") localContext.set(false);
      closingKey.set(null);
      props.setOpenSidebarMenuKey(key);
    } else if (props.openSidebarMenuKey === key) {
      if (rename?.kind === kind) closingKey.set(key);
      else props.setOpenSidebarMenuKey(null);
    }
  };

  const handleMenuOpenChangeComplete = (open: boolean, kind: MenuKind) => {
    if (open) return;
    const pending = rename?.kind === kind ? rename : null;
    if (pending) {
      rename = null;
      props.setEditingId(pending.id);
      props.setEditingRowKey(pending.rowKey);
      props.setEditTitle(pending.title);
    }
    const key = kind === "overflow" ? props.menuInstanceKey : props.contextMenuInstanceKey;
    if (key === null || closingKey() !== key) return;
    closingKey.set(null);
    if (props.openSidebarMenuKey === key) props.setOpenSidebarMenuKey(null);
  };

  const restoreMenuFocus = () => {
    const restore = !createdFolder && rename === null && !props.editingId;
    createdFolder = false;
    return restore;
  };
  const isSessionMenuOpen = () => openFor("overflow") || openFor("context");
  const session = () => props.node.session;
  const archived = computed(() => props.archivedBucket && Boolean(session().time?.archived));
  const renderItems = (kind: MenuKind, slots: SessionMenuSlots) => () => {
    const worktree = () => props.node.worktree ?? snapshot(useSessionUIStore).getWorktreeMetadata(session().id) ?? null;
    const folder = () => props.hasFolderMutationAuthority ? {
      ownerKey: props.folderOwnerKey ?? null,
      projectId: props.sessionProjectId ?? null,
      createInline: props.isZoneRow ? undefined : (scope: string) => {
        const created = props.createFolderAndStartRename(scope);
        if (created) createdFolder = true;
        return created;
      },
    } : null;
    const work = () => props.canTrackWork ? { inWork: props.isInWork, toggle: props.toggleWork } : props.pinBlocksWork ? "blocked-by-pin" : null;
    return (
      <SessionActionsMenuItems
        {...props.menuSupport}
        testID={props.testID}
        session={session()}
        directory={props.sessionDirectory}
        open={isSessionMenuOpen()}
        slots={slots}
        archived={archived()}
        pinned={props.isPinnedSession}
        work={work()}
        projectId={props.projectId ?? null}
        currentWorktree={worktree()}
        descendants={props.descendants ?? collectNodeDescendantSessions(props.node)}
        startWorktreeLoad={props.startSessionWorktreeMenuLoad}
        isStreaming={props.isStreaming}
        folders={folder()}
        touch={props.mobileVariant}
        onRename={() => { rename = { kind, id: session().id, title: props.sessionTitle, rowKey: props.sessionRowKey }; }}
        onExport={() => exporter().requestExport(session(), props.sessionDirectory, props.node)}
        onMoveSession={() => moveOpen.set(true)}
        onArchive={() => props.handleDeleteSession(session(), { archivedBucket: props.archivedBucket })}
        onRestore={archived() ? () => props.handleRestoreSession(session()) : null}
        onDelete={() => props.handleDeleteSession(session(), { archivedBucket: props.archivedBucket, hardDelete: true })}
      />
    );
  };

  const dialogs = () => {
    const source = props.sessionDirectory;
    return (
      <>
        {moveOpen() && source ? <MoveSessionDialog testID={props.testID ? `${props.testID}-move` : undefined} open onOpenChange={moveOpen.set} sessionId={props.node.session.id} sourceDirectory={source} /> : null}
        {exporter().dialog}
      </>
    );
  };
  return {
    get isMenuOpen() { return openFor("overflow"); },
    get isContextMenuOpen() { return openFor("context"); },
    get isSessionMenuOpen() { return isSessionMenuOpen(); },
    handleMenuOpenChange: (open: boolean) => change("overflow", open),
    handleContextMenuOpenChange: (open: boolean) => change("context", open),
    handleMenuOpenChangeComplete,
    restoreMenuFocus,
    sessionMenuContent: renderItems("overflow", dropdownSessionMenuSlots),
    contextMenuContent: renderItems("context", contextSessionMenuSlots),
    dialogs,
  };
}
