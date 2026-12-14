type AssistantCopyButtonState = {
  id: string;
  hasCopyableText?: false;
  isTouchContext?: true;
  copyResult?: false;
};

export const assistantCopyButtonStates: readonly AssistantCopyButtonState[] = [
  { id: "assistant-copy-idle" },
  { id: "assistant-copy-absent-text", hasCopyableText: false },
  { id: "assistant-copy-hover" },
  { id: "assistant-copy-focus" },
  { id: "assistant-copy-blur" },
  { id: "assistant-copy-success" },
  { id: "assistant-copy-false", copyResult: false },
  { id: "assistant-copy-feedback-timeout" },
  { id: "assistant-copy-touch-tooltip", isTouchContext: true },
  { id: "assistant-copy-touch-hint", isTouchContext: true },
  { id: "assistant-copy-touch-timeout", isTouchContext: true },
  { id: "assistant-copy-text-cleared", isTouchContext: true },
  { id: "assistant-copy-text-restored", isTouchContext: true },
  { id: "assistant-copy-unmounted", isTouchContext: true },
  { id: "assistant-copy-remounted", isTouchContext: true },
];

export function assistantCopyButtonIds(stateId: string) {
  return {
    button: `${stateId}-button`,
    icon: `${stateId}-icon`,
    tooltip: `${stateId}-tooltip`,
  };
}
