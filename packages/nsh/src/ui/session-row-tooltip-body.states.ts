import type { RowGuestMark } from "@/lib/guests/marks";
import type { RowPlace } from "@/components/session/sidebar/types";

export type TooltipRefLine = {
  key: string;
  icon: "git-pull-request" | "git-merge";
  label: string;
  status?: string | null;
  text: string;
  title: string | null;
  color?: string | null;
  url: string | null;
};

export type SessionRowTooltipBodyState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    sessionTitle: string;
    updatedLabel: string;
    compactUpdatedLabel: string;
    projectLabel: string | null;
    branchLabel: string | null;
    branchPlace: RowPlace | null;
    machineName: string | null;
    branchPrIconColor: string | undefined;
    refLines: readonly TooltipRefLine[];
    trackerDirectory: string | null;
    guestMarks: readonly RowGuestMark[];
    recap: string | null;
  };
};

const base = {
  sessionTitle: "Port the sidebar tooltip",
  updatedLabel: "Updated March 12, 2026 at 14:05",
  compactUpdatedLabel: "2h",
  projectLabel: "openchamber",
  branchLabel: null,
  branchPlace: null,
  machineName: null,
  branchPrIconColor: undefined,
  refLines: [],
  trackerDirectory: "/repo",
  guestMarks: [],
  recap: null,
} satisfies SessionRowTooltipBodyState["props"];

const pr: TooltipRefLine = {
  key: "pr-412", icon: "git-pull-request", label: "#412", status: "open", text: "PR #412", title: "Make the sidebar rows faster",
  color: "var(--pr-open)", url: "https://github.com/acme/app/pull/412",
};

const guest = (guestId: string, guestName: string, tone: RowGuestMark["tone"], text: string): RowGuestMark => ({
  guestId,
  guestName,
  order: 0,
  icon: "robot-2",
  tone,
  text,
  panel: false,
  url: null,
});

export const sessionRowTooltipBodyStates: readonly SessionRowTooltipBodyState[] = [
  { id: "session-row-tooltip-body-base", width: 320, direction: "ltr", props: base },
  { id: "session-row-tooltip-body-branch", width: 320, direction: "ltr", props: { ...base, branchLabel: "feature/sidebar-tooltip", branchPrIconColor: "var(--pr-merged)", refLines: [pr] } },
  { id: "session-row-tooltip-body-space", width: 320, direction: "ltr", props: { ...base, branchLabel: "Design space", branchPlace: "space" } },
  { id: "session-row-tooltip-body-machine", width: 320, direction: "ltr", props: { ...base, branchLabel: "main", branchPlace: "machine", machineName: "Build server" } },
  {
    id: "session-row-tooltip-body-recap",
    width: 320,
    direction: "ltr",
    props: {
      ...base,
      sessionTitle: "A session whose title runs long enough to be cut at the end of the tooltip's first line",
      recap: "Moved the tooltip body to Native Shell, kept the project, branch and machine lines, and checked that a long recap stops after four lines instead of growing the tooltip past the window. The guide lines and the ref links come from their own units, and the timestamps are the row's.",
    },
  },
  { id: "session-row-tooltip-body-narrow", width: 180, direction: "ltr", props: { ...base, branchLabel: "feature/a-branch-name-that-is-long" } },
  { id: "session-row-tooltip-body-rtl", width: 320, direction: "rtl", props: { ...base, sessionTitle: "نقل تلميح الشريط الجانبي", branchLabel: "main", branchPlace: "machine", machineName: "خادم البناء" } },
  { id: "session-row-tooltip-body-no-project", width: 320, direction: "ltr", props: { ...base, projectLabel: null, branchLabel: "main" } },
  { id: "session-row-tooltip-body-machine-unnamed", width: 320, direction: "ltr", props: { ...base, branchLabel: "main", branchPlace: "machine", machineName: null } },
  {
    id: "session-row-tooltip-body-guests",
    width: 320,
    direction: "ltr",
    props: {
      ...base,
      guestMarks: [guest("review-bot", "Review bot", "warning", "2 comments to answer"), guest("deploy", "Deploy", "success", "Preview is live")],
      recap: "Short recap.",
    },
  },
];
