import type { TurnGroupingContext } from "@/components/chat/lib/turns/types";

export type AssistantTurnFooterState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  footerModelName?: string;
  footerProviderID?: string | null;
  footerAgentName?: string;
  footerEffortLabel: string | null;
  turnDurationText?: string;
  footerTimestamp: string | null;
  isTouchContext: boolean;
  isLastAssistantInTurn: boolean;
  hasStopFinish: boolean;
  turnGroupingContext?: TurnGroupingContext;
  alwaysShowMessageActions?: boolean;
  isMiniChatSurface?: boolean;
};

const context: TurnGroupingContext = {
  turnId: "turn-1",
  snapshotTurnId: "turn-1",
  isFirstAssistantInTurn: false,
  isLastAssistantInTurn: true,
  isLatestTurn: true,
  hasTools: true,
  hasReasoning: false,
  isWorking: false,
  changedFiles: [
    { file: "packages/ui/src/components/chat/message/body/AssistantTurnFooter.tsx", additions: 12, deletions: 3, inTurnDiff: true },
    { file: "packages/nsh/src/ui/assistant-turn-footer.tsx", additions: 160, inTurnDiff: true },
  ],
};

export const footerSheetActionIds = ["copy", "fork"] as const;

export const assistantTurnFooterStates: readonly AssistantTurnFooterState[] = [
  { id: "assistant-turn-footer-base", width: 560, direction: "ltr", footerModelName: "Claude Sonnet 5.5", footerProviderID: "anthropic", footerAgentName: "build", footerEffortLabel: "high", turnDurationText: "1m 12s", footerTimestamp: "Dec 10, 2026, 14:05", isTouchContext: false, isLastAssistantInTurn: false, hasStopFinish: false },
  { id: "assistant-turn-footer-touch", width: 560, direction: "ltr", footerModelName: "Claude Sonnet 5.5", footerProviderID: null, footerAgentName: "plan", footerEffortLabel: null, turnDurationText: "8s", footerTimestamp: "Dec 10, 2026, 14:05", isTouchContext: true, isLastAssistantInTurn: false, hasStopFinish: false },
  { id: "assistant-turn-footer-agent-only", width: 560, direction: "ltr", footerAgentName: "reviewer", footerEffortLabel: null, turnDurationText: "42s", footerTimestamp: null, isTouchContext: false, isLastAssistantInTurn: false, hasStopFinish: false },
  { id: "assistant-turn-footer-duration-only", width: 560, direction: "ltr", footerEffortLabel: null, turnDurationText: "3s", footerTimestamp: null, isTouchContext: false, isLastAssistantInTurn: false, hasStopFinish: false },
  { id: "assistant-turn-footer-changes", width: 560, direction: "ltr", footerModelName: "Claude Sonnet 5.5", footerProviderID: "anthropic", footerAgentName: "build", footerEffortLabel: null, turnDurationText: "2m 3s", footerTimestamp: null, isTouchContext: false, isLastAssistantInTurn: true, hasStopFinish: true, turnGroupingContext: context },
  { id: "assistant-turn-footer-narrow", width: 220, direction: "ltr", footerModelName: "A model with a remarkably long display name from a custom provider", footerProviderID: "openrouter", footerAgentName: "build", footerEffortLabel: "max", turnDurationText: "15m 9s", footerTimestamp: null, isTouchContext: false, isLastAssistantInTurn: false, hasStopFinish: false },
  { id: "assistant-turn-footer-rtl", width: 560, direction: "rtl", footerModelName: "Claude Sonnet 5.5", footerProviderID: "anthropic", footerAgentName: "build", footerEffortLabel: "high", turnDurationText: "1m 12s", footerTimestamp: "Dec 10, 2026, 14:05", isTouchContext: true, isLastAssistantInTurn: false, hasStopFinish: false },
  { id: "assistant-turn-footer-always-actions", width: 400, direction: "ltr", footerEffortLabel: null, footerTimestamp: null, isTouchContext: false, alwaysShowMessageActions: true, isLastAssistantInTurn: true, hasStopFinish: false, turnGroupingContext: context },
  { id: "assistant-turn-footer-mini", width: 400, direction: "ltr", footerModelName: "Claude Sonnet 5.5", footerEffortLabel: null, footerTimestamp: null, isTouchContext: false, isMiniChatSurface: true, isLastAssistantInTurn: true, hasStopFinish: true, turnGroupingContext: context },
  { id: "assistant-turn-footer-not-last", width: 400, direction: "ltr", footerAgentName: "build", footerEffortLabel: null, footerTimestamp: null, isTouchContext: false, isLastAssistantInTurn: false, hasStopFinish: true, turnGroupingContext: context },
  { id: "assistant-turn-footer-no-grouping", width: 400, direction: "ltr", footerAgentName: "build", footerEffortLabel: null, footerTimestamp: null, isTouchContext: false, isLastAssistantInTurn: true, hasStopFinish: true },
];
