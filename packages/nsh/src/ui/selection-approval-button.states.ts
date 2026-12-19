import type { SelectionApprovalButtonProps } from "./selection-approval-button";

type Selection = ReturnType<SelectionApprovalButtonProps["getSelection"]>;

export type SelectionApprovalButtonState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  mobile: boolean;
  selection: Selection;
  sessionKey: string;
  reply: SelectionApprovalButtonProps["reply"];
  failure?: "missing-scope" | "stale-scope" | "full";
};

const desktop: SelectionApprovalButtonState = {
  id: "selection-approval-button-desktop",
  width: 320,
  direction: "ltr",
  mobile: false,
  selection: {
    markdownText: "picked",
    messageId: "message-1",
    anchor: { text: "picked", prefix: "before ", suffix: " after", start: 7 },
  },
  sessionKey: "pinned-fork",
  reply: { icon: "thumb-up", prompt: "Sounds good" },
};

const mobile: SelectionApprovalButtonState = {
  ...desktop,
  id: "selection-approval-button-mobile",
  mobile: true,
  selection: {
    markdownText: "picked",
    messageId: "message-1",
    anchor: { text: "picked", prefix: "", suffix: "", start: 0, page: { partId: "page-1" } },
  },
  sessionKey: "mobile-btw",
  reply: { icon: "thumb-up", prompt: "  Ship this  " },
};

export const APPROVAL_LOCALE = "fr";
export const APPROVAL_DIRECTORY = "/workspace/selection";
export const APPROVAL_PADDING = { horizontal: 96, vertical: 56 };

export const selectionApprovalButtonStates: readonly SelectionApprovalButtonState[] = [
  desktop,
  { ...desktop, id: "selection-approval-button-no-selection", selection: null },
  mobile,
  { ...mobile, id: "selection-approval-button-narrow", width: 148, sessionKey: "narrow" },
  { ...mobile, id: "selection-approval-button-rtl", direction: "rtl", sessionKey: "rtl" },
  { ...desktop, id: "selection-approval-button-empty-text", selection: { markdownText: "", messageId: null, anchor: null } },
  { ...desktop, id: "selection-approval-button-missing-scope", failure: "missing-scope" },
  { ...desktop, id: "selection-approval-button-stale-scope", failure: "stale-scope" },
  {
    ...desktop,
    id: "selection-approval-button-full",
    failure: "full",
    sessionKey: "retry",
    selection: { markdownText: "**picked**", messageId: null, anchor: null },
  },
];
