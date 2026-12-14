import { collectNestedWorkInWork, type resolveSessionMenuPlacement } from "@/components/session/sidebar/sessions/sessionMenuPlacement";
import { toggleSessionWork } from "@/components/session/sidebar/sessions/sessionWorkToggle";
import { useSessionWorktreeMenuLoader } from "@/components/session/sidebar/sessionWorktreeMenuLoader";
import { isChatDirectoryPath } from "@/lib/chatDirectories";
import type { Session } from "@/lib/opencode/model";
import { normalizePath } from "@/lib/pathNormalization";
import { isSessionPinnedInMetadata } from "@/lib/sessionPins";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useUIStore } from "@/stores/useUIStore";
import { isRestorableOnItsOwn } from "@/sync/session-restore-rule";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { translateUi } from "../lib/i18n/ui-translate";
import { select, snapshot } from "../state/bind";
import { SessionActionsMenuItems } from "./session-actions-menu-items";
import type { SessionActionsMenuItemsProps } from "./session-actions-menu-items";
import type { SessionMenuSlots } from "./session-menu-slots";
import { toast } from "./toast";

export type HeaderSessionActionsMenuItemsProps = {
  sessionId: string;
  listedSession?: Session;
  open: boolean;
  slots: SessionMenuSlots;
  onRename: () => void;
  onExport: (session: Session, directory: string | null) => void;
  onMoveSession: (sessionId: string, directory: string) => void;
  onArchive: () => void;
  onDelete: () => void;
  placement?: ReturnType<typeof resolveSessionMenuPlacement>;
  placementOf?: (session: Session) => ReturnType<typeof resolveSessionMenuPlacement>;
  pinned?: boolean;
  pinnedInWork?: boolean;
  isChatDirectory?: boolean;
  workSessionsInWork?: Session[];
  onToggleWork?: (id: string, directory: string | null, nestedInWork: Session[]) => void;
  menuSupport?: Partial<Pick<SessionActionsMenuItemsProps, "shortcuts" | "canMoveToMachine" | "machineMove" | "worktreeMenu" | "folderMenu" | "openSessionInSidePanel" | "openMiniChatWindow" | "aiRenameAction">>;
  testID?: string;
};

export function HeaderSessionActionsMenuItems(props: HeaderSessionActionsMenuItemsProps) {
  const session = select(useGlobalSessionsStore, (state) => state.entityById.get(props.sessionId));
  const restorable = select(useGlobalSessionsStore, (state) => {
    const current = state.entityById.get(props.sessionId) ?? props.listedSession;
    return Boolean(current && isRestorableOnItsOwn(current, state.entityById));
  });
  const activeSessions = select(useGlobalSessionsStore, (state) => state.activeSessions);
  const sessionWorkEnabled = select(useUIStore, (state) => state.sessionWorkEnabled);
  const storedPinnedInWork = select(useSessionDisplayStore, (state) => state.pinnedInWork);
  const currentWorktree = select(useSessionUIStore, (state) => state.getWorktreeMetadata(props.sessionId));
  const startWorktreeLoad = select(useSessionWorktreeMenuLoader, (state) => state.load);
  const restore = async (id: string) => {
    const success = await snapshot(useSessionUIStore).unarchiveSession(id);
    if (success) toast.success(t("sessions.sidebar.session.restore.success"));
    else toast.error(t("sessions.sidebar.session.restore.error"));
  };
  const toggleWork = (id: string, directory: string | null, nestedInWork: Session[]) => {
    if (props.onToggleWork) props.onToggleWork(id, directory, nestedInWork);
    else void toggleSessionWork(id, directory, nestedInWork, translateUi);
  };

  return () => {
    const current = session() ?? props.listedSession;
    if (!current) return null;
    const placement = props.placement ?? props.placementOf?.(current) ?? null;
    const archived = Boolean(current.time?.archived);
    const directory = normalizePath(current.directory ?? null);
    const pinned = props.pinned ?? isSessionPinnedInMetadata(current);
    const isChatDirectory = props.isChatDirectory ?? isChatDirectoryPath(current.directory);
    const ownsWork = placement !== null && sessionWorkEnabled() && placement.ownsWork && !archived && !current.parentID && !isChatDirectory;
    const pinnedOutOfWork = ownsWork && pinned && !(props.pinnedInWork ?? storedPinnedInWork());
    const workSessions = props.workSessionsInWork ?? (ownsWork && !pinnedOutOfWork ? collectNestedWorkInWork(current, activeSessions()) : []);
    const work = pinnedOutOfWork ? "blocked-by-pin" : ownsWork ? {
      inWork: workSessions.length > 0,
      toggle: () => toggleWork(current.id, directory, workSessions),
    } : null;
    return (
      <SessionActionsMenuItems
        {...props.menuSupport}
        testID={props.testID}
        session={current}
        directory={directory}
        open={props.open}
        slots={props.slots}
        archived={archived}
        pinned={pinned}
        work={work}
        projectId={placement?.projectId ?? null}
        currentWorktree={currentWorktree() ?? null}
        descendants={[]}
        startWorktreeLoad={startWorktreeLoad()}
        folders={placement?.folderOwnerKey ? { ownerKey: placement.folderOwnerKey, projectId: placement.projectId } : null}
        onRename={props.onRename}
        onExport={() => props.onExport(current, directory)}
        onMoveSession={() => { if (directory) props.onMoveSession(current.id, directory); }}
        onArchive={props.onArchive}
        onRestore={archived && restorable() ? () => { void restore(current.id); } : null}
        onDelete={props.onDelete}
      />
    );
  };
}
