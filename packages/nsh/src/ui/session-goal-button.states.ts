export type SessionGoalButtonState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  kind: "button" | "counter";
  sessionId: string | null;
  draftOpen: boolean;
  withTooltip: boolean;
  length: number;
};

export const SESSION_GOAL_FOOTER_ICON_BUTTON_CLASS = "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-foreground";
export const SESSION_GOAL_ICON_SIZE_CLASS = "h-[18px] w-[18px]";

const button = { kind: "button", sessionId: "ses_goal", draftOpen: false, withTooltip: false, length: 0 } as const;
const counter = { kind: "counter", sessionId: null, draftOpen: false, withTooltip: false } as const;

export const sessionGoalButtonStates: readonly SessionGoalButtonState[] = [
  { id: "session-goal-button-session", width: 160, direction: "ltr", ...button },
  { id: "session-goal-button-tooltip", width: 160, direction: "ltr", ...button, withTooltip: true },
  { id: "session-goal-button-draft", width: 160, direction: "ltr", ...button, sessionId: null, draftOpen: true },
  { id: "session-goal-button-hidden", width: 160, direction: "ltr", ...button, sessionId: null },
  { id: "session-goal-button-counter", width: 160, direction: "ltr", ...counter, length: 120 },
  { id: "session-goal-button-counter-over", width: 160, direction: "ltr", ...counter, length: 6000 },
  { id: "session-goal-button-counter-empty", width: 160, direction: "ltr", ...counter, length: 0 },
  { id: "session-goal-button-rtl", width: 160, direction: "rtl", ...counter, length: 42 },
];
