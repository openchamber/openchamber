export const SESSION_BULK_SELECTION = ["ses_a", "ses_b"] as const;

export type SessionBulkActionsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
};

export const sessionBulkActionsStates: readonly SessionBulkActionsState[] = [
  { id: "session-bulk-actions-base", width: 300, direction: "ltr" },
  { id: "session-bulk-actions-narrow", width: 200, direction: "ltr" },
  { id: "session-bulk-actions-rtl", width: 300, direction: "rtl" },
];
