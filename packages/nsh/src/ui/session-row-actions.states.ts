import type { resolveSessionRowActionLayout } from "@/components/session/sidebar/sessions/sessionRowLayout";
import type { Session } from "@/lib/opencode/model";

type Layout = ReturnType<typeof resolveSessionRowActionLayout>;

export type SessionRowActionsInput = {
  alwaysShowActions: boolean;
  archivedBucket: boolean;
  isTimelineRow: boolean;
  isOneLineTimelineRow: boolean;
  isSessionMenuOpen: boolean;
  isInWork: boolean;
  isCurrentSession: boolean;
};

export type SessionRowActionsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  input: SessionRowActionsInput;
  layout: Layout;
};

export const sessionRowActionsSession: Session = {
  id: "ses_row",
  projectID: "project",
  directory: "/work/openchamber",
  title: "Fix the sidebar scroll jump",
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
};

const REVEAL = "group-hover:opacity-100 group-hover:pointer-events-auto group-has-[:focus-visible]:opacity-100 group-has-[:focus-visible]:pointer-events-auto";

const layout = (overrides: Partial<Layout>): Layout => ({
  revealOnHoverClass: REVEAL,
  showOpenInEditorAction: false,
  showQuickArchiveAction: true,
  showWorkAction: true,
  vscodeAlwaysActionPaddingClass: undefined,
  alwaysActionPaddingClass: "pe-13",
  actionsReserveClass: undefined,
  actionsInsetClass: "inset-e-1",
  endBadgeActionsRoomClass: undefined,
  actionsMaskClass: undefined,
  coveredMetaFadeClass: "",
  actionButtonSizeClass: "h-4 w-4",
  actionIconSizeClass: "h-2.5 w-2.5",
  checkIconSizeClass: "h-3 w-3",
  ...overrides,
});

const base: SessionRowActionsInput = {
  alwaysShowActions: false,
  archivedBucket: false,
  isTimelineRow: false,
  isOneLineTimelineRow: false,
  isSessionMenuOpen: false,
  isInWork: false,
  isCurrentSession: false,
};

export const sessionRowActionsStates: readonly SessionRowActionsState[] = [
  { id: "session-row-actions-hover", width: 280, direction: "ltr", input: base, layout: layout({}) },
  {
    id: "session-row-actions-always", width: 280, direction: "ltr",
    input: { ...base, alwaysShowActions: true, isCurrentSession: true },
    layout: layout({ showWorkAction: false, actionButtonSizeClass: "h-6 w-6", actionIconSizeClass: "h-3.5 w-3.5", checkIconSizeClass: "h-4 w-4" }),
  },
  {
    id: "session-row-actions-in-work-open", width: 280, direction: "ltr",
    input: { ...base, archivedBucket: true, isInWork: true, isSessionMenuOpen: true },
    layout: layout({ showQuickArchiveAction: false, alwaysActionPaddingClass: "pe-7" }),
  },
  {
    id: "session-row-actions-timeline", width: 280, direction: "ltr",
    input: { ...base, isTimelineRow: true, alwaysShowActions: true },
    layout: layout({ showWorkAction: false, actionButtonSizeClass: "h-6 w-6", actionIconSizeClass: "h-3.5 w-3.5", checkIconSizeClass: "h-4 w-4" }),
  },
  {
    id: "session-row-actions-rtl", width: 280, direction: "rtl",
    input: { ...base, alwaysShowActions: true },
    layout: layout({ showWorkAction: false, actionButtonSizeClass: "h-6 w-6", actionIconSizeClass: "h-3.5 w-3.5", checkIconSizeClass: "h-4 w-4" }),
  },
];
