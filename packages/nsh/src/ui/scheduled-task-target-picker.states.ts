import type { Session } from "@/lib/opencode/model";

export type ScheduledTaskTargetFixtureSession = { id: string; title: string; parentID?: string };

export type ScheduledTaskTargetPickerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  value: string;
  sessions: readonly ScheduledTaskTargetFixtureSession[];
  eligibleIds?: readonly string[];
  pinnedId?: string;
  rankedId?: string;
  load: "loading" | "error" | "ready";
  isMobile: boolean;
};

const roots: readonly ScheduledTaskTargetFixtureSession[] = [
  { id: "ses_a", title: "Nightly dependency check" },
  { id: "ses_b", title: "Weekly release notes" },
  { id: "ses_c", title: "Triage new issues" },
];

const withSubagent: readonly ScheduledTaskTargetFixtureSession[] = [
  ...roots,
  { id: "ses_d", title: "Fix lint findings", parentID: "ses_a" },
];
const orphan = { id: "ses_orphan", title: "Check retry logic", parentID: "ses_missing" };
const ordered = [
  { id: "ses_order_a", title: "Previous session" },
  { id: "ses_order_b", title: "Active session" },
  { id: "ses_order_c", title: "Pinned session" },
];

const longTitle = "Щотижнева перевірка залежностей, звіт про зламані збірки та нагадування команді про відкриті запити";
const rtlTitle = "ملاحظات الإصدار الأسبوعية";

export const scheduledTaskTargetPickerStates: readonly ScheduledTaskTargetPickerState[] = [
  { id: "target-empty", width: 320, direction: "ltr", value: "", sessions: roots, load: "ready", isMobile: false },
  { id: "target-selected", width: 320, direction: "ltr", value: "ses_b", sessions: roots, load: "ready", isMobile: false },
  { id: "target-unknown", width: 320, direction: "ltr", value: "ses_gone", sessions: roots, load: "ready", isMobile: false },
  { id: "target-untitled", width: 320, direction: "ltr", value: "ses_blank", sessions: [{ id: "ses_blank", title: "  " }], load: "ready", isMobile: false },
  { id: "target-loading", width: 320, direction: "ltr", value: "", sessions: withSubagent, load: "loading", isMobile: false },
  { id: "target-error", width: 320, direction: "ltr", value: "", sessions: withSubagent, load: "error", isMobile: false },
  { id: "target-none", width: 320, direction: "ltr", value: "", sessions: [], load: "ready", isMobile: false },
  { id: "target-more", width: 320, direction: "ltr", value: "", sessions: withSubagent, load: "ready", isMobile: false },
  { id: "target-orphan", width: 320, direction: "ltr", value: "", sessions: [orphan], load: "ready", isMobile: false },
  { id: "target-ordered", width: 320, direction: "ltr", value: "", sessions: ordered, pinnedId: "ses_order_c", rankedId: "ses_order_b", load: "ready", isMobile: false },
  { id: "target-long", width: 240, direction: "ltr", value: "ses_long", sessions: [...roots, { id: "ses_long", title: longTitle }], load: "ready", isMobile: false },
  { id: "target-rtl", width: 320, direction: "rtl", value: "ses_rtl", sessions: [...roots, { id: "ses_rtl", title: rtlTitle }], load: "ready", isMobile: false },
  { id: "target-mobile", width: 320, direction: "ltr", value: "", sessions: withSubagent, load: "ready", isMobile: true },
  { id: "target-mobile-selected", width: 320, direction: "ltr", value: "ses_d", sessions: withSubagent, eligibleIds: ["ses_a", "ses_b", "ses_c"], load: "ready", isMobile: true },
  { id: "target-mobile-loading", width: 320, direction: "ltr", value: "", sessions: roots, load: "loading", isMobile: true },
  { id: "target-mobile-error", width: 320, direction: "ltr", value: "", sessions: roots, load: "error", isMobile: true },
  { id: "target-mobile-none", width: 320, direction: "ltr", value: "", sessions: [], load: "ready", isMobile: true },
];

export const scheduledTaskTargetEligible = (state: ScheduledTaskTargetPickerState, known: readonly Session[]) =>
  state.eligibleIds ? known.filter((session) => state.eligibleIds?.includes(session.id)) : known;

export const scheduledTaskTargetSessions = (state: ScheduledTaskTargetPickerState): Session[] =>
  state.sessions.map((session, index) => ({
    id: session.id,
    title: session.title,
    parentID: session.parentID,
    directory: "/work/app",
    projectID: "project",
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 100 - index },
  }));
