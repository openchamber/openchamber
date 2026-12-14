export type AssistantMessageActionButtonsState = {
  id: string;
  direction: "ltr" | "rtl";
  hasCopyableText: boolean;
  copy: boolean;
  link: boolean;
  review: boolean;
  tts: boolean;
  miniChat: boolean;
};

export const assistantMessageActionButtonsStates: readonly AssistantMessageActionButtonsState[] = [
  { id: "assistant-message-action-buttons-all", direction: "ltr", hasCopyableText: true, copy: true, link: true, review: true, tts: true, miniChat: false },
  { id: "assistant-message-action-buttons-copy-only", direction: "ltr", hasCopyableText: true, copy: true, link: false, review: false, tts: true, miniChat: false },
  { id: "assistant-message-action-buttons-no-text", direction: "ltr", hasCopyableText: false, copy: true, link: false, review: true, tts: true, miniChat: false },
  { id: "assistant-message-action-buttons-mini", direction: "ltr", hasCopyableText: true, copy: true, link: true, review: true, tts: true, miniChat: true },
  { id: "assistant-message-action-buttons-rtl", direction: "rtl", hasCopyableText: true, copy: true, link: true, review: true, tts: false, miniChat: false },
];
