import type { Session } from "@/lib/opencode/model";

export type SessionTabsStripState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  suppressActiveTabControls: boolean;
};

const DIRECTORY = "/workspace/openchamber";
const TOKENS = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };

const session = (id: string, title: string, extra: Partial<Session> = {}): Session => ({
  id,
  projectID: "proj_openchamber",
  directory: DIRECTORY,
  title,
  cost: 0,
  tokens: TOKENS,
  time: { created: 1_700_000_000_000, updated: 1_700_000_000_000 },
  ...extra,
});

export const SESSION_TABS_ACTIVE_ID = "ses_active";
export const SESSION_TABS_UNREAD_ID = "ses_unread";
export const SESSION_TABS_RUNNING_ID = "ses_running";
export const SESSION_TABS_PENDING_ID = "ses_pending";
export const SESSION_TABS_FAILED_ID = "ses_failed";
export const SESSION_TABS_PREVIEW_ID = "ses_preview";
export const SESSION_TABS_QUESTION_ID = "ses_question";
export const SESSION_TABS_RENAMING_ID = "ses_renaming";

export const SESSION_TABS_MARKED_UNREAD_IDS: readonly string[] = [SESSION_TABS_ACTIVE_ID];

export const SESSION_TABS_ACTIVE_TITLE = "Refactor the session tabs strip so long titles fade out";

export const sessionTabsSessions: Session[] = [
  session(SESSION_TABS_ACTIVE_ID, SESSION_TABS_ACTIVE_TITLE, { metadata: { openchamber: { markedUnread: { at: 1_700_000_000_300 } } } }),
  session(SESSION_TABS_UNREAD_ID, "Investigate the flaky reconnect", {
    time: { created: 1_700_000_000_000, updated: 1_700_000_000_200, idle: 1_700_000_000_200, viewed: 1_700_000_000_100 },
  }),
  session(SESSION_TABS_RUNNING_ID, "Ship the release notes", { metadata: { openchamber: { lead: { at: 1_700_000_000_000 } } } }),
  session(SESSION_TABS_PENDING_ID, "בדיקת הרשאות לפני מחיקת קבצים"),
  session(SESSION_TABS_FAILED_ID, "Nightly import", { outcome: "failed" }),
  session(SESSION_TABS_QUESTION_ID, "Answer the setup questions"),
  session(SESSION_TABS_RENAMING_ID, "New session"),
  session(SESSION_TABS_PREVIEW_ID, ""),
];

export const sessionTabsTabIds = sessionTabsSessions.map((entry) => entry.id);

export const SESSION_TABS_DIRECTORY = DIRECTORY;

export const sessionTabsStripStates: readonly SessionTabsStripState[] = [
  { id: "session-tabs-strip-base", width: 1500, direction: "ltr", suppressActiveTabControls: false },
  { id: "session-tabs-strip-suppressed", width: 1500, direction: "ltr", suppressActiveTabControls: true },
  { id: "session-tabs-strip-narrow", width: 420, direction: "ltr", suppressActiveTabControls: false },
  { id: "session-tabs-strip-rtl", width: 1500, direction: "rtl", suppressActiveTabControls: false },
];
