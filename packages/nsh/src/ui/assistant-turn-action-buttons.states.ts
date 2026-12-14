export type AssistantTurnActionButtonsState = {
  id: string;
  direction: "ltr" | "rtl";
  copy: boolean;
  hasCopyableText: boolean;
  tts: boolean;
  miniChat: boolean;
  multiRun: boolean;
  pin: boolean;
  pinned: boolean;
  pinPending: boolean;
  moreActions: boolean;
};

export const assistantTurnActionButtonsStates: readonly AssistantTurnActionButtonsState[] = [
  { id: "turn-actions", direction: "ltr", copy: true, hasCopyableText: true, tts: false, miniChat: false, multiRun: true, pin: true, pinned: false, pinPending: false, moreActions: true },
  { id: "turn-actions-speaking", direction: "ltr", copy: true, hasCopyableText: true, tts: true, miniChat: false, multiRun: false, pin: true, pinned: true, pinPending: false, moreActions: false },
  { id: "turn-actions-pending", direction: "ltr", copy: true, hasCopyableText: true, tts: false, miniChat: false, multiRun: false, pin: true, pinned: true, pinPending: true, moreActions: false },
  { id: "turn-actions-mini", direction: "ltr", copy: true, hasCopyableText: false, tts: false, miniChat: true, multiRun: false, pin: true, pinned: false, pinPending: false, moreActions: false },
  { id: "turn-actions-rtl", direction: "rtl", copy: true, hasCopyableText: true, tts: false, miniChat: false, multiRun: true, pin: true, pinned: false, pinPending: false, moreActions: true },
];
