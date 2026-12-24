import type { LeadChild, TrackState } from "@/components/chat/column/leadTracks";
import type { LeadTrack } from "@/lib/sessionLead";

export const LEAD_TRACK_NOW = Date.UTC(2026, 10, 3, 12, 0);

const child = (id: string, state: TrackState | null): LeadChild => ({
  session: JSON.parse(JSON.stringify({
    id,
    projectID: "project",
    directory: "/work/openchamber",
    title: id,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: LEAD_TRACK_NOW - 3_600_000, updated: LEAD_TRACK_NOW },
  })),
  state,
});

export type LeadTrackRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  track: LeadTrack;
  child?: LeadChild;
};

const track = (id: string, title: string, line: string): LeadTrack => ({ id, title, line });

export const leadTrackRowStates: readonly LeadTrackRowState[] = [
  { id: "lead-track-row-plain", width: 420, direction: "ltr", track: track("t1", "Icons", "port the `icon` set") },
  { id: "lead-track-row-asks", width: 420, direction: "ltr", track: track("t2", "Review", "the dialog port"), child: child("ses_asks", { kind: "asksYou", permission: true, form: false }) },
  { id: "lead-track-row-asks-form", width: 420, direction: "ltr", track: track("t13", "Release", "pick the version"), child: child("ses_form", { kind: "asksYou", permission: false, form: true }) },
  { id: "lead-track-row-working", width: 420, direction: "ltr", track: track("t3", "Sidebar", "rows and marks"), child: child("ses_work", { kind: "working" }) },
  { id: "lead-track-row-waiting", width: 420, direction: "ltr", track: track("t4", "CI", "the full suite"), child: child("ses_wait", { kind: "waiting", waitingFor: "CI", at: LEAD_TRACK_NOW - 7 * 60_000, minutes: 20 }) },
  { id: "lead-track-row-waiting-unnamed", width: 420, direction: "ltr", track: track("t5", "Build", ""), child: child("ses_wait2", { kind: "waiting", waitingFor: undefined, at: LEAD_TRACK_NOW - 3 * 60_000, minutes: undefined }) },
  { id: "lead-track-row-needs-lead", width: 420, direction: "ltr", track: track("t6", "", "decide the default"), child: child("ses_lead", { kind: "needsLead" }) },
  { id: "lead-track-row-failed", width: 420, direction: "ltr", track: track("t7", "Docs", "rewrite the guide"), child: child("ses_fail", { kind: "failed" }) },
  { id: "lead-track-row-done", width: 420, direction: "ltr", track: track("t8", "Tests", "port the intent"), child: child("ses_done", { kind: "done" }) },
  { id: "lead-track-row-no-state", width: 420, direction: "ltr", track: track("t9", "Notes", "no report yet"), child: child("ses_none", null) },
  { id: "lead-track-row-long", width: 420, direction: "ltr", track: track("t10", "Переклади", "перевірити кожну мову бічної панелі і пошуку сесій перед релізом"), child: child("ses_long", { kind: "done" }) },
  { id: "lead-track-row-narrow", width: 260, direction: "ltr", track: track("t11", "CI", "the full suite"), child: child("ses_narrow", { kind: "waiting", waitingFor: "CI", at: LEAD_TRACK_NOW - 7 * 60_000, minutes: 20 }) },
  { id: "lead-track-row-rtl", width: 420, direction: "rtl", track: track("t12", "Tests", "port the intent"), child: child("ses_rtl", { kind: "done" }) },
];
