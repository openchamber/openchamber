import type { Session } from "@/lib/opencode/model";
import type { SessionSwitcherStatus } from "./session-switcher-dropdown";

type State = {
  id: string;
  variant?: "default" | "compact";
  align?: "start" | "center" | "end";
  locale?: "ar";
  width?: number;
  open?: boolean;
  disabled?: boolean;
  empty?: boolean;
  scoped?: boolean;
  recentOnly?: boolean;
  current?: string;
  draft?: boolean;
  statuses?: boolean;
  marked?: boolean;
  limit?: boolean;
  undated?: boolean;
  projectless?: boolean;
};

export const SWITCHER_FRAME = { width: 720, height: 560 };
export const SWITCHER_CHATS_ROOT = "/work/app/chats";
export const SWITCHER_PROJECTS = [
  { id: "app", path: "/work/app", label: "  Atlas  " },
  { id: "other", path: "/work/other", label: "Other project" },
];
export const SWITCHER_BRANCHES = [[SWITCHER_PROJECTS[0].path, " feature/switcher "], [SWITCHER_PROJECTS[1].path, "HEAD"]] as const;
export const LONG_TITLE = "Release notes for the next version of the app, including the new sidebar, the command palette, and every translation update";

export type SwitcherRecord = {
  id: string;
  title: string;
  hours: number;
  parentID?: string;
  directory?: string;
  status?: SessionSwitcherStatus;
  archived?: boolean;
};

const records: readonly SwitcherRecord[] = [
  { id: "ses_parent", title: "  Sidebar badge rework  ", hours: 2 },
  { id: "ses_child", title: "Explore archived counts", hours: 3, parentID: "ses_parent" },
  { id: "ses_leaf", title: "Confirm counts", hours: 4, parentID: "ses_child" },
  { id: "ses_other", title: LONG_TITLE, hours: 5, directory: SWITCHER_PROJECTS[1].path },
];
const statusRecords: readonly SwitcherRecord[] = [
  { id: "ses_running", title: "Live turn", hours: 1, status: { activity: "running", unread: true } },
  { id: "ses_workflow", title: "Workflow turn", hours: 2, status: { activity: "workflow" } },
  { id: "ses_subagent", title: "Delegated turn", hours: 3, status: { activity: "subagent" } },
  { id: "ses_worker", title: "Worker turn", hours: 4, parentID: "ses_subagent", status: { activity: "running" } },
  { id: "ses_shell", title: "Command turn", hours: 5, status: { activity: "shell" } },
  { id: "ses_image", title: "Image turn", hours: 6, status: { activity: "image" } },
  { id: "ses_pull", title: "Review turn", hours: 7, status: { activity: "pullRequest" } },
  { id: "ses_extension", title: "Extension turn", hours: 8, status: { activity: "extensionWait" } },
  { id: "ses_unread", title: " ", hours: 9, status: { unread: true } },
];

export function switcherRecords(state: State): readonly SwitcherRecord[] {
  if (state.empty) return [];
  if (state.undated) return [{ id: "ses_undated", title: "Imported conversation", hours: 0 }];
  if (state.projectless) return [
    { id: "ses_chat", title: "Managed conversation", hours: 1, directory: `${SWITCHER_CHATS_ROOT}/conversation` },
    records[0],
  ];
  if (state.limit) return [
    ...Array.from({ length: 10 }, (_, i) => ({ id: `ses_recent_${i}`, title: `Recent conversation ${i + 1}`, hours: i + 1 })),
    ...records.slice(0, 3).map((record) => ({ ...record, hours: record.hours + 10 })),
    { id: "ses_archived", title: "Archived conversation", hours: 1, archived: true },
  ];
  if (state.statuses) return statusRecords;
  return records.map((record) => {
    if (record.id !== "ses_other" || !state.current) return record;
    return { ...record, status: { unread: true, markedUnread: state.marked } };
  });
}

export function switcherSession(record: SwitcherRecord, now: number): Session {
  const at = record.hours ? now - record.hours * 3_600_000 - 60_000 : 0;
  const session: Session = {
    id: record.id,
    projectID: "opencode",
    directory: record.directory ?? SWITCHER_PROJECTS[0].path,
    title: record.title,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: at, updated: at },
  };
  if (record.parentID) session.parentID = record.parentID;
  if (record.status?.markedUnread) session.metadata = { openchamber: { markedUnread: { at } } };
  if (record.status?.unread) session.time.idle = at;
  if (record.archived) session.time.archived = now;
  return session;
}

export const switcherStates: readonly State[] = [
  { id: "switcher-default" },
  { id: "switcher-closed", open: false },
  { id: "switcher-disabled", open: false, disabled: true },
  { id: "switcher-compact", variant: "compact", align: "center", recentOnly: true },
  { id: "switcher-empty", empty: true },
  { id: "switcher-undated", undated: true },
  { id: "switcher-scoped", scoped: true },
  { id: "switcher-projectless", projectless: true },
  { id: "switcher-active", current: "ses_other" },
  { id: "switcher-marked", current: "ses_other", marked: true },
  { id: "switcher-descendant", current: "ses_leaf" },
  { id: "switcher-missing", current: "ses_missing" },
  { id: "switcher-limit", current: "ses_leaf", limit: true },
  { id: "switcher-draft", current: "ses_leaf", draft: true },
  { id: "switcher-activity", statuses: true },
  { id: "switcher-narrow", width: 300 },
  { id: "switcher-rtl", locale: "ar", align: "end" },
];

export const switcherStateOf = (id: string | null | undefined): State => (
  switcherStates.find((state) => state.id === id) ?? switcherStates[0]
);
