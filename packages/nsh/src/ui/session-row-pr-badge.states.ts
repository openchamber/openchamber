export type PrBadgeLine = {
  key: string;
  icon: "git-pull-request" | "git-merge";
  label: string;
  status?: string | null;
  text: string;
  title: string | null;
  color?: string | null;
  url: string | null;
};

const pr = (number: number, state: "draft" | "open" | "merged" | "blocked" | "closed", url: string | null = `https://github.com/acme/app/pull/${number}`): PrBadgeLine => ({
  key: `pr-${number}`,
  icon: state === "merged" ? "git-merge" : "git-pull-request",
  label: `#${number}`,
  status: state,
  text: `PR #${number}`,
  title: `Make the sidebar rows faster (#${number})`,
  color: `var(--pr-${state})`,
  url,
});

const uncoloured = (identifier: string): PrBadgeLine => ({
  key: `change-${identifier}`,
  icon: "git-pull-request",
  label: identifier,
  text: identifier,
  title: null,
  url: `https://github.com/acme/app/pull/${identifier.replace(/\D/g, "")}`,
});

export type SessionRowPrBadgeState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  refLines: readonly PrBadgeLine[];
  moreRefCount: number;
  isOneLineTimelineRow: boolean;
};

export const sessionRowPrBadgeStates: readonly SessionRowPrBadgeState[] = [
  { id: "session-row-pr-badge-open", width: 240, direction: "ltr", refLines: [pr(412, "open")], moreRefCount: 0, isOneLineTimelineRow: false },
  { id: "session-row-pr-badge-merged", width: 240, direction: "ltr", refLines: [pr(398, "merged")], moreRefCount: 0, isOneLineTimelineRow: false },
  { id: "session-row-pr-badge-more", width: 240, direction: "ltr", refLines: [pr(412, "blocked"), pr(415, "open"), pr(420, "open")], moreRefCount: 2, isOneLineTimelineRow: false },
  { id: "session-row-pr-badge-one-line", width: 240, direction: "ltr", refLines: [pr(412, "open")], moreRefCount: 0, isOneLineTimelineRow: true },
  { id: "session-row-pr-badge-no-url", width: 240, direction: "ltr", refLines: [pr(7, "open", null)], moreRefCount: 0, isOneLineTimelineRow: false },
  { id: "session-row-pr-badge-narrow", width: 40, direction: "ltr", refLines: [pr(12345, "open")], moreRefCount: 0, isOneLineTimelineRow: false },
  { id: "session-row-pr-badge-draft", width: 240, direction: "ltr", refLines: [pr(51, "draft")], moreRefCount: 0, isOneLineTimelineRow: false },
  { id: "session-row-pr-badge-closed", width: 240, direction: "ltr", refLines: [pr(52, "closed")], moreRefCount: 0, isOneLineTimelineRow: false },
  { id: "session-row-pr-badge-uncoloured", width: 240, direction: "ltr", refLines: [uncoloured("acme/app#77"), uncoloured("acme/app#78")], moreRefCount: 1, isOneLineTimelineRow: false },
  { id: "session-row-pr-badge-rtl", width: 240, direction: "rtl", refLines: [pr(412, "blocked"), pr(415, "open")], moreRefCount: 1, isOneLineTimelineRow: false },
];
