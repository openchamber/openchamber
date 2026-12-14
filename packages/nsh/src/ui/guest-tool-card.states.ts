import type { GuestToolCardResult, GuestToolCardView } from "@/lib/guests/tool-presentation";

export type GuestToolCardState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  result: GuestToolCardResult;
  withOpener?: boolean;
};

export const GUEST_ID = "linear";
export const GUEST_TOOL = "linear_get_issue";

const view = (fields: Partial<GuestToolCardView>): GuestToolCardView => ({
  label: null,
  title: null,
  status: null,
  fields: [],
  link: null,
  open: null,
  ...fields,
});

const ISSUE = view({
  label: "ENG-1842",
  title: "Reply commands keep running after the session is archived",
  status: { text: "In Progress", tone: "info" },
  fields: [
    { label: "Assignee", value: "Dana Okafor" },
    { label: "Priority", value: "High" },
    { label: "Cycle", value: "Cycle 42 — the week before the release candidate is cut" },
  ],
  link: { label: "Open in Linear", url: "https://linear.app/example/issue/ENG-1842" },
  open: { label: "Show in panel", value: "ENG-1842" },
});

const ROWS: GuestToolCardView[] = [
  view({ label: "ENG-1840", title: "Archive stops background shells", fields: [{ label: "Assignee", value: "Dana Okafor" }], status: { text: "Done", tone: "success" }, open: { label: "Show in panel", value: "ENG-1840" } }),
  view({ label: "ENG-1841", title: "The terminal tab keeps its title after a rename", fields: [{ label: "Assignee", value: "Lee Park" }], status: { text: "Blocked", tone: "error" }, open: { label: "Show in panel", value: "ENG-1841" } }),
  view({ label: "ENG-1842", title: "Reply commands keep running after the session is archived", status: { text: "Todo", tone: "neutral" }, open: { label: "Show in panel", value: "ENG-1842" } }),
];

const FIELD_LEADS: GuestToolCardView[] = [
  view({ label: "#88", fields: [{ label: "Branch", value: "feature/reply-command" }], status: { text: "Review", tone: "warning" } }),
  view({ fields: [{ label: "Branch", value: "fix/terminal-title" }] }),
];

export const guestToolCardStates: readonly GuestToolCardState[] = [
  { id: "guest-card-full", width: 420, direction: "ltr", result: { kind: "card", card: ISSUE } },
  { id: "guest-card-header", width: 420, direction: "ltr", result: { kind: "card", card: view({ label: "deploy-prod", status: { text: "Queued", tone: "warning" } }) } },
  { id: "guest-card-title", width: 420, direction: "ltr", result: { kind: "card", card: view({ title: "No open issues match this query" }) } },
  { id: "guest-list", width: 360, direction: "ltr", result: { kind: "list", rows: ROWS, hidden: 4 } },
  { id: "guest-list-wide", width: 520, direction: "ltr", result: { kind: "list", rows: ROWS, hidden: 0 } },
  { id: "guest-list-field-leads", width: 360, direction: "ltr", result: { kind: "list", rows: FIELD_LEADS, hidden: 0 } },
  { id: "guest-card-narrow", width: 200, direction: "ltr", result: { kind: "card", card: ISSUE } },
  { id: "guest-list-rtl", width: 360, direction: "rtl", result: { kind: "list", rows: ROWS, hidden: 1 } },
  { id: "guest-card-opener", width: 420, direction: "ltr", result: { kind: "card", card: ISSUE }, withOpener: true },
  { id: "guest-list-opener", width: 520, direction: "ltr", result: { kind: "list", rows: ROWS, hidden: 0 }, withOpener: true },
];
