import type { MobileSessionRowActionsProps, MobileSwipeActionsRowProps } from "./mobile-session-swipe";

export type MobileSessionSwipeState = {
  id: string;
  width: number;
  direction?: MobileSwipeActionsRowProps["direction"];
  row?: Pick<MobileSwipeActionsRowProps, "dataActiveSession" | "sessionActivity" | "contentClassName">;
  revealed?: boolean;
  confirmingDelete?: MobileSessionRowActionsProps["confirmingDelete"];
  pinned?: boolean;
  inWork?: boolean;
  noActions?: boolean;
  title?: string;
  copyFails?: boolean;
};

export const mobileSessionSwipeStates: readonly MobileSessionSwipeState[] = [
  { id: "mobile-session-swipe-base", width: 390 },
  { id: "mobile-session-swipe-revealed", width: 390, revealed: true },
  { id: "mobile-session-swipe-confirming", width: 390, revealed: true, confirmingDelete: true },
  { id: "mobile-session-swipe-track-and-pin", width: 390, revealed: true, pinned: false, inWork: false },
  { id: "mobile-session-swipe-in-work", width: 390, revealed: true, inWork: true, row: { sessionActivity: "busy" } },
  {
    id: "mobile-session-swipe-pinned", width: 390, revealed: true, pinned: true,
    row: { sessionActivity: "waiting", dataActiveSession: true, contentClassName: "relative flex w-full flex-row items-center bg-muted/30" },
  },
  { id: "mobile-session-swipe-copy-failed", width: 390, revealed: true, copyFails: true, row: { sessionActivity: "failed" } },
  { id: "mobile-session-swipe-unavailable", width: 390, noActions: true, row: { sessionActivity: "idle" } },
  {
    id: "mobile-session-swipe-narrow", width: 244, revealed: true,
    title: "Investigating a recurring session restoration problem across multiple workspaces",
  },
  { id: "mobile-session-swipe-rtl", width: 390, direction: "rtl", title: "جلسة مرجعية" },
  { id: "mobile-session-swipe-rtl-revealed", width: 390, direction: "rtl", title: "جلسة مرجعية", revealed: true },
];

export const mobileSwipeClipboardId = "ses_exact-mobile-session-id_42";
export const mobileSwipeRejectedClipboardId = "ses_exact-mobile-session-id_denied";

export function swipeActionNames(state: MobileSessionSwipeState, confirming: boolean) {
  return [
    "archive",
    ...(state.pinned === undefined ? [] : ["pin"]),
    ...(state.inWork === undefined ? [] : ["work"]),
    confirming ? "confirm-delete" : "delete",
    "rename",
    "copy",
  ];
}
