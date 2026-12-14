import { t } from "../../../lib/i18n";

// packages/ui's lib/worktrees/sessionWorktreeMove moves a session tree through
// sync/session-actions, which relocates the session's messages, statuses and
// requests between the JavaScript per-directory stores, and it holds the
// worktree's sessions through sync/session-children-window. Both are the
// per-event sync layer NSH runs in Rust (shared-modules.json "hot"), and
// openchamber-native has no session move: its lists do not follow a session
// to another directory. Until it does, moving to a worktree stays off and says
// why; nothing is ever pending.

export const sessionTreeMoveUnavailableReason = (): string => t("sessions.sidebar.session.moveToWorktree.unavailableNative");

export const useIsSessionWorktreeMovePending = (_sessionId: string): boolean => false;
