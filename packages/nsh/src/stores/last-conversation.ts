import { signal } from "nsh";
import type { MessageShell } from "openchamber-native";

export function createLastConversation() {
  const lastConversation = signal<MessageShell | undefined>(undefined);
  const canBackground = signal(false);
  return {
    lastConversation,
    canBackground,
    noteLastConversation: (messages: readonly MessageShell[]) => {
      lastConversation.set(messages.findLast((message) => (message.role === "user" && !message.waiting) || message.role === "assistant"));
      canBackground.set(messages.findLast((message) => message.role === "assistant")?.parts.some((part) => part.canBackground) ?? false);
    },
  };
}
