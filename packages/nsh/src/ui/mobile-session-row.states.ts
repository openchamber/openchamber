import type { Metadata, Session } from "@/lib/opencode/model";
import type { GuestActionEntry } from "@/lib/guests/actions";
import type { RowGuestMark } from "@/lib/guests/marks";
import type { MobileSessionRowProps } from "./mobile-session-row";

type State = {
  id: string;
  mode?: "detailed" | "timeline";
  width?: number;
  direction?: "rtl";
  title?: string;
  expanded?: boolean;
  request?: "permission" | "form" | "both" | "reconnected" | "visible-child" | "visible-review" | "hidden-and-visible";
  place?: "machine" | "space";
  namedMachine?: boolean;
  branch?: string;
  lead?: boolean;
  goal?: boolean;
  refs?: boolean;
  guest?: boolean;
  active?: "parent" | "child";
  repeat?: boolean;
  activity?: "running" | "failed" | "unread" | "marked-unread" | "generating";
  gone?: boolean;
  pinned?: boolean;
  pinnedZone?: boolean;
  work?: "track" | "open" | "suggested";
  operator?: boolean;
  archived?: boolean;
  swipe?: "revealed" | "armed" | "renaming";
};

export const mobileSessionRowStates: readonly State[] = [
  { id: "plain" },
  { id: "untitled", title: "  " },
  { id: "collapsed", expanded: false },
  { id: "expanded", expanded: true },
  { id: "hidden-permission", request: "permission" },
  { id: "reconnected", request: "reconnected" },
  { id: "visible-child", request: "visible-child", expanded: true },
  { id: "visible-review", request: "visible-review", expanded: true },
  { id: "hidden-and-visible", request: "hidden-and-visible", expanded: true },
  { id: "waiting-page", mode: "detailed", request: "form" },
  { id: "both-requests", request: "both" },
  { id: "current", active: "parent" },
  { id: "current-hidden-child", active: "child" },
  { id: "repeat", repeat: true, active: "parent" },
  { id: "lead", lead: true },
  { id: "lead-detailed", mode: "detailed", lead: true },
  { id: "detailed-chevron-only", mode: "detailed", expanded: false },
  { id: "guest-mark", mode: "detailed", guest: true },
  { id: "guest-second-line", mode: "detailed", guest: true, branch: "main" },
  { id: "guest-compact", guest: true },
  { id: "named-machine", place: "machine", namedMachine: true, expanded: false },
  { id: "unnamed-machine", place: "machine" },
  { id: "machine-project", mode: "timeline", place: "machine", namedMachine: true, expanded: false },
  { id: "non-lead-project", mode: "timeline", branch: "feature/login" },
  { id: "space-branch", mode: "detailed", place: "space", branch: "feature/native-shell" },
  { id: "branch", mode: "detailed", branch: "main" },
  { id: "goal", mode: "detailed", goal: true },
  { id: "reference", refs: true },
  { id: "narrow-rtl", mode: "detailed", width: 204, direction: "rtl", title: "إصلاح تسجيل الدخول وإعادة التحقق من إعدادات الجلسة", branch: "feature/login", refs: true },
  { id: "running", activity: "running" },
  { id: "failed", activity: "failed" },
  { id: "generating", activity: "generating" },
  { id: "unread", activity: "unread" },
  { id: "marked-unread", activity: "marked-unread" },
  { id: "waiting-over-running", request: "permission", activity: "running" },
  { id: "folder-gone", gone: true },
  { id: "archived-folder-gone", gone: true, archived: true },
  { id: "pinned-blocks-work", pinned: true, work: "track" },
  { id: "pinned-zone", pinned: true, pinnedZone: true },
  { id: "done-suggested", work: "suggested" },
  { id: "operator-child", operator: true },
  { id: "revealed", swipe: "revealed", work: "open" },
  { id: "renaming", swipe: "renaming", request: "permission" },
  { id: "renaming-detailed", mode: "detailed", swipe: "renaming", request: "form" },
];

const rowsPerColumn = Math.ceil(mobileSessionRowStates.length / 3);
export const mobileSessionRowColumns = [0, 1, 2].map((index) => (
  mobileSessionRowStates.slice(index * rowsPerColumn, (index + 1) * rowsPerColumn)
));

export const mobileSessionRowFixtureProjects = [
  { id: "fixture-project", path: "/project", icon: "code" as const },
  { id: "other-project", path: "/other" },
];

const action = { id: "capture", where: "session", mode: "background", label: "Capture session" } satisfies GuestActionEntry["action"];

export const mobileSessionRowFixtureGuest: GuestActionEntry["guest"] = {
  id: "fixture-review",
  name: "Review status",
  icon: "check",
  backgroundEntry: "background.js",
  actions: [action],
  marks: true,
  capabilities: { requested: ["marks"], granted: ["marks"] },
  folders: ["/project/guest-mark", "/project/guest-second-line", "/project/guest-compact"],
};

export const mobileSessionRowFixtureAction: GuestActionEntry = {
  guest: mobileSessionRowFixtureGuest,
  icon: "check",
  action,
};

export const mobileSessionRowFixtureMark: RowGuestMark = {
  guestId: mobileSessionRowFixtureGuest.id,
  guestName: mobileSessionRowFixtureGuest.name,
  icon: "check",
  tone: "success",
  order: 0,
  text: "Reviewed",
  panel: false,
  url: null,
};

export function mobileSessionRowFixtureModel(state: State): MobileSessionRowProps["row"] {
  const directory = state.place === "machine" ? `/nodes/f0f00f5875a1/srv/${state.id}` : `/project/${state.id}`;
  const openchamber: Metadata = {};
  if (state.lead) openchamber.lead = { at: 1 };
  if (state.goal) openchamber.goal = { id: "goal", objective: "Fix login", status: "active" };
  if (state.refs) {
    openchamber.linked_issues = [7, 8].map((number) => ({
      id: `change-${number}`,
      kind: "external",
      thread: "change",
      identifier: `CR-${number}`,
      title: "Change",
      url: `https://example.test/change/${number}`,
      linkedAt: 1,
    }));
  }
  if (state.activity === "marked-unread") openchamber.markedUnread = { at: 1 };
  if (state.activity === "unread") openchamber.turn = { endedAt: 20, durationMs: 12000 };
  if (state.operator) {
    openchamber.kind = "operator-child";
    openchamber.parentID = "operator";
  }
  if (state.work && state.work !== "track") {
    const work: Metadata = { state: "open", openedAt: 1 };
    if (state.work === "suggested") work.suggestDoneAt = 1;
    openchamber.work = work;
  }
  const session: Session = {
    id: state.active === "parent" ? "fixture-current" : `${state.id}-parent`,
    directory,
    projectID: "fixture-project",
    title: state.title ?? "Fix login",
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
    metadata: { openchamber },
  };
  if (state.archived) session.time.archived = 2;
  if (state.activity === "unread") session.time.idle = 20;
  if (state.activity === "failed") session.outcome = "failed";
  const child = { ...session, id: state.active === "child" ? "fixture-current" : `${state.id}-child`, parentID: session.id, metadata: {} };
  const review = { ...session, id: `${state.id}-review`, metadata: { openchamber: { kind: "review", originalSessionID: session.id } } };

  return {
    kind: "session",
    key: state.swipe === "renaming" ? "fixture-rename" : `${state.pinnedZone ? "activity:pinned:" : ""}${state.id}`,
    estimateSize: 36,
    node: {
      session,
      worktree: null,
      children: [
        { session: child, worktree: null, children: [] },
        { session: review, worktree: null, children: [] },
      ],
    },
    depth: 0,
    ownsWork: Boolean(state.work),
    projectId: state.mode === "timeline" ? "fixture-project" : null,
    ownerProjectId: null,
    groupDirectory: directory,
    ownerKey: null,
    selectionScopeKey: null,
    archived: state.archived ?? false,
    renderContext: state.mode === "timeline" ? "timeline-mixed" : "project",
    secondaryMeta: state.place || state.branch ? {
      place: state.place,
      branchLabel: state.branch,
      projectLabel: "Fixture",
      machineName: state.namedMachine ? "Studio" : null,
    } : null,
    detailed: state.mode === "detailed",
    expanded: state.expanded,
    repeat: state.repeat,
  };
}
