import type { Session } from "@/lib/opencode/model";

export type SessionActionsMenuItemsState = {
  id: string;
  direction: "ltr" | "rtl";
  session: Session;
  archived: boolean;
  pinned: boolean;
  work: "track" | "done" | "blocked-by-pin" | null;
};

export const SESSION_ACTIONS_DIRECTORY = "/workspace/openchamber";
export const SESSION_ACTIONS_FRAME = { width: 640, height: 720 };
export const SESSION_ACTIONS_STATE_PARAM = "state";

type SessionMetadata = NonNullable<Session["metadata"]>;

const session = (id: string, title: string, options: { parentID?: string; metadata?: SessionMetadata } = {}): Session => {
  const value: Session = {
    id,
    projectID: "project",
    directory: SESSION_ACTIONS_DIRECTORY,
    title,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  };
  if (options.parentID) value.parentID = options.parentID;
  if (options.metadata) value.metadata = options.metadata;
  return value;
};

const BASE: SessionActionsMenuItemsState = {
  id: "session-actions-menu-items-base",
  direction: "ltr",
  session: session("ses_menu_base", "Fix the reconnect loop"),
  archived: false,
  pinned: false,
  work: "track",
};

export const sessionActionsMenuItemsStates: readonly SessionActionsMenuItemsState[] = [
  BASE,
  { ...BASE, id: "session-actions-menu-items-in-work", work: "done", pinned: true },
  { ...BASE, id: "session-actions-menu-items-blocked-by-pin", work: "blocked-by-pin" },
  { ...BASE, id: "session-actions-menu-items-archived", archived: true, work: null },
  { ...BASE, id: "session-actions-menu-items-subtask", session: session("ses_menu_child", "Explore the sync layer", { parentID: "ses_menu_base" }), work: null },
  { ...BASE, id: "session-actions-menu-items-lead", session: session("ses_menu_lead", "Lead the release", { metadata: { openchamber: { lead: { at: 1 } } } }) },
  { ...BASE, id: "session-actions-menu-items-operator-child", session: session("ses_menu_operator", "Run the migration", { metadata: { openchamber: { kind: "operator-child", parentID: "ses_menu_base" } } }) },
  { ...BASE, id: "session-actions-menu-items-untitled", session: session("ses_menu_untitled", "") },
  { ...BASE, id: "session-actions-menu-items-rtl", direction: "rtl", session: session("ses_menu_rtl", "إصلاح حلقة إعادة الاتصال") },
];

export const sessionActionsMenuItemsState = (id: string | null | undefined): SessionActionsMenuItemsState =>
  sessionActionsMenuItemsStates.find((entry) => entry.id === id) ?? BASE;
