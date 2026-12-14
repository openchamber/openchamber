import type {
  BulkDeleteSessionsConfirmState,
  DeleteFolderConfirmState,
  DeleteSessionConfirmState,
} from "./confirm-dialogs";

type Frame = {
  id: string;
  initiallyOpen?: boolean;
  showDeletionDialog?: boolean;
  keepOpenOnConfirm?: boolean;
  viewport?: { width: number; height: number };
  bottomSheet?: boolean;
  locale?: "ar";
  direction?: "rtl";
};

export type ConfirmDialogsState = Frame & (
  | { kind: "session"; request: NonNullable<DeleteSessionConfirmState> }
  | { kind: "bulk"; request: NonNullable<BulkDeleteSessionsConfirmState> }
  | { kind: "folder"; request: NonNullable<DeleteFolderConfirmState> }
);

const session = (archivedBucket: boolean, count: number, title = "Review notes"): NonNullable<DeleteSessionConfirmState> => ({
  session: {
    id: "session",
    projectID: "project",
    directory: "/work",
    title,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2, archived: archivedBucket ? 3 : undefined },
  },
  descendantIds: Array.from({ length: count }, (_, index) => `subtask-${index + 1}`),
  archivedBucket,
});

const bulk = (archivedBucket: boolean, sessionCount: number): NonNullable<BulkDeleteSessionsConfirmState> => ({
  sessionIds: Array.from({ length: sessionCount }, (_, index) => `session-${index + 1}`),
  sessionCount,
  archivedBucket,
});

const folder = (subFolderCount: number, sessionCount: number): NonNullable<DeleteFolderConfirmState> => ({
  scopeKey: "project",
  folderId: "drafts",
  folderName: "Drafts",
  subFolderCount,
  sessionCount,
});

const longTitle = "Review notes for the accessibility audit of the sidebar navigation and all project settings";

export const confirmDialogsStates: readonly ConfirmDialogsState[] = [
  { id: "confirm-dialogs", kind: "session", request: session(false, 0), keepOpenOnConfirm: true },
  { id: "confirm-dialogs-session-archive-one", kind: "session", request: session(false, 1), showDeletionDialog: false },
  { id: "confirm-dialogs-session-archive-many", kind: "session", request: session(false, 3) },
  { id: "confirm-dialogs-session-delete", kind: "session", request: session(true, 0, "") },
  { id: "confirm-dialogs-session-delete-one", kind: "session", request: session(true, 1) },
  { id: "confirm-dialogs-session-delete-many", kind: "session", request: session(true, 3) },
  { id: "confirm-dialogs-session-closed", kind: "session", request: session(false, 0), initiallyOpen: false },
  { id: "confirm-dialogs-bulk-archive-one", kind: "bulk", request: bulk(false, 1) },
  { id: "confirm-dialogs-bulk-archive-many", kind: "bulk", request: bulk(false, 3), showDeletionDialog: false },
  { id: "confirm-dialogs-bulk-delete-one", kind: "bulk", request: bulk(true, 1) },
  { id: "confirm-dialogs-bulk-delete-many", kind: "bulk", request: bulk(true, 3) },
  { id: "confirm-dialogs-bulk-zero", kind: "bulk", request: bulk(false, 0) },
  { id: "confirm-dialogs-bulk-closed", kind: "bulk", request: bulk(true, 3), initiallyOpen: false },
  { id: "confirm-dialogs-folder-empty", kind: "folder", request: folder(0, 0) },
  { id: "confirm-dialogs-folder-sessions", kind: "folder", request: folder(0, 3) },
  { id: "confirm-dialogs-folder-one-subfolder", kind: "folder", request: folder(1, 0) },
  { id: "confirm-dialogs-folder-many-subfolders", kind: "folder", request: folder(3, 2) },
  { id: "confirm-dialogs-folder-closed", kind: "folder", request: folder(0, 0), initiallyOpen: false },
  { id: "confirm-dialogs-narrow", kind: "session", request: session(true, 3, longTitle), viewport: { width: 390, height: 640 } },
  { id: "confirm-dialogs-sheet", kind: "session", request: session(false, 1), viewport: { width: 390, height: 640 }, bottomSheet: true },
  { id: "confirm-dialogs-rtl", kind: "session", request: session(false, 3, longTitle), locale: "ar", direction: "rtl" },
];

export const confirmDialogsOpenerKey = "sessions.sidebar.dialogs.deleteSession.titleAction";
