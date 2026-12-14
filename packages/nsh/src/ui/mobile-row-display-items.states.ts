import type { MobileRowDisplayItemsProps } from "./mobile-row-display-items";

type Settings = Required<Pick<
  MobileRowDisplayItemsProps,
  "pinnedInWork" | "detailedZoneRows" | "worktreeNameByBranch" | "showSubagentSessions"
>>;

export type MobileRowDisplayItemsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "fr" | "ar";
  open: boolean;
  sessionWorkEnabled: boolean;
  disabled?: boolean;
  props: Settings;
};

const base: MobileRowDisplayItemsState = {
  id: "mobile-row-display-items-base",
  width: 256,
  direction: "ltr",
  locale: "en",
  open: true,
  sessionWorkEnabled: true,
  props: {
    pinnedInWork: false,
    detailedZoneRows: true,
    worktreeNameByBranch: false,
    showSubagentSessions: true,
  },
};

const checked = {
  pinnedInWork: true,
  detailedZoneRows: true,
  worktreeNameByBranch: true,
  showSubagentSessions: true,
};

export const mobileRowDisplayItemsStates: readonly MobileRowDisplayItemsState[] = [
  base,
  { ...base, id: "mobile-row-display-items-checked", props: checked },
  {
    ...base,
    id: "mobile-row-display-items-unchecked",
    props: { pinnedInWork: false, detailedZoneRows: false, worktreeNameByBranch: false, showSubagentSessions: false },
  },
  { ...base, id: "mobile-row-display-items-work-hidden", sessionWorkEnabled: false },
  { ...base, id: "mobile-row-display-items-narrow", width: 180, locale: "fr", props: checked },
  { ...base, id: "mobile-row-display-items-rtl", direction: "rtl", locale: "ar", props: checked },
  { ...base, id: "mobile-row-display-items-closed", open: false },
  { ...base, id: "mobile-row-display-items-disabled", disabled: true },
];

export const rowDisplayMenuLabel = "sessions.sidebar.header.displayMode.label";

export const rowDisplayItems = [
  ["pinned-in-work", "pinnedInWork"],
  ["detailed", "detailedZoneRows"],
  ["branch-names", "worktreeNameByBranch"],
  ["subagents", "showSubagentSessions"],
] as const satisfies readonly (readonly [string, keyof Settings])[];

export function mobileRowDisplayItemsState(id: string) {
  return mobileRowDisplayItemsStates.find((state) => state.id === id) ?? base;
}
