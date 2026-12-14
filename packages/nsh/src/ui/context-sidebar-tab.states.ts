export type ContextSidebarTabState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  sessionId: string | null;
};

export const CONTEXT_SIDEBAR_TAB_STATE_PARAM = "state";

export const contextSidebarTabStates: readonly ContextSidebarTabState[] = [
  { id: "context-sidebar-tab-session", width: 480, height: 760, direction: "ltr", sessionId: "ses_context" },
  { id: "context-sidebar-tab-empty", width: 480, height: 400, direction: "ltr", sessionId: null },
  { id: "context-sidebar-tab-rtl", width: 480, height: 760, direction: "rtl", sessionId: "ses_context" },
];
