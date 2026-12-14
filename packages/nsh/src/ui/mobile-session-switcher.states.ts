import type { SwitcherItem } from "@/components/session/sidebar/shell/useSwitcherItems";
import type { Session } from "@/lib/opencode/model";

const session = (id: string, title: string, updated: number, extra: Partial<Session> = {}): Session => ({
  id,
  title,
  directory: "/work/app",
  projectID: "project",
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: updated, updated },
  ...extra,
});

export const switcherSessions: Session[] = [
  session("ses_1", "Fix the sidebar sync", 3, { metadata: { openchamber: { markedUnread: { at: 3 } } } }),
  session("ses_2", "Перенести композер на нативну оболонку й перевірити кожен стан", 2, {
    time: { created: 2, updated: 2, idle: 2, viewed: 1 },
  }),
  session("ses_3", "", 1),
];

export const SWITCHER_RUNNING_SESSION = "ses_3";

export const SWITCHER_TABLET_ANCHOR_LEFT = 8;

export type SwitcherVariant = "" | "empty" | "running" | "tablet";

export const switcherVariantOf = (value: string | null | undefined): SwitcherVariant =>
  value === "empty" || value === "running" || value === "tablet" ? value : "";

const SWITCHER_MARKED_UNREAD: ReadonlySet<string> = new Set(["ses_1"]);

const markedUnread = (entry: Session) => SWITCHER_MARKED_UNREAD.has(entry.id) && entry.metadata !== undefined;

export const switcherUnread = (entry: Session) => {
  const { idle, viewed } = entry.time;
  return !entry.parentID && entry.time.archived === undefined
    && ((idle !== undefined && (viewed === undefined || viewed < idle)) || markedUnread(entry));
};

export const switcherMarkedUnread = (entry: Session) => !entry.parentID && entry.time.archived === undefined && markedUnread(entry);

export const switcherProject = { id: "project-app", path: "/work/app", label: "OpenChamber" };

export const switcherItems: SwitcherItem[] = switcherSessions.map((entry) => ({
  node: { session: entry, children: [], worktree: null },
  projectId: switcherProject.id,
  groupDirectory: "/work/app",
  secondaryMeta: { projectLabel: switcherProject.label, branchLabel: null },
}));

export const SWITCHER_ID = "switcher";
