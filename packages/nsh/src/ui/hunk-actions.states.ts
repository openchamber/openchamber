import type { HunkActionsProps, HunkBusyState } from "./hunk-actions";

type HunkActionsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Omit<HunkActionsProps, "onAction" | "testID">;
};

export const HUNK_ACTIONS_LOCALE = "de";

const staging: HunkBusyState = { index: 1, action: "stage" };

export const hunkActionsStates: readonly HunkActionsState[] = [
  { id: "hunk-actions-base", width: 320, direction: "ltr", props: { index: 0, revealed: false, staged: false, busyHunk: null, disabled: false } },
  { id: "hunk-actions-revealed", width: 320, direction: "ltr", props: { index: 1, revealed: true, staged: false, busyHunk: null, disabled: false } },
  { id: "hunk-actions-staged", width: 320, direction: "ltr", props: { index: 0, revealed: true, staged: true, busyHunk: null, disabled: false } },
  { id: "hunk-actions-disabled", width: 320, direction: "ltr", props: { index: 0, revealed: true, staged: false, busyHunk: null, disabled: true } },
  { id: "hunk-actions-staging", width: 320, direction: "ltr", props: { index: 1, revealed: false, staged: false, busyHunk: staging, disabled: false } },
  { id: "hunk-actions-locked", width: 320, direction: "ltr", props: { index: 0, revealed: false, staged: false, busyHunk: staging, disabled: false } },
  { id: "hunk-actions-discarding", width: 320, direction: "ltr", props: { index: 2, revealed: false, staged: false, busyHunk: { index: 2, action: "discard" }, disabled: false } },
  { id: "hunk-actions-unstaging", width: 320, direction: "ltr", props: { index: 0, revealed: false, staged: true, busyHunk: { index: 0, action: "unstage" }, disabled: false } },
  { id: "hunk-actions-narrow", width: 92, direction: "ltr", props: { index: 12344, revealed: true, staged: false, busyHunk: null, disabled: false } },
  { id: "hunk-actions-rtl", width: 320, direction: "rtl", props: { index: 2, revealed: true, staged: false, busyHunk: null, disabled: false, actionOffset: -4 } },
];
