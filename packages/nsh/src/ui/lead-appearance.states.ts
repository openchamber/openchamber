import type { LeadAvatar } from "@/lib/leadAvatar";
import type { Session } from "@/lib/opencode/model";
import { withLeadAvatar, withSessionLead } from "@/lib/sessionLead";

export const LEAD_MARK_AT = 1_767_000_000_000;

export const LEAD_AVATAR: LeadAvatar = { icon: "wizard", color: "keyword" };

export const leadWith = (session: Session, avatar: LeadAvatar, at = LEAD_MARK_AT): Session => ({
  ...session,
  metadata: withLeadAvatar(withSessionLead(session.metadata ?? {}, true, at), at, avatar),
});

export const leadSession: Session = {
  id: "ses_lead",
  projectID: "project",
  directory: "/repo",
  title: "Lead session",
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  metadata: withLeadAvatar(withSessionLead({}, true, LEAD_MARK_AT), LEAD_MARK_AT, LEAD_AVATAR),
};

type LeadAppearanceState = {
  id: string;
  width?: number;
  surface?: "mobile" | "unanchored";
  side?: "inline-end";
  locale?: "ar";
  held?: "unmarked" | "remarked" | "updated";
  shownAvatar?: LeadAvatar;
  fail?: boolean;
  request?: "none" | "stale";
};

export const leadAppearanceStates: readonly LeadAppearanceState[] = [
  { id: "lead-appearance-popover" },
  { id: "lead-appearance-sheet", surface: "mobile", width: 390 },
  { id: "lead-appearance-unanchored", surface: "unanchored" },
  { id: "lead-appearance-narrow", width: 320 },
  { id: "lead-appearance-rtl", width: 560, side: "inline-end", locale: "ar" },
  { id: "lead-appearance-no-color", held: "updated" },
  { id: "lead-appearance-custom-color", shownAvatar: { icon: "cat", color: "#123456" } },
  { id: "lead-appearance-closed", request: "none" },
  { id: "lead-appearance-stale", request: "stale" },
  { id: "lead-appearance-unmarked", held: "unmarked" },
  { id: "lead-appearance-remarked", held: "remarked" },
  { id: "lead-appearance-save-error", fail: true },
];

export const leadAppearanceState = (id?: string) =>
  leadAppearanceStates.find((entry) => entry.id === id) ?? leadAppearanceStates[0];

export const leadAppearanceHeldSession = (state: LeadAppearanceState): Session | undefined => {
  switch (state.held) {
    case "unmarked": return { ...leadSession, metadata: {} };
    case "remarked": return leadWith({ ...leadSession, metadata: {} }, LEAD_AVATAR, LEAD_MARK_AT + 1);
    case "updated": return leadWith(leadSession, { icon: "halo", color: null });
    default: return undefined;
  }
};

export const LEAD_FIXTURE_WIDTH = 452;
export const LEAD_FIXTURE_HEIGHT = 420;

export const leadPickProbe = (id: string, sessionId: string, at: number, avatar: LeadAvatar) =>
  `${id}:pick:${sessionId}:${at}:${avatar.icon}:${avatar.color ?? "none"}`;
